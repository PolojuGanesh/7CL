import { randomInt } from "node:crypto";
import { mapRunsToResult, isValidHandNumber } from "./cricketProbabilities.js";

export const MATCH_STATES = Object.freeze({
  WAITING_FOR_PLAYERS: "WAITING_FOR_PLAYERS",
  PLAYERS_READY: "PLAYERS_READY",
  PLAYING_XI_SELECTION: "PLAYING_XI_SELECTION",
  PLAYING_XI_CONFIRMED: "PLAYING_XI_CONFIRMED",
  TOSS: "TOSS",
  TOSS_COMPLETED: "TOSS_COMPLETED",
  FIRST_INNINGS: "FIRST_INNINGS",
  INNINGS_BREAK: "INNINGS_BREAK",
  SECOND_INNINGS: "SECOND_INNINGS",
  SUPER_OVER_TOSS: "SUPER_OVER_TOSS",
  SUPER_OVER_FIRST_INNINGS: "SUPER_OVER_FIRST_INNINGS",
  SUPER_OVER_INNINGS_BREAK: "SUPER_OVER_INNINGS_BREAK",
  SUPER_OVER_SECOND_INNINGS: "SUPER_OVER_SECOND_INNINGS",
  COMPLETED: "COMPLETED",
});

export const PLAYER_ROLES = Object.freeze({
  WICKET_KEEPER: "WICKET_KEEPER",
  BATTER: "BATTER",
  ALL_ROUNDER: "ALL_ROUNDER",
  BOWLER: "BOWLER",
});

export const ROLE_LIMITS = Object.freeze({
  WICKET_KEEPER: { min: 1, max: 3 },
  BATTER: { min: 2, max: 5 },
  ALL_ROUNDER: { min: 2, max: 5 },
  BOWLER: { min: 3, max: 5 },
});

export const MATCH_ACTIONS = Object.freeze({
  READY: "READY",
  SELECT_PLAYING_XI: "SELECT_PLAYING_XI",
  CONFIRM_PLAYING_XI: "CONFIRM_PLAYING_XI",
  TOSS_CHOICE: "TOSS_CHOICE",
  BAT_OR_BOWL: "BAT_OR_BOWL",
  SET_BATTERS: "SET_BATTERS",
  SELECT_BOWLER: "SELECT_BOWLER",
  SUBMIT_NUMBER: "SUBMIT_NUMBER",
});

export const BALL_SELECTION_SECONDS = 15;
export const BALL_RESULT_PAUSE_MS = 7000;
export const MATCH_OVERS_OPTIONS = Object.freeze([2, 5, 10, 15, 20]);

const ROLE_ALIASES = Object.freeze({
  "Wicket-keeper": PLAYER_ROLES.WICKET_KEEPER,
  WICKET_KEEPER: PLAYER_ROLES.WICKET_KEEPER,
  Batter: PLAYER_ROLES.BATTER,
  BATTER: PLAYER_ROLES.BATTER,
  "All-rounder": PLAYER_ROLES.ALL_ROUNDER,
  ALL_ROUNDER: PLAYER_ROLES.ALL_ROUNDER,
  Bowler: PLAYER_ROLES.BOWLER,
  BOWLER: PLAYER_ROLES.BOWLER,
});

const asId = (value) => (value == null ? null : String(value));
const inningsState = (isSuperOver, number) => {
  if (isSuperOver) {
    return number === 1
      ? MATCH_STATES.SUPER_OVER_FIRST_INNINGS
      : MATCH_STATES.SUPER_OVER_SECOND_INNINGS;
  }
  return number === 1
    ? MATCH_STATES.FIRST_INNINGS
    : MATCH_STATES.SECOND_INNINGS;
};

export function normalizeSquad(squad = []) {
  if (!Array.isArray(squad)) return [];
  return squad.filter(Boolean).map((player) => ({
    playerId: asId(player.playerId ?? player._id ?? player.id),
    name: player.name ?? "Unknown Player",
    role: ROLE_ALIASES[player.role] ?? player.role,
    ...(player.country ? { country: player.country } : {}),
  }));
}

export function toOversNotation(legalBalls) {
  const balls = Number.isFinite(legalBalls)
    ? Math.max(0, Number(legalBalls))
    : 0;
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

export function createMatch({
  roomId = "",
  matchId = "",
  player1Id = null,
  player2Id = null,
  player1Squad = [],
  player2Squad = [],
  oversPerInnings = 2,
} = {}) {
  if (!MATCH_OVERS_OPTIONS.includes(oversPerInnings)) {
    throw new Error("Match overs must be 2, 5, 10, 15, or 20.");
  }
  return {
    roomId: asId(roomId),
    matchId:
      asId(matchId) ??
      `match-${Date.now()}-${randomInt(0, 0x1000000).toString(16)}`,
    revision: 0,
    players: [asId(player1Id), asId(player2Id)].filter(Boolean),
    player1Id: asId(player1Id),
    player2Id: asId(player2Id),
    player1Squad: normalizeSquad(player1Squad),
    player2Squad: normalizeSquad(player2Squad),
    oversPerInnings,
    readyPlayers: [],
    player1PlayingXI: [],
    player2PlayingXI: [],
    player1XIConfirmed: false,
    player2XIConfirmed: false,
    matchState: MATCH_STATES.WAITING_FOR_PLAYERS,
    tossWinner: null,
    tossDecision: null,
    currentInnings: 0,
    battingPlayer: null,
    bowlingPlayer: null,
    strikerId: null,
    nonStrikerId: null,
    nextBatterSlot: null,
    bowlerId: null,
    lastOverBowlerId: null,
    dismissedBatters: [],
    score: 0,
    wickets: 0,
    legalBalls: 0,
    currentOver: 0,
    currentBall: 0,
    target: null,
    pendingBatterNumber: null,
    pendingBowlerNumber: null,
    ballDeadlineAt: null,
    nextBallAt: null,
    lastBallResult: null,
    ballHistory: [],
    inningsHistory: [],
    firstInnings: null,
    secondInnings: null,
    superOverNumber: 0,
    superOverHistory: [],
    winner: null,
    loser: null,
    winType: null,
    winMargin: null,
    matchStartedAt: new Date().toISOString(),
    matchCompletedAt: null,
  };
}

export function getPlayerMatchState(match, playerId) {
  if (!match || !playerId) return null;
  if (asId(match.player1Id) === asId(playerId)) return "player1";
  if (asId(match.player2Id) === asId(playerId)) return "player2";
  return null;
}

export function markPlayerReady(match, playerId) {
  if (
    match.matchState !== MATCH_STATES.WAITING_FOR_PLAYERS &&
    match.matchState !== MATCH_STATES.PLAYERS_READY
  ) {
    throw new Error("Players can only mark ready before Playing XI selection.");
  }
  if (!getPlayerMatchState(match, playerId))
    throw new Error("Player is not part of this match.");
  if (!match.readyPlayers.some((id) => asId(id) === asId(playerId))) {
    match.readyPlayers.push(asId(playerId));
  }
  if (match.readyPlayers.length === 2) {
    match.matchState = MATCH_STATES.PLAYING_XI_SELECTION;
  } else {
    match.matchState = MATCH_STATES.PLAYERS_READY;
  }
  return match;
}

export function validatePlayingXI({ squad = [], selected = [] }) {
  const selection = Array.isArray(selected) ? selected : [];
  const safeSquad = normalizeSquad(squad);
  const errors = [];
  const roleCounts = Object.fromEntries(
    Object.keys(ROLE_LIMITS).map((role) => [role, 0]),
  );
  const byId = new Map(safeSquad.map((player) => [player.playerId, player]));
  const selectedIds = new Set();

  if (selection.length !== 11)
    errors.push("Exactly 11 players must be selected.");

  for (const item of selection) {
    const id = asId(
      typeof item === "string"
        ? item
        : (item?.playerId ?? item?._id ?? item?.id),
    );
    if (!id) {
      errors.push("Every selected player must include a valid player ID.");
      continue;
    }
    if (selectedIds.has(id)) {
      errors.push(`Duplicate player selected: ${id}.`);
      continue;
    }
    selectedIds.add(id);
    const player = byId.get(id);
    if (!player) {
      errors.push(`Player ${id} is not in the squad.`);
      continue;
    }
    if (!Object.hasOwn(roleCounts, player.role)) {
      errors.push(`Player ${id} has an invalid role.`);
      continue;
    }
    roleCounts[player.role] += 1;
  }

  for (const [role, limits] of Object.entries(ROLE_LIMITS)) {
    if (roleCounts[role] < limits.min || roleCounts[role] > limits.max) {
      errors.push(
        `${role} count must be between ${limits.min} and ${limits.max}.`,
      );
    }
  }
  return { valid: errors.length === 0, errors, roleCounts };
}

export function confirmPlayingXI(match, playerId, selectedPlayers) {
  if (
    match.matchState !== MATCH_STATES.PLAYING_XI_SELECTION &&
    match.matchState !== MATCH_STATES.PLAYING_XI_CONFIRMED
  ) {
    throw new Error("Playing XI selection is not active.");
  }
  const slot = getPlayerMatchState(match, playerId);
  if (!slot) throw new Error("Player is not part of this match.");
  if (
    (slot === "player1" && match.player1XIConfirmed) ||
    (slot === "player2" && match.player2XIConfirmed)
  ) {
    throw new Error("Your Playing XI is locked for this match.");
  }
  const squad = slot === "player1" ? match.player1Squad : match.player2Squad;
  const validation = validatePlayingXI({ squad, selected: selectedPlayers });
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  const byId = new Map(squad.map((player) => [player.playerId, player]));
  const xi = selectedPlayers.map((item) => {
    const id = asId(
      typeof item === "string" ? item : (item.playerId ?? item._id ?? item.id),
    );
    const player = byId.get(id);
    return { playerId: id, name: player.name, role: player.role };
  });

  if (slot === "player1") {
    match.player1PlayingXI = xi;
    match.player1XIConfirmed = true;
  } else {
    match.player2PlayingXI = xi;
    match.player2XIConfirmed = true;
  }
  if (match.player1XIConfirmed && match.player2XIConfirmed) {
    startToss(match);
  } else {
    match.matchState = MATCH_STATES.PLAYING_XI_CONFIRMED;
  }
  return match;
}

export function startToss(match) {
  if (!match.player1XIConfirmed || !match.player2XIConfirmed) {
    throw new Error("Both Playing XIs must be confirmed before the toss.");
  }
  match.tossWinner = match.players[randomInt(0, 2)];
  match.tossDecision = null;
  match.matchState =
    match.superOverNumber > 0
      ? MATCH_STATES.SUPER_OVER_TOSS
      : MATCH_STATES.TOSS_COMPLETED;
  return match;
}

export function setTossDecision(match, playerId, decision) {
  if (
    ![
      MATCH_STATES.TOSS,
      MATCH_STATES.TOSS_COMPLETED,
      MATCH_STATES.SUPER_OVER_TOSS,
    ].includes(match.matchState)
  ) {
    throw new Error("The toss is not active.");
  }
  if (asId(match.tossWinner) !== asId(playerId)) {
    throw new Error("Only the toss winner may choose to bat or bowl.");
  }
  if (!["BAT", "BOWL"].includes(decision))
    throw new Error("Toss decision must be BAT or BOWL.");

  match.tossDecision = decision;
  const otherPlayer = match.players.find((id) => asId(id) !== asId(playerId));
  match.battingPlayer = decision === "BAT" ? asId(playerId) : otherPlayer;
  match.bowlingPlayer =
    asId(match.battingPlayer) === asId(match.player1Id)
      ? asId(match.player2Id)
      : asId(match.player1Id);
  startInnings(match, 1, match.superOverNumber > 0);
  return match;
}

function startInnings(match, innings, isSuperOver) {
  match.currentInnings = innings;
  match.score = 0;
  match.wickets = 0;
  match.legalBalls = 0;
  match.currentOver = 0;
  match.currentBall = 0;
  match.strikerId = null;
  match.nonStrikerId = null;
  match.nextBatterSlot = "openers";
  match.bowlerId = null;
  match.lastOverBowlerId = null;
  match.dismissedBatters = [];
  match.pendingBatterNumber = null;
  match.pendingBowlerNumber = null;
  match.ballDeadlineAt = null;
  match.nextBallAt = null;
  match.matchState = inningsState(isSuperOver, innings);
}

export function createInningsScorecard({
  balls = [],
  battingXI = [],
  bowlingXI = [],
  score = 0,
  wickets = 0,
  legalBalls = 0,
  completed = false,
} = {}) {
  const batters = new Map(
    battingXI.map((player) => [
      asId(player.playerId),
      {
        playerId: asId(player.playerId),
        name: player.name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        status: "DNB",
        dismissal: "",
      },
    ]),
  );
  const bowlers = new Map(
    bowlingXI.map((player) => [
      asId(player.playerId),
      {
        playerId: asId(player.playerId),
        name: player.name,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
      },
    ]),
  );
  const overs = new Map();

  for (const ball of balls) {
    let batter = batters.get(asId(ball.strikerId));
    if (!batter) {
      batter = {
        playerId: asId(ball.strikerId),
        name: ball.strikerName ?? "Batter",
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        status: "DNB",
        dismissal: "",
      };
      batters.set(batter.playerId, batter);
    }
    batter.status = "not out";
    batter.runs += ball.runs;
    batter.balls += 1;
    if (ball.runs === 4) batter.fours += 1;
    if (ball.runs === 6) batter.sixes += 1;
    if (ball.wicket) {
      batter.status = "out";
      batter.dismissal = `b ${ball.bowlerName ?? "Bowler"}`;
    }

    const nonStriker = batters.get(asId(ball.nonStrikerId));
    if (nonStriker && nonStriker.status === "DNB")
      nonStriker.status = "not out";

    let bowler = bowlers.get(asId(ball.bowlerId));
    if (!bowler) {
      bowler = {
        playerId: asId(ball.bowlerId),
        name: ball.bowlerName ?? "Bowler",
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
      };
      bowlers.set(bowler.playerId, bowler);
    }
    bowler.legalBalls += 1;
    bowler.runsConceded += ball.runs;
    if (ball.wicket) bowler.wickets += 1;

    let over = overs.get(ball.over);
    if (!over) {
      over = {
        over: ball.over,
        runs: 0,
        wickets: 0,
        score: ball.scoreAfterBall,
        wicketsTotal: ball.wicketsAfterBall,
        bowlerName: ball.bowlerName ?? "Bowler",
        complete: false,
      };
      overs.set(ball.over, over);
    }
    over.runs += ball.runs;
    if (ball.wicket) over.wickets += 1;
    over.score = ball.scoreAfterBall;
    over.wicketsTotal = ball.wicketsAfterBall;
    over.complete = ball.ball === 6;
  }

  const overRows = [...overs.values()];
  if (completed && overRows.length > 0)
    overRows[overRows.length - 1].complete = true;

  return {
    batters: [...batters.values()],
    bowlers: [...bowlers.values()].map((bowler) => ({
      ...bowler,
      overs: toOversNotation(bowler.legalBalls),
      economy:
        bowler.legalBalls === 0
          ? null
          : Number((bowler.runsConceded / (bowler.legalBalls / 6)).toFixed(2)),
    })),
    overs: overRows,
    total: {
      score,
      wickets,
      overs: toOversNotation(legalBalls),
    },
  };
}

function activeInnings(match) {
  return [
    MATCH_STATES.FIRST_INNINGS,
    MATCH_STATES.SECOND_INNINGS,
    MATCH_STATES.SUPER_OVER_FIRST_INNINGS,
    MATCH_STATES.SUPER_OVER_SECOND_INNINGS,
  ].includes(match.matchState);
}

function selectPlayingXI(match, playerId) {
  if (asId(playerId) === asId(match.player1Id)) return match.player1PlayingXI;
  if (asId(playerId) === asId(match.player2Id)) return match.player2PlayingXI;
  throw new Error("Player is not part of this match.");
}

function openBallSelectionIfReady(match) {
  if (
    !activeInnings(match) ||
    match.ballDeadlineAt ||
    (match.nextBallAt && Date.parse(match.nextBallAt) > Date.now())
  )
    return;
  if (!match.strikerId || !match.nonStrikerId || !match.bowlerId) return;
  match.nextBallAt = null;
  match.ballDeadlineAt = new Date(Date.now() + BALL_SELECTION_SECONDS * 1000);
  return true;
}

export function startNextBallSelection(match) {
  return openBallSelectionIfReady(match) === true;
}

export function selectBatters(match, playerId, choices = {}) {
  if (!activeInnings(match) || asId(playerId) !== asId(match.battingPlayer)) {
    throw new Error("Only the batting team can select its batters.");
  }
  if (match.nextBallAt && Date.parse(match.nextBallAt) > Date.now()) {
    throw new Error("Wait for the ball result before selecting batters.");
  }

  const selectedIds = selectPlayingXI(match, playerId).map((player) =>
    asId(player.playerId),
  );
  if (match.nextBatterSlot === "openers") {
    const strikerId = asId(choices.strikerId);
    const nonStrikerId = asId(choices.nonStrikerId);
    if (
      !strikerId ||
      !nonStrikerId ||
      strikerId === nonStrikerId ||
      !selectedIds.includes(strikerId) ||
      !selectedIds.includes(nonStrikerId)
    ) {
      throw new Error("Choose two different batters from your Playing XI.");
    }
    match.strikerId = strikerId;
    match.nonStrikerId = nonStrikerId;
  } else if (
    match.nextBatterSlot === "striker" ||
    match.nextBatterSlot === "nonStriker"
  ) {
    const batterId = asId(choices.batterId);
    if (
      !batterId ||
      !selectedIds.includes(batterId) ||
      batterId === asId(match.strikerId) ||
      batterId === asId(match.nonStrikerId) ||
      match.dismissedBatters?.some(
        (dismissedId) => asId(dismissedId) === batterId,
      )
    ) {
      throw new Error("Choose an available batter from your Playing XI.");
    }
    match[match.nextBatterSlot === "striker" ? "strikerId" : "nonStrikerId"] =
      batterId;
  } else {
    throw new Error("No batter selection is currently required.");
  }
  match.nextBatterSlot = null;
  openBallSelectionIfReady(match);
  return match;
}

export function selectBowler(match, playerId, bowlerId) {
  if (!activeInnings(match) || asId(playerId) !== asId(match.bowlingPlayer)) {
    throw new Error("Only the bowling team can select its bowler.");
  }
  if (match.nextBallAt && Date.parse(match.nextBallAt) > Date.now()) {
    throw new Error("Wait for the ball result before selecting a bowler.");
  }
  if (match.bowlerId)
    throw new Error("The bowler is already selected for this over.");
  const selectedId = asId(bowlerId);
  if (
    !selectedId ||
    !selectPlayingXI(match, playerId).some(
      (player) => asId(player.playerId) === selectedId,
    )
  ) {
    throw new Error("Choose a bowler from your Playing XI.");
  }
  if (selectedId === asId(match.lastOverBowlerId)) {
    throw new Error("A bowler cannot bowl consecutive overs.");
  }
  match.bowlerId = selectedId;
  openBallSelectionIfReady(match);
  return match;
}

function appendInnings(match) {
  const battingXI =
    asId(match.battingPlayer) === asId(match.player1Id)
      ? match.player1PlayingXI
      : match.player2PlayingXI;
  const bowlingXI =
    asId(match.bowlingPlayer) === asId(match.player1Id)
      ? match.player1PlayingXI
      : match.player2PlayingXI;
  const ballHistory = match.ballHistory.filter(
    (ball) =>
      ball.superOverNumber === match.superOverNumber &&
      ball.inningsNumber === match.currentInnings,
  );
  const innings = {
    superOverNumber: match.superOverNumber,
    inningsNumber: match.currentInnings,
    battingPlayer: asId(match.battingPlayer),
    bowlingPlayer: asId(match.bowlingPlayer),
    score: match.score,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    overs: toOversNotation(match.legalBalls),
    ballHistory,
    scorecard: createInningsScorecard({
      balls: ballHistory,
      battingXI,
      bowlingXI,
      score: match.score,
      wickets: match.wickets,
      legalBalls: match.legalBalls,
      completed: true,
    }),
  };
  match.inningsHistory.push(innings);
  if (match.superOverNumber > 0) match.superOverHistory.push(innings);
  if (match.superOverNumber === 0 && match.currentInnings === 1)
    match.firstInnings = innings;
  if (match.superOverNumber === 0 && match.currentInnings === 2)
    match.secondInnings = innings;
  return innings;
}

export function validateNumberSelection(match, playerId, value) {
  if (match.nextBallAt && Date.parse(match.nextBallAt) > Date.now()) {
    throw new Error(
      "Wait for the ball result to finish before choosing again.",
    );
  }
  if (!match.player1Id || !match.player2Id)
    throw new Error("Match requires exactly two players.");
  if (
    ![
      MATCH_STATES.FIRST_INNINGS,
      MATCH_STATES.SECOND_INNINGS,
      MATCH_STATES.SUPER_OVER_FIRST_INNINGS,
      MATCH_STATES.SUPER_OVER_SECOND_INNINGS,
    ].includes(match.matchState)
  ) {
    throw new Error(
      "The current match state does not allow a number submission.",
    );
  }
  if (!match.strikerId || !match.nonStrikerId || !match.bowlerId) {
    throw new Error(
      "Both teams must select their players before the next ball.",
    );
  }
  if (!getPlayerMatchState(match, playerId))
    throw new Error("Player does not belong to this match.");
  if (!isValidHandNumber(value))
    throw new Error("Choose an integer from 1 to 6.");
  if (
    asId(playerId) === asId(match.battingPlayer) &&
    match.pendingBatterNumber !== null
  ) {
    throw new Error("You already submitted a number for this ball.");
  }
  if (
    asId(playerId) === asId(match.bowlingPlayer) &&
    match.pendingBowlerNumber !== null
  ) {
    throw new Error("You already submitted a number for this ball.");
  }
  return {
    isBatter: asId(playerId) === asId(match.battingPlayer),
    isBowler: asId(playerId) === asId(match.bowlingPlayer),
  };
}

function inningsEnded(match) {
  const superOver = match.superOverNumber > 0;
  const wicketsLimit = superOver ? 2 : 10;
  const ballsLimit = superOver ? 6 : match.oversPerInnings * 6;
  const chasing = match.currentInnings === 2;
  return (
    match.wickets >= wicketsLimit ||
    match.legalBalls >= ballsLimit ||
    (chasing && match.target !== null && match.score >= match.target)
  );
}

function finishMatch(match, winner, winType, winMargin) {
  match.winner = asId(winner);
  match.loser = match.players.find((id) => asId(id) !== asId(winner));
  match.winType = winType;
  match.winMargin = winMargin;
  match.matchState = MATCH_STATES.COMPLETED;
  match.ballDeadlineAt = null;
  match.nextBallAt = null;
  match.matchCompletedAt = new Date().toISOString();
}

function finishSecondInnings(match, innings) {
  const first = match.inningsHistory.find(
    (item) =>
      item.superOverNumber === match.superOverNumber &&
      item.inningsNumber === 1,
  );
  if (innings.score >= match.target) {
    finishMatch(
      match,
      innings.battingPlayer,
      "CHASE_SUCCESS",
      `${Math.max(0, (match.superOverNumber > 0 ? 2 : 10) - innings.wickets)} wickets`,
    );
    return;
  }
  if (innings.score === first.score) {
    if (match.superOverNumber === 0) {
      startSuperOver(match);
    } else {
      match.superOverNumber += 1;
      match.tossWinner = null;
      match.tossDecision = null;
      match.target = null;
      startToss(match);
    }
    return;
  }
  finishMatch(
    match,
    first.battingPlayer,
    "RUNS_MARGIN",
    `${first.score - innings.score} runs`,
  );
}

export function resolveHandCricketBall(match, choices = {}) {
  const batterNumber = choices.batterNumber ?? match.pendingBatterNumber;
  const bowlerNumber = choices.bowlerNumber ?? match.pendingBowlerNumber;
  if (!isValidHandNumber(batterNumber) || !isValidHandNumber(bowlerNumber)) {
    throw new Error(
      "Both players must submit a valid number before resolution.",
    );
  }
  const matching = batterNumber === bowlerNumber;
  const runs = matching ? 0 : batterNumber;
  const overEnds = (match.legalBalls + 1) % 6 === 0;
  const battingXI =
    asId(match.battingPlayer) === asId(match.player1Id)
      ? match.player1PlayingXI
      : match.player2PlayingXI;
  const bowlingXI =
    asId(match.bowlingPlayer) === asId(match.player1Id)
      ? match.player1PlayingXI
      : match.player2PlayingXI;
  const striker = battingXI.find(
    (player) => asId(player.playerId) === asId(match.strikerId),
  );
  const bowler = bowlingXI.find(
    (player) => asId(player.playerId) === asId(match.bowlerId),
  );
  if (matching) match.wickets += 1;
  else match.score += runs;
  match.legalBalls += 1;
  match.currentOver = Math.floor(match.legalBalls / 6);
  match.currentBall = match.legalBalls % 6;

  const result = {
    ballId: `${match.matchId}:${match.superOverNumber}:${match.currentInnings}:${match.legalBalls}`,
    inningsNumber: match.currentInnings,
    superOverNumber: match.superOverNumber,
    over: Math.floor((match.legalBalls - 1) / 6) + 1,
    ball: ((match.legalBalls - 1) % 6) + 1,
    batterNumber,
    bowlerNumber,
    strikerId: asId(match.strikerId),
    nonStrikerId: asId(match.nonStrikerId),
    bowlerId: asId(match.bowlerId),
    strikerName: striker?.name ?? "Batter",
    nonStrikerName:
      battingXI.find(
        (player) => asId(player.playerId) === asId(match.nonStrikerId),
      )?.name ?? "Batter",
    bowlerName: bowler?.name ?? "Bowler",
    result: matching ? "WICKET" : mapRunsToResult(runs),
    runs,
    wicket: matching,
    scoreAfterBall: match.score,
    wicketsAfterBall: match.wickets,
    timestamp: new Date().toISOString(),
  };
  match.lastBallResult = result;
  match.ballHistory.push(result);
  match.pendingBatterNumber = null;
  match.pendingBowlerNumber = null;
  match.ballDeadlineAt = null;

  if (matching) {
    if (!Array.isArray(match.dismissedBatters)) match.dismissedBatters = [];
    match.dismissedBatters.push(asId(match.strikerId));
    match.strikerId = null;
    match.nextBatterSlot = "striker";
  } else if (runs % 2 === 1) {
    [match.strikerId, match.nonStrikerId] = [
      match.nonStrikerId,
      match.strikerId,
    ];
  }
  if (overEnds) {
    if (match.strikerId) {
      [match.strikerId, match.nonStrikerId] = [
        match.nonStrikerId,
        match.strikerId,
      ];
    } else {
      match.strikerId = match.nonStrikerId;
      match.nonStrikerId = null;
      match.nextBatterSlot = "nonStriker";
    }
    match.lastOverBowlerId = match.bowlerId;
    match.bowlerId = null;
  }

  if (inningsEnded(match)) {
    const innings = appendInnings(match);
    if (match.currentInnings === 1) {
      match.target = innings.score + 1;
      const previousBatter = match.battingPlayer;
      match.battingPlayer = asId(match.bowlingPlayer);
      match.bowlingPlayer = asId(previousBatter);
      startInnings(match, 2, match.superOverNumber > 0);
    } else {
      finishSecondInnings(match, innings);
    }
  }
  if (
    match.matchState !== MATCH_STATES.COMPLETED &&
    [
      MATCH_STATES.FIRST_INNINGS,
      MATCH_STATES.SECOND_INNINGS,
      MATCH_STATES.SUPER_OVER_FIRST_INNINGS,
      MATCH_STATES.SUPER_OVER_SECOND_INNINGS,
    ].includes(match.matchState)
  ) {
    match.nextBallAt = new Date(Date.now() + BALL_RESULT_PAUSE_MS);
    match.ballDeadlineAt = null;
  }
  return result;
}

export function submitNumber(match, playerId, value) {
  const role = validateNumberSelection(match, playerId, value);
  if (role.isBatter) match.pendingBatterNumber = value;
  else if (role.isBowler) match.pendingBowlerNumber = value;
  else throw new Error("Player has no active batting or bowling role.");

  if (
    match.pendingBatterNumber === null ||
    match.pendingBowlerNumber === null
  ) {
    return { resolved: false, match };
  }
  return { resolved: true, result: resolveHandCricketBall(match), match };
}

export function resolveTimedOutBall(match) {
  if (!match.ballDeadlineAt || Date.parse(match.ballDeadlineAt) > Date.now())
    return null;
  if (match.pendingBatterNumber === null)
    match.pendingBatterNumber = randomInt(1, 7);
  if (match.pendingBowlerNumber === null)
    match.pendingBowlerNumber = randomInt(1, 7);
  return resolveHandCricketBall(match);
}

export function startSuperOver(match) {
  match.superOverNumber = 1;
  match.tossWinner = null;
  match.tossDecision = null;
  match.target = null;
  match.ballDeadlineAt = null;
  startToss(match);
  return match;
}

export function publicMatchState(match, playerId) {
  const slot = getPlayerMatchState(match, playerId);
  if (!slot) throw new Error("Player is not part of this match.");
  const ownPlayer1 = slot === "player1";
  const ownSquad = ownPlayer1 ? match.player1Squad : match.player2Squad;
  const ownXI = ownPlayer1 ? match.player1PlayingXI : match.player2PlayingXI;
  const ownXIConfirmed = ownPlayer1
    ? match.player1XIConfirmed
    : match.player2XIConfirmed;
  const otherXI = ownPlayer1 ? match.player2PlayingXI : match.player1PlayingXI;
  const otherXIConfirmed = ownPlayer1
    ? match.player2XIConfirmed
    : match.player1XIConfirmed;
  const battingXI =
    asId(match.battingPlayer) === asId(match.player1Id)
      ? match.player1PlayingXI
      : match.player2PlayingXI;
  const bowlingXI =
    asId(match.bowlingPlayer) === asId(match.player1Id)
      ? match.player1PlayingXI
      : match.player2PlayingXI;
  const myNumberPending =
    asId(match.battingPlayer) === asId(playerId)
      ? match.pendingBatterNumber !== null
      : match.pendingBowlerNumber !== null;
  const opponentNumberPending =
    asId(match.battingPlayer) === asId(match.player1Id)
      ? (ownPlayer1 ? match.pendingBowlerNumber : match.pendingBatterNumber) !==
        null
      : (ownPlayer1 ? match.pendingBatterNumber : match.pendingBowlerNumber) !==
        null;
  return {
    roomId: match.roomId,
    matchId: match.matchId,
    oversPerInnings: match.oversPerInnings,
    revision: match.revision,
    players: match.players,
    player1Id: match.player1Id,
    player2Id: match.player2Id,
    ...(ownPlayer1 ? { player1Squad: ownSquad } : { player2Squad: ownSquad }),
    ownSquad,
    readyPlayers: match.readyPlayers,
    ...(ownPlayer1
      ? { player1PlayingXI: match.player1PlayingXI }
      : { player2PlayingXI: match.player2PlayingXI }),
    ...(otherXIConfirmed
      ? ownPlayer1
        ? { player2PlayingXI: otherXI }
        : { player1PlayingXI: otherXI }
      : {}),
    ownPlayingXI: ownXI,
    ownXIConfirmed,
    opponentXIConfirmed: otherXIConfirmed,
    player1XIConfirmed: match.player1XIConfirmed,
    player2XIConfirmed: match.player2XIConfirmed,
    matchState: match.matchState,
    tossWinner: match.tossWinner,
    tossDecision: match.tossDecision,
    currentInnings: match.currentInnings,
    battingPlayer: match.battingPlayer,
    bowlingPlayer: match.bowlingPlayer,
    strikerId: match.strikerId,
    nonStrikerId: match.nonStrikerId,
    nextBatterSlot: match.nextBatterSlot,
    bowlerId: match.bowlerId,
    dismissedBatters: match.dismissedBatters,
    battingXI,
    bowlingXI,
    score: match.score,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    currentOver: match.currentOver,
    currentBall: match.currentBall,
    target: match.target,
    myNumberSubmitted: myNumberPending,
    opponentNumberSubmitted: opponentNumberPending,
    ballDeadlineAt: match.ballDeadlineAt,
    nextBallAt: match.nextBallAt,
    lastBallResult: match.lastBallResult,
    ballHistory: match.ballHistory,
    inningsHistory: match.inningsHistory,
    firstInnings: match.firstInnings,
    secondInnings: match.secondInnings,
    scorecard: createInningsScorecard({
      balls: match.ballHistory.filter(
        (ball) =>
          ball.superOverNumber === match.superOverNumber &&
          ball.inningsNumber === match.currentInnings,
      ),
      battingXI,
      bowlingXI,
      score: match.score,
      wickets: match.wickets,
      legalBalls: match.legalBalls,
    }),
    superOverNumber: match.superOverNumber,
    superOverHistory: match.superOverHistory,
    winner: match.winner,
    loser: match.loser,
    winType: match.winType,
    winMargin: match.winMargin,
    matchStartedAt: match.matchStartedAt,
    matchCompletedAt: match.matchCompletedAt,
  };
}
