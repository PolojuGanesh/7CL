import { randomBytes } from "node:crypto";
import { Router } from "express";
import { Player } from "../models/Player.js";
import { Room } from "../models/Room.js";
import { authenticate } from "../middleware/auth.js";
import { AppError, asyncHandler } from "../utils/errors.js";
import { parseObjectId } from "../middleware/validate.js";
import {
  ensureParticipantBudgets,
  participantBudgetLakhs,
} from "../utils/roomBudget.js";
import { MIN_SQUAD_SIZE } from "../utils/squadLimits.js";
import {
  createDoubleRoundRobinSchedule,
  refreshFixtures,
} from "../utils/matchSchedule.js";
import {
  confirmPlayingXI,
  createMatch,
  markPlayerReady,
  MATCH_OVERS_OPTIONS,
  MATCH_STATES,
  publicMatchState,
  resolveTimedOutBall,
  selectBatters,
  selectBowler,
  setTossDecision,
  submitNumber,
  startNextBallSelection,
} from "../services/cricketGame.js";
import {
  applyCompletedMatchStats,
  createMatchResult,
  resetParticipantMatchStats,
} from "../services/matchStats.js";

const router = Router();
router.use(authenticate);

const getRoomForUser = async (roomId, userId) => {
  const room = await Room.findOne({
    _id: parseObjectId(roomId, "roomId"),
    "participants.userId": userId,
  }).populate("auction.currentPlayerId");
  if (!room) throw new AppError(404, "Room not found.", "ROOM_NOT_FOUND");
  return ensureParticipantBudgets(room);
};

router.get(
  "/",
  asyncHandler(async (request, response) => {
    const rooms = await Room.find({ "participants.userId": request.user._id })
      .populate("auction.currentPlayerId")
      .sort({ updatedAt: -1 });
    response.json({
      rooms: await Promise.all(rooms.map(ensureParticipantBudgets)),
    });
  }),
);

router.post(
  "/",
  asyncHandler(async (request, response) => {
    const name = String(request.body.name ?? "").trim();
    const teamName = String(
      request.body.teamName ?? `${request.user.name}'s XI`,
    ).trim();
    const maxTeams = request.body.maxTeams ?? 10;

    if (name.length < 3 || name.length > 60)
      throw new AppError(400, "Room name must be between 3 and 60 characters.");
    if (teamName.length < 2 || teamName.length > 40)
      throw new AppError(400, "Team name must be between 2 and 40 characters.");
    if (!Number.isInteger(maxTeams) || maxTeams < 2 || maxTeams > 10)
      throw new AppError(400, "A room can have 2 to 10 teams.");

    let code;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      code = randomBytes(4).toString("hex").slice(0, 6).toUpperCase();
      if (!(await Room.exists({ code }))) break;
      code = undefined;
    }
    if (!code)
      throw new AppError(
        503,
        "Could not allocate a room code. Try again.",
        "ROOM_CODE_UNAVAILABLE",
      );

    const room = await Room.create({
      name,
      code,
      createdBy: request.user._id,
      budgetLakhs: participantBudgetLakhs,
      maxTeams,
      participants: [
        {
          userId: request.user._id,
          teamName,
          budgetLakhs: participantBudgetLakhs,
          isHost: true,
        },
      ],
    });
    response.status(201).json({ room });
  }),
);

router.post(
  "/join",
  asyncHandler(async (request, response) => {
    const code = String(request.body.code ?? "")
      .trim()
      .toUpperCase();
    const teamName = String(
      request.body.teamName ?? `${request.user.name}'s XI`,
    ).trim();
    if (!/^[A-Z0-9]{5,8}$/.test(code))
      throw new AppError(400, "Enter a valid room code.");
    if (teamName.length < 2 || teamName.length > 40)
      throw new AppError(400, "Team name must be between 2 and 40 characters.");

    const room = await Room.findOne({ code });
    if (!room)
      throw new AppError(
        404,
        "Room not found. Check the invite code.",
        "ROOM_NOT_FOUND",
      );
    await ensureParticipantBudgets(room);
    if (
      room.participants.some((participant) =>
        participant.userId.equals(request.user._id),
      )
    ) {
      return response.json({
        room: await Room.findById(room._id).populate("auction.currentPlayerId"),
      });
    }
    if (room.status !== "lobby")
      throw new AppError(
        409,
        "This room has already started.",
        "ROOM_ALREADY_STARTED",
      );
    if (room.participants.length >= room.maxTeams)
      throw new AppError(409, "This room is full.", "ROOM_FULL");

    const updatedRoom = await Room.findOneAndUpdate(
      {
        _id: room._id,
        status: "lobby",
        participants: { $not: { $elemMatch: { userId: request.user._id } } },
        $expr: { $lt: [{ $size: "$participants" }, "$maxTeams"] },
      },
      {
        $push: {
          participants: {
            userId: request.user._id,
            teamName,
            budgetLakhs: participantBudgetLakhs,
            isHost: false,
          },
        },
      },
      { new: true, runValidators: true },
    );
    if (!updatedRoom)
      throw new AppError(
        409,
        "The room changed while you were joining. Refresh and try again.",
        "ROOM_JOIN_RACE",
      );
    response.status(200).json({ room: updatedRoom });
  }),
);

router.get(
  "/:roomId",
  asyncHandler(async (request, response) => {
    response.json({
      room: await getRoomForUser(request.params.roomId, request.user._id),
    });
  }),
);

router.post(
  "/:roomId/start",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    if (!room.createdBy.equals(request.user._id))
      throw new AppError(
        403,
        "Only the room host can start the auction.",
        "HOST_REQUIRED",
      );
    if (room.status !== "lobby")
      throw new AppError(
        409,
        "This room has already started.",
        "AUCTION_ALREADY_STARTED",
      );
    if (room.participants.length < 2) {
      throw new AppError(
        409,
        "At least two teams must join before the auction starts.",
        "NOT_ENOUGH_TEAMS",
      );
    }

    const players = await Player.find({ active: true })
      .sort({ name: 1 })
      .limit(150)
      .select("_id basePriceLakhs");
    if (players.length < room.participants.length * MIN_SQUAD_SIZE) {
      throw new AppError(
        409,
        `At least ${room.participants.length * MIN_SQUAD_SIZE} active players are required for ${room.participants.length} teams to reach the ${MIN_SQUAD_SIZE}-player minimum.`,
        "INSUFFICIENT_PLAYERS",
      );
    }

    const startedRoom = await Room.findOneAndUpdate(
      {
        _id: room._id,
        status: "lobby",
        "auction.revision": room.auction.revision,
      },
      {
        $set: {
          status: "auction",
          "auction.status": "open",
          "auction.playerIds": players.map((player) => player._id),
          "auction.lotIndex": 0,
          "auction.currentPlayerId": players[0]._id,
          "auction.currentBidLakhs": players[0].basePriceLakhs,
          "auction.highestBidderId": null,
          "auction.endsAt": new Date(Date.now() + 15_000),
        },
        $inc: { "auction.revision": 1 },
      },
      { new: true },
    ).populate("auction.currentPlayerId");
    if (!startedRoom)
      throw new AppError(
        409,
        "The room changed while starting. Refresh and try again.",
        "AUCTION_START_RACE",
      );

    request.app
      .get("io")
      .to(`room:${room.id}`)
      .emit("auction:state", { room: startedRoom });
    response.json({ room: startedRoom });
  }),
);

router.get(
  "/:roomId/team",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    const participant = room.participants.find((item) =>
      item.userId.equals(request.user._id),
    );
    response.json({
      team: participant,
      room: {
        id: room.id,
        name: room.name,
        code: room.code,
        status: room.status,
        budgetLakhs: room.budgetLakhs,
        maxSquadSize: room.maxSquadSize,
      },
    });
  }),
);

async function releaseTeamPlayers(request, response, playerId = null) {
  const room = await getRoomForUser(request.params.roomId, request.user._id);
  if (room.status === "auction") {
    throw new AppError(
      409,
      "Players cannot be released while the auction is live.",
      "AUCTION_IN_PROGRESS",
    );
  }
  const participant = room.participants.find((item) =>
    item.userId.equals(request.user._id),
  );
  const player = playerId
    ? participant.squad.find((item) => item.playerId.equals(playerId))
    : null;

  if (playerId && !player) {
    throw new AppError(
      404,
      "That player is not in your team.",
      "PLAYER_NOT_IN_TEAM",
    );
  }

  if (!playerId && participant.squad.length === 0) {
    return response.json({ room, team: participant });
  }

  const releasedPlayerIds = playerId
    ? [playerId]
    : participant.squad.map((item) => item.playerId);
  const update = playerId
    ? {
        $pull: { "participants.$[team].squad": { playerId } },
        $inc: {
          "participants.$[team].spentLakhs": -player.priceLakhs,
          "auction.revision": 1,
        },
        $addToSet: {
          "auction.releasedPlayerIds": { $each: releasedPlayerIds },
        },
      }
    : {
        $set: {
          "participants.$[team].squad": [],
          "participants.$[team].spentLakhs": 0,
        },
        $inc: { "auction.revision": 1 },
        $addToSet: {
          "auction.releasedPlayerIds": { $each: releasedPlayerIds },
        },
      };
  const filter = {
    _id: room._id,
    "auction.revision": room.auction.revision,
    participants: {
      $elemMatch: playerId
        ? { userId: request.user._id, "squad.playerId": playerId }
        : { userId: request.user._id },
    },
  };
  const updatedRoom = await Room.findOneAndUpdate(filter, update, {
    new: true,
    arrayFilters: [{ "team.userId": request.user._id }],
  }).populate("auction.currentPlayerId");

  if (!updatedRoom) {
    throw new AppError(
      409,
      "Your team changed while releasing players. Refresh and try again.",
      "TEAM_RELEASE_RACE",
    );
  }

  request.app
    .get("io")
    .to(`room:${room.id}`)
    .emit("auction:state", { room: updatedRoom });
  const updatedTeam = updatedRoom.participants.find((item) =>
    item.userId.equals(request.user._id),
  );
  response.json({ room: updatedRoom, team: updatedTeam });
}

router.delete(
  "/:roomId/team",
  asyncHandler(async (request, response) => {
    await releaseTeamPlayers(request, response);
  }),
);

router.delete(
  "/:roomId/team/:playerId",
  asyncHandler(async (request, response) => {
    const playerId = parseObjectId(request.params.playerId, "playerId");
    await releaseTeamPlayers(request, response, playerId);
  }),
);

router.get(
  "/:roomId/leaderboard",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    const leaderboard = [...room.participants]
      .map((participant) => ({
        teamName: participant.teamName,
        userId: participant.userId,
        spentLakhs: participant.spentLakhs,
        players: participant.squad.length,
        points: participant.points,
        matchStats: participant.matchStats,
      }))
      .sort(
        (left, right) =>
          right.points - left.points ||
          (right.matchStats?.netRunRate ?? 0) -
            (left.matchStats?.netRunRate ?? 0),
      );
    response.json({ leaderboard });
  }),
);

router.get(
  "/:roomId/matches",
  asyncHandler(async (request, response) => {
    let room = await getRoomForUser(request.params.roomId, request.user._id);
    if (
      room.status === "completed" &&
      room.matches.length === 0 &&
      room.participants.length >= 2
    ) {
      const matches = createDoubleRoundRobinSchedule(room.participants);
      room = await Room.findOneAndUpdate(
        {
          _id: room._id,
          status: "completed",
          $or: [{ matches: { $exists: false } }, { matches: { $size: 0 } }],
        },
        { $set: { matches } },
        { new: true },
      );
      if (!room) {
        room = await Room.findById(
          parseObjectId(request.params.roomId, "roomId"),
        );
        if (!room) throw new AppError(404, "Room not found.", "ROOM_NOT_FOUND");
      }
    }
    response.json({
      roomId: room.id,
      matches: room.matches.map((match, index) => ({
        id: match.id,
        round: match.round,
        matchNumber: index + 1,
        oversPerInnings: match.oversPerInnings,
        homeTeamId: match.homeTeamId,
        homeTeamName: match.homeTeamName,
        awayTeamId: match.awayTeamId,
        awayTeamName: match.awayTeamName,
        status: match.status,
        result: match.result ?? null,
      })),
      roomStatus: room.status,
    });
  }),
);

router.patch(
  "/:roomId/matches/:matchId/overs",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    if (!room.createdBy.equals(request.user._id)) {
      throw new AppError(
        403,
        "Only the room host can change fixture overs.",
        "HOST_REQUIRED",
      );
    }
    const oversPerInnings = request.body.oversPerInnings;
    if (!MATCH_OVERS_OPTIONS.includes(oversPerInnings)) {
      throw new AppError(
        400,
        "Choose 2, 5, 10, 15, or 20 overs per innings.",
        "INVALID_MATCH_OVERS",
      );
    }
    const fixture = room.matches.id(request.params.matchId);
    if (!fixture)
      throw new AppError(
        404,
        "That match fixture was not found in this room.",
        "MATCH_NOT_FOUND",
      );
    if (fixture.status !== "scheduled") {
      throw new AppError(
        409,
        "Overs can only be changed before the match starts.",
        "MATCH_ALREADY_STARTED",
      );
    }

    const updatedRoom = await Room.findOneAndUpdate(
      {
        _id: room._id,
        createdBy: request.user._id,
        updatedAt: room.updatedAt,
        matches: { $elemMatch: { _id: fixture._id, status: "scheduled" } },
      },
      { $set: { "matches.$[fixture].oversPerInnings": oversPerInnings } },
      {
        arrayFilters: [
          { "fixture._id": fixture._id, "fixture.status": "scheduled" },
        ],
        new: true,
        runValidators: true,
      },
    );
    if (!updatedRoom) {
      throw new AppError(
        409,
        "This fixture changed before its overs could be updated. Reload and try again.",
        "FIXTURE_CHANGED",
      );
    }
    const updatedFixture = updatedRoom.matches.id(fixture.id);
    response.json({
      ok: true,
      matchId: updatedFixture.id,
      oversPerInnings: updatedFixture.oversPerInnings,
    });
  }),
);

router.post(
  "/:roomId/matches/reschedule-all",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    if (!room.createdBy.equals(request.user._id)) {
      throw new AppError(
        403,
        "Only the room host can reschedule fixtures.",
        "HOST_REQUIRED",
      );
    }

    if (room.matches.length === 0) {
      throw new AppError(
        409,
        "There are no fixtures to reschedule.",
        "NO_MATCHES",
      );
    }
    const refreshedMatches = refreshFixtures(room.matches);
    const refreshedCount = room.matches.length;

    const updatedRoom = await Room.findOneAndUpdate(
      {
        _id: room._id,
        createdBy: request.user._id,
        status: room.status,
        updatedAt: room.updatedAt,
      },
      {
        $set: {
          matches: refreshedMatches,
          participants: resetParticipantMatchStats(
            room.participants.map((participant) => participant.toObject()),
          ),
        },
      },
      { new: true, runValidators: true },
    );
    if (!updatedRoom) {
      throw new AppError(
        409,
        "The schedule changed before it could be rescheduled. Reload and try again.",
        "SCHEDULE_CHANGED",
      );
    }

    response.json({
      ok: true,
      rescheduledCount: refreshedCount,
      matches: updatedRoom.matches.map((match) => ({
        id: match.id,
        round: match.round,
        matchNumber: room.matches.indexOf(match) + 1,
        oversPerInnings: match.oversPerInnings,
        homeTeamId: match.homeTeamId,
        homeTeamName: match.homeTeamName,
        awayTeamId: match.awayTeamId,
        awayTeamName: match.awayTeamName,
        status: match.status,
      })),
    });
  }),
);

router.post(
  "/:roomId/matches/:matchId/start",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    const match = room.matches.id(request.params.matchId);

    if (!match)
      throw new AppError(
        404,
        "That match fixture was not found in this room.",
        "MATCH_NOT_FOUND",
      );
    const userIsHome = String(match.homeTeamId) === String(request.user._id);
    const userIsAway = String(match.awayTeamId) === String(request.user._id);
    if (!userIsHome && !userIsAway) {
      throw new AppError(
        403,
        "Only teams in this fixture can start the match.",
        "MATCH_TEAM_REQUIRED",
      );
    }

    if (match.status === "playing" && match.game) {
      return response.json({
        ok: true,
        match: {
          id: match.id,
          round: match.round,
          matchNumber: room.matches.indexOf(match) + 1,
          oversPerInnings: match.oversPerInnings,
          homeTeamId: match.homeTeamId,
          homeTeamName: match.homeTeamName,
          awayTeamId: match.awayTeamId,
          awayTeamName: match.awayTeamName,
          status: match.status,
        },
        game: publicMatchState(match.game, request.user._id),
      });
    }

    if (match.status !== "scheduled") {
      throw new AppError(
        409,
        "This match is no longer available to start.",
        "MATCH_ALREADY_STARTED",
      );
    }

    const homeParticipant = room.participants.find(
      (participant) => String(participant.userId) === String(match.homeTeamId),
    );
    const awayParticipant = room.participants.find(
      (participant) => String(participant.userId) === String(match.awayTeamId),
    );

    if (!homeParticipant || !awayParticipant) {
      throw new AppError(
        409,
        "This fixture is missing one of the team records.",
        "MATCH_TEAMS_MISSING",
      );
    }

    const gameState = createMatch({
      roomId: room.id,
      matchId: match.id,
      player1Id: match.homeTeamId,
      player2Id: match.awayTeamId,
      player1Squad: homeParticipant.squad,
      player2Squad: awayParticipant.squad,
      oversPerInnings: match.oversPerInnings,
    });

    const startedRoom = await Room.findOneAndUpdate(
      {
        _id: room._id,
        matches: { $elemMatch: { _id: match._id, status: "scheduled" } },
      },
      {
        $set: {
          "matches.$[fixture].status": "playing",
          "matches.$[fixture].game": gameState,
        },
      },
      {
        arrayFilters: [
          { "fixture._id": match._id, "fixture.status": "scheduled" },
        ],
        new: true,
      },
    );
    if (!startedRoom)
      throw new AppError(
        409,
        "Another player has already started this fixture.",
        "MATCH_START_RACE",
      );
    const updatedMatch = startedRoom.matches.id(match.id);
    request.app
      .get("io")
      .to(`room:${room.id}`)
      .emit("match:updated", { roomId: room.id, matchId: match.id });
    response.json({
      ok: true,
      match: {
        id: updatedMatch.id,
        round: updatedMatch.round,
        matchNumber: room.matches.indexOf(match) + 1,
        homeTeamId: updatedMatch.homeTeamId,
        homeTeamName: updatedMatch.homeTeamName,
        awayTeamId: updatedMatch.awayTeamId,
        awayTeamName: updatedMatch.awayTeamName,
        status: updatedMatch.status,
      },
      game: publicMatchState(updatedMatch.game, request.user._id),
    });
  }),
);

router.get(
  "/:roomId/matches/:matchId",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    const match = room.matches.id(request.params.matchId);
    if (!match)
      throw new AppError(
        404,
        "That match fixture was not found in this room.",
        "MATCH_NOT_FOUND",
      );
    response.json({
      match: {
        id: match.id,
        round: match.round,
        matchNumber: room.matches.indexOf(match) + 1,
        homeTeamId: match.homeTeamId,
        homeTeamName: match.homeTeamName,
        awayTeamId: match.awayTeamId,
        awayTeamName: match.awayTeamName,
        status: match.status,
        result: match.result ?? null,
      },
      game: match.game ? publicMatchState(match.game, request.user._id) : null,
    });
  }),
);

function applyMatchAction(game, action, playerId, body) {
  switch (action) {
    case "READY":
      markPlayerReady(game, playerId);
      break;
    case "CONFIRM_PLAYING_XI":
      confirmPlayingXI(game, playerId, body.playerIds);
      break;
    case "BAT_OR_BOWL":
      setTossDecision(game, playerId, body.decision);
      break;
    case "SET_BATTERS":
      selectBatters(game, playerId, body);
      break;
    case "SELECT_BOWLER":
      selectBowler(game, playerId, body.bowlerId);
      break;
    case "SUBMIT_NUMBER":
      submitNumber(game, playerId, body.number);
      break;
    default:
      throw new AppError(
        400,
        "Choose a valid match action.",
        "INVALID_MATCH_ACTION",
      );
  }
}

router.post(
  "/:roomId/matches/:matchId/actions",
  asyncHandler(async (request, response) => {
    let room = await getRoomForUser(request.params.roomId, request.user._id);
    let match = room.matches.id(request.params.matchId);
    if (!match)
      throw new AppError(
        404,
        "That match fixture was not found in this room.",
        "MATCH_NOT_FOUND",
      );
    let updatedRoom = null;
    for (let attempt = 0; attempt < 3 && !updatedRoom; attempt += 1) {
      if (match.status !== "playing" || !match.game) {
        throw new AppError(
          409,
          "This match is not accepting actions.",
          "MATCH_NOT_PLAYING",
        );
      }
      const game = structuredClone(match.game);
      try {
        applyMatchAction(
          game,
          request.body.action,
          request.user._id,
          request.body,
        );
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(
          400,
          error.message ?? "That match action is not valid.",
          "INVALID_MATCH_ACTION",
        );
      }
      const expectedRevision = match.game.revision ?? 0;
      game.revision = expectedRevision + 1;
      const completed = game.matchState === MATCH_STATES.COMPLETED;
      const update = {
        $set: {
          "matches.$[fixture].game": game,
          ...(completed
            ? {
                "matches.$[fixture].status": "completed",
                "matches.$[fixture].result": createMatchResult(match, game),
                participants: applyCompletedMatchStats(
                  room.participants.map((participant) =>
                    participant.toObject(),
                  ),
                  game,
                ),
              }
            : {}),
        },
      };
      updatedRoom = await Room.findOneAndUpdate(
        {
          _id: room._id,
          matches: {
            $elemMatch: {
              _id: match._id,
              status: "playing",
              "game.revision": expectedRevision,
            },
          },
        },
        update,
        {
          arrayFilters: [
            {
              "fixture._id": match._id,
              "fixture.status": "playing",
              "fixture.game.revision": expectedRevision,
            },
          ],
          new: true,
          runValidators: true,
        },
      );
      if (!updatedRoom && attempt < 2) {
        room = await getRoomForUser(request.params.roomId, request.user._id);
        match = room.matches.id(request.params.matchId);
      }
    }
    if (!updatedRoom) {
      throw new AppError(
        409,
        "The match changed while processing your action. Refresh and try again.",
        "MATCH_ACTION_RACE",
      );
    }

    const updatedMatch = updatedRoom.matches.id(match.id);
    request.app
      .get("io")
      .to(`room:${room.id}`)
      .emit("match:updated", { roomId: room.id, matchId: match.id });
    response.json({
      ok: true,
      match: {
        id: updatedMatch.id,
        status: updatedMatch.status,
        result: updatedMatch.result ?? null,
      },
      game: publicMatchState(updatedMatch.game, request.user._id),
    });
  }),
);

router.get(
  "/:roomId/history",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    const events = [...room.auction.events].reverse();
    response.json({ events });
  }),
);

router.patch(
  "/:roomId/settings",
  asyncHandler(async (request, response) => {
    const room = await getRoomForUser(request.params.roomId, request.user._id);
    if (!room.createdBy.equals(request.user._id))
      throw new AppError(
        403,
        "Only the room host can update room settings.",
        "HOST_REQUIRED",
      );
    if (room.status !== "lobby")
      throw new AppError(
        409,
        "Room settings cannot be changed after the auction starts.",
        "ROOM_ALREADY_STARTED",
      );

    const updates = {};
    if (request.body.name !== undefined) {
      const name = String(request.body.name).trim();
      if (name.length < 3 || name.length > 60)
        throw new AppError(
          400,
          "Room name must be between 3 and 60 characters.",
        );
      updates.name = name;
    }
    if (request.body.maxTeams !== undefined) {
      const maxTeams = request.body.maxTeams;
      if (
        !Number.isInteger(maxTeams) ||
        maxTeams < room.participants.length ||
        maxTeams > 10
      ) {
        throw new AppError(
          400,
          "Max teams must be between the current participant count and 10.",
        );
      }
      updates.maxTeams = maxTeams;
    }
    if (Object.keys(updates).length === 0)
      throw new AppError(400, "Provide at least one supported room setting.");

    const updated = await Room.findByIdAndUpdate(
      room._id,
      { $set: updates },
      { new: true, runValidators: true },
    );
    response.json({ room: updated });
  }),
);

export { getRoomForUser };
export default router;
