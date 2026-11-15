import test from "node:test";
import assert from "node:assert/strict";

import {
  MATCH_STATES,
  BALL_SELECTION_SECONDS,
  createMatch,
  validatePlayingXI,
  markPlayerReady,
  confirmPlayingXI,
  setTossDecision,
  selectBatters,
  selectBowler,
  submitNumber,
  publicMatchState,
  resolveTimedOutBall,
  createInningsScorecard,
} from "../src/services/cricketGame.js";

const buildSquad = () => [
  { playerId: "p1", name: "A", role: "WICKET_KEEPER" },
  { playerId: "p2", name: "B", role: "BATTER" },
  { playerId: "p3", name: "C", role: "BATTER" },
  { playerId: "p4", name: "D", role: "BATTER" },
  { playerId: "p5", name: "E", role: "ALL_ROUNDER" },
  { playerId: "p6", name: "F", role: "ALL_ROUNDER" },
  { playerId: "p7", name: "G", role: "BOWLER" },
  { playerId: "p8", name: "H", role: "BOWLER" },
  { playerId: "p9", name: "I", role: "BOWLER" },
  { playerId: "p10", name: "J", role: "BOWLER" },
  { playerId: "p11", name: "K", role: "BATTER" },
];

function selectCurrentPlayers(
  match,
  { strikerId = "p2", nonStrikerId = "p3", bowlerId = "p7" } = {},
) {
  match.player1PlayingXI = buildSquad().map(({ playerId, name, role }) => ({
    playerId,
    name,
    role,
  }));
  match.player2PlayingXI = buildSquad().map(({ playerId, name, role }) => ({
    playerId,
    name,
    role,
  }));
  match.nextBatterSlot = "openers";
  selectBatters(match, match.battingPlayer, { strikerId, nonStrikerId });
  selectBowler(match, match.bowlingPlayer, bowlerId);
}

test("validatePlayingXI accepts a valid 11-player squad selection", () => {
  const selection = buildSquad();
  const result = validatePlayingXI({ squad: selection, selected: selection });
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
});

test("validatePlayingXI rejects invalid roster composition", () => {
  const selection = buildSquad().slice(0, 10);
  const result = validatePlayingXI({
    squad: buildSquad(),
    selected: selection,
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((message) => message.includes("11 players")));
});

test("each scheduled fixture starts with independent fresh match state", () => {
  const firstFixture = createMatch({
    roomId: "room-1",
    matchId: "fixture-1",
    player1Id: "u1",
    player2Id: "u2",
    player1Squad: buildSquad(),
    player2Squad: buildSquad(),
  });
  firstFixture.score = 42;
  firstFixture.wickets = 3;
  firstFixture.tossWinner = "u1";
  firstFixture.player1XIConfirmed = true;

  const secondFixture = createMatch({
    roomId: "room-1",
    matchId: "fixture-2",
    player1Id: "u1",
    player2Id: "u2",
    player1Squad: buildSquad(),
    player2Squad: buildSquad(),
  });

  assert.notEqual(firstFixture.matchId, secondFixture.matchId);
  assert.equal(secondFixture.matchState, MATCH_STATES.WAITING_FOR_PLAYERS);
  assert.equal(secondFixture.score, 0);
  assert.equal(secondFixture.wickets, 0);
  assert.equal(secondFixture.tossWinner, null);
  assert.equal(secondFixture.player1XIConfirmed, false);
  assert.equal(secondFixture.ballHistory.length, 0);
});

test("a match confirms both XIs and starts toss flow", () => {
  const match = createMatch({
    roomId: "room-1",
    player1Id: "u1",
    player2Id: "u2",
    player1Squad: buildSquad(),
    player2Squad: buildSquad(),
  });

  markPlayerReady(match, "u1");
  markPlayerReady(match, "u2");
  confirmPlayingXI(match, "u1", buildSquad());
  confirmPlayingXI(match, "u2", buildSquad());
  assert.equal(match.matchState, MATCH_STATES.TOSS_COMPLETED);
  assert.ok(["u1", "u2"].includes(match.tossWinner));

  setTossDecision(match, match.tossWinner, "BAT");
  assert.equal(match.matchState, MATCH_STATES.FIRST_INNINGS);
  selectCurrentPlayers(match);
  const initialSelectionTime = Date.parse(match.ballDeadlineAt) - Date.now();
  assert.ok(initialSelectionTime > (BALL_SELECTION_SECONDS - 1) * 1000);
  assert.ok(initialSelectionTime <= BALL_SELECTION_SECONDS * 1000);
});

test("hand cricket resolves matching numbers as wickets and different numbers as runs", () => {
  const match = createMatch({
    roomId: "room-1",
    player1Id: "u1",
    player2Id: "u2",
    player1Squad: buildSquad(),
    player2Squad: buildSquad(),
  });

  match.player1XIConfirmed = true;
  match.player2XIConfirmed = true;
  match.tossWinner = "u1";
  match.currentInnings = 1;
  match.tossDecision = "BAT";
  match.battingPlayer = "u1";
  match.bowlingPlayer = "u2";
  match.matchState = MATCH_STATES.FIRST_INNINGS;
  selectCurrentPlayers(match);

  const wicketBall = submitNumber(match, "u1", 4);
  assert.equal(wicketBall.resolved, false);
  const wicketDelivery = submitNumber(match, "u2", 4);
  assert.equal(wicketDelivery.result.result, "WICKET");
  assert.equal(match.wickets, 1);
  assert.equal(wicketDelivery.result.strikerId, "p2");
  assert.equal(match.strikerId, null);
  assert.equal(match.nextBatterSlot, "striker");
  assert.equal(match.ballDeadlineAt, null);
  assert.ok(match.nextBallAt > new Date());
  assert.throws(() => submitNumber(match, "u1", 6), /Wait for the ball result/);

  match.nextBallAt = null;
  assert.throws(
    () => selectBatters(match, "u1", { batterId: "p2" }),
    /available batter/,
  );
  selectBatters(match, "u1", { batterId: "p4" });
  const secondBall = submitNumber(match, "u1", 6);
  assert.equal(secondBall.resolved, false);
  const resolvedSecondBall = submitNumber(match, "u2", 2);
  assert.equal(resolvedSecondBall.result.result, "SIX");
  assert.equal(match.score, 6);
});

test("teams choose batters and bowler, with strike rotating and a new bowler chosen each over", () => {
  const match = createMatch({
    roomId: "room-1",
    player1Id: "u1",
    player2Id: "u2",
    player1Squad: buildSquad(),
    player2Squad: buildSquad(),
  });
  match.currentInnings = 1;
  match.battingPlayer = "u1";
  match.bowlingPlayer = "u2";
  match.matchState = MATCH_STATES.FIRST_INNINGS;
  selectCurrentPlayers(match);

  assert.equal(match.strikerId, "p2");
  assert.equal(match.nonStrikerId, "p3");
  assert.equal(match.bowlerId, "p7");
  assert.throws(
    () => selectBatters(match, "u2", { strikerId: "p2", nonStrikerId: "p3" }),
    /Only the batting team/,
  );

  submitNumber(match, "u1", 1);
  const oddRunBall = submitNumber(match, "u2", 2).result;
  assert.equal(oddRunBall.strikerId, "p2");
  assert.equal(match.strikerId, "p3");
  assert.equal(match.nonStrikerId, "p2");

  for (let ball = 1; ball < 6; ball += 1) {
    match.nextBallAt = null;
    submitNumber(match, "u1", 2);
    submitNumber(match, "u2", 1);
  }

  assert.equal(match.legalBalls, 6);
  assert.equal(match.bowlerId, null);
  assert.equal(match.strikerId, "p2");
  assert.equal(match.nonStrikerId, "p3");
  const liveScorecard = publicMatchState(match, "u1").scorecard;
  assert.deepEqual(liveScorecard.total, {
    score: 11,
    wickets: 0,
    overs: "1.0",
  });
  assert.equal(
    liveScorecard.batters.find((batter) => batter.playerId === "p2").runs,
    1,
  );
  assert.equal(
    liveScorecard.batters.find((batter) => batter.playerId === "p2").balls,
    1,
  );
  assert.equal(
    liveScorecard.batters.find((batter) => batter.playerId === "p3").runs,
    10,
  );
  assert.equal(
    liveScorecard.batters.find((batter) => batter.playerId === "p3").balls,
    5,
  );
  assert.equal(
    liveScorecard.bowlers.find((bowler) => bowler.playerId === "p7")
      .runsConceded,
    11,
  );
  assert.equal(liveScorecard.overs[0].complete, true);
  match.nextBallAt = null;
  assert.throws(() => selectBowler(match, "u2", "p7"), /consecutive overs/);
  selectBowler(match, "u2", "p8");
  assert.equal(match.bowlerId, "p8");
});

test("innings scorecard tracks each batter and bowler and marks completed overs", () => {
  const balls = [
    {
      over: 1,
      ball: 1,
      strikerId: "p2",
      nonStrikerId: "p3",
      bowlerId: "p7",
      strikerName: "B",
      nonStrikerName: "C",
      bowlerName: "G",
      runs: 4,
      wicket: false,
      scoreAfterBall: 4,
      wicketsAfterBall: 0,
    },
    {
      over: 1,
      ball: 2,
      strikerId: "p2",
      nonStrikerId: "p3",
      bowlerId: "p7",
      strikerName: "B",
      nonStrikerName: "C",
      bowlerName: "G",
      runs: 1,
      wicket: false,
      scoreAfterBall: 5,
      wicketsAfterBall: 0,
    },
    {
      over: 1,
      ball: 3,
      strikerId: "p3",
      nonStrikerId: "p2",
      bowlerId: "p7",
      strikerName: "C",
      nonStrikerName: "B",
      bowlerName: "G",
      runs: 6,
      wicket: false,
      scoreAfterBall: 11,
      wicketsAfterBall: 0,
    },
    {
      over: 1,
      ball: 4,
      strikerId: "p3",
      nonStrikerId: "p2",
      bowlerId: "p7",
      strikerName: "C",
      nonStrikerName: "B",
      bowlerName: "G",
      runs: 0,
      wicket: true,
      scoreAfterBall: 11,
      wicketsAfterBall: 1,
    },
    {
      over: 1,
      ball: 5,
      strikerId: "p4",
      nonStrikerId: "p2",
      bowlerId: "p7",
      strikerName: "D",
      nonStrikerName: "B",
      bowlerName: "G",
      runs: 2,
      wicket: false,
      scoreAfterBall: 13,
      wicketsAfterBall: 1,
    },
    {
      over: 1,
      ball: 6,
      strikerId: "p4",
      nonStrikerId: "p2",
      bowlerId: "p7",
      strikerName: "D",
      nonStrikerName: "B",
      bowlerName: "G",
      runs: 0,
      wicket: true,
      scoreAfterBall: 13,
      wicketsAfterBall: 2,
    },
  ];
  const scorecard = createInningsScorecard({
    balls,
    battingXI: buildSquad(),
    bowlingXI: buildSquad(),
    score: 13,
    wickets: 2,
    legalBalls: 6,
  });

  assert.deepEqual(
    scorecard.batters
      .slice(0, 4)
      .map(({ name, runs, balls: faced, fours, sixes, status, dismissal }) => ({
        name,
        runs,
        balls: faced,
        fours,
        sixes,
        status,
        dismissal,
      })),
    [
      {
        name: "A",
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        status: "DNB",
        dismissal: "",
      },
      {
        name: "B",
        runs: 5,
        balls: 2,
        fours: 1,
        sixes: 0,
        status: "not out",
        dismissal: "",
      },
      {
        name: "C",
        runs: 6,
        balls: 2,
        fours: 0,
        sixes: 1,
        status: "out",
        dismissal: "b G",
      },
      {
        name: "D",
        runs: 2,
        balls: 2,
        fours: 0,
        sixes: 0,
        status: "out",
        dismissal: "b G",
      },
    ],
  );
  assert.equal(
    scorecard.bowlers.find((bowler) => bowler.playerId === "p7").overs,
    "1.0",
  );
  assert.equal(
    scorecard.bowlers.find((bowler) => bowler.playerId === "p7").runsConceded,
    13,
  );
  assert.equal(
    scorecard.bowlers.find((bowler) => bowler.playerId === "p7").wickets,
    2,
  );
  assert.deepEqual(scorecard.overs, [
    {
      over: 1,
      runs: 13,
      wickets: 2,
      score: 13,
      wicketsTotal: 2,
      bowlerName: "G",
      complete: true,
    },
  ]);
  assert.deepEqual(scorecard.total, { score: 13, wickets: 2, overs: "1.0" });
});

test("pending hand-cricket numbers remain hidden until the ball resolves", () => {
  const match = createMatch({
    roomId: "room-1",
    player1Id: "u1",
    player2Id: "u2",
    player1Squad: buildSquad(),
    player2Squad: buildSquad(),
  });
  match.matchState = MATCH_STATES.FIRST_INNINGS;
  match.battingPlayer = "u1";
  match.bowlingPlayer = "u2";
  selectCurrentPlayers(match);

  submitNumber(match, "u1", 5);
  const opponentState = publicMatchState(match, "u2");
  assert.equal(opponentState.opponentNumberSubmitted, true);
  assert.equal("pendingBatterNumber" in opponentState, false);
  assert.equal("pendingBowlerNumber" in opponentState, false);
  assert.equal("player1Squad" in opponentState, false);
});

test("the server resolves an expired ball with a random missing selection", () => {
  const match = createMatch({
    roomId: "room-1",
    player1Id: "u1",
    player2Id: "u2",
    player1Squad: buildSquad(),
    player2Squad: buildSquad(),
  });
  match.matchState = MATCH_STATES.FIRST_INNINGS;
  match.currentInnings = 1;
  match.battingPlayer = "u1";
  match.bowlingPlayer = "u2";
  selectCurrentPlayers(match);
  submitNumber(match, "u1", 4);
  match.ballDeadlineAt = new Date(Date.now() - 1);

  const result = resolveTimedOutBall(match);
  assert.ok(result);
  assert.equal(result.batterNumber, 4);
  assert.ok(Number.isInteger(result.bowlerNumber));
  assert.ok(result.bowlerNumber >= 1 && result.bowlerNumber <= 6);
  assert.equal(match.pendingBatterNumber, null);
  assert.equal(match.pendingBowlerNumber, null);
  assert.equal(match.legalBalls, 1);
});

test("a completed two-innings match awards the chase", () => {
  const match = createMatch({
    roomId: "room-1",
    player1Id: "u1",
    player2Id: "u2",
    player1Squad: buildSquad(),
    player2Squad: buildSquad(),
  });
  match.player1XIConfirmed = true;
  match.player2XIConfirmed = true;
  match.tossWinner = "u1";
  match.currentInnings = 1;
  match.matchState = MATCH_STATES.FIRST_INNINGS;
  match.battingPlayer = "u1";
  match.bowlingPlayer = "u2";
  selectCurrentPlayers(match);

  for (let ball = 0; ball < 12; ball += 1) {
    submitNumber(match, "u1", 1);
    submitNumber(match, "u2", 2);
    match.nextBallAt = null;
    if (match.matchState === MATCH_STATES.FIRST_INNINGS) {
      if (match.nextBatterSlot) {
        selectBatters(match, match.battingPlayer, { batterId: "p4" });
      }
      if (!match.bowlerId) selectBowler(match, match.bowlingPlayer, "p8");
    }
  }
  assert.equal(match.target, 13);
  assert.equal(match.matchState, MATCH_STATES.SECOND_INNINGS);
  assert.equal(match.firstInnings.overs, "2.0");
  assert.deepEqual(match.firstInnings.scorecard.total, {
    score: 12,
    wickets: 0,
    overs: "2.0",
  });
  match.nextBallAt = null;
  selectCurrentPlayers(match);

  submitNumber(match, "u2", 6);
  submitNumber(match, "u1", 1);
  match.nextBallAt = null;
  submitNumber(match, "u2", 6);
  submitNumber(match, "u1", 1);
  match.nextBallAt = null;
  submitNumber(match, "u2", 1);
  submitNumber(match, "u1", 2);

  assert.equal(match.matchState, MATCH_STATES.COMPLETED);
  assert.equal(match.winner, "u2");
  assert.equal(match.winMargin, "10 wickets");
  assert.equal(match.secondInnings.score, 13);
  assert.deepEqual(match.secondInnings.scorecard.total, {
    score: 13,
    wickets: 0,
    overs: "0.3",
  });
});
