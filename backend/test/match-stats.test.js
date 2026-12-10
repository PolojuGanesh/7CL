import assert from "node:assert/strict";
import test from "node:test";

import {
  applyCompletedMatchStats,
  resetParticipantMatchStats,
} from "../src/services/matchStats.js";

function makeParticipants() {
  return [
    { userId: "team-a", points: 0, matchStats: {} },
    { userId: "team-b", points: 0, matchStats: {} },
    { userId: "team-c", points: 0, matchStats: {} },
  ];
}

test("rescheduling resets every participant's league points and match stats", () => {
  const participants = [
    {
      userId: "team-a",
      teamName: "Team A",
      points: 8,
      matchStats: {
        matchesPlayed: 4,
        wins: 3,
        losses: 1,
        netRunRate: 1.25,
        totalRuns: 200,
        totalWickets: 12,
        fours: 20,
        fives: 2,
        sixes: 10,
        highestScore: 80,
        rating: 60,
        winPercentage: 75,
      },
    },
  ];

  const reset = resetParticipantMatchStats(participants);

  assert.equal(reset[0].points, 0);
  assert.deepEqual(reset[0].matchStats, {
    matchesPlayed: 0,
    wins: 0,
    losses: 0,
    netRunRate: 0,
    totalRuns: 0,
    totalWickets: 0,
    fours: 0,
    fives: 0,
    sixes: 0,
    highestScore: 0,
    rating: 0,
    winPercentage: 0,
  });
  assert.equal(reset[0].teamName, "Team A");
  assert.equal(participants[0].points, 8);
});

test("a successful chase awards 2 points and NRR from balls remaining", () => {
  const participants = applyCompletedMatchStats(makeParticipants(), {
    winner: "team-b",
    loser: "team-a",
    winType: "CHASE_SUCCESS",
    oversPerInnings: 5,
    firstInnings: { battingPlayer: "team-a", score: 80 },
    secondInnings: {
      battingPlayer: "team-b",
      bowlingPlayer: "team-a",
      score: 81,
      legalBalls: 24,
    },
    inningsHistory: [],
    ballHistory: [],
  });

  assert.equal(participants[0].points, 0);
  assert.equal(participants[0].matchStats.netRunRate, -0.3);
  assert.equal(participants[0].matchStats.losses, 1);
  assert.equal(participants[1].points, 2);
  assert.equal(participants[1].matchStats.netRunRate, 0.3);
  assert.equal(participants[1].matchStats.wins, 1);
  assert.equal(participants[2].points, 0);
  assert.deepEqual(participants[2].matchStats, {});
});

test("a run-margin win adds or subtracts 0.05 NRR per run", () => {
  const participants = applyCompletedMatchStats(makeParticipants(), {
    winner: "team-a",
    loser: "team-b",
    winType: "RUNS_MARGIN",
    firstInnings: {
      battingPlayer: "team-a",
      bowlingPlayer: "team-b",
      score: 80,
    },
    secondInnings: {
      battingPlayer: "team-b",
      bowlingPlayer: "team-a",
      score: 70,
    },
    inningsHistory: [],
    ballHistory: [],
  });

  assert.equal(participants[0].points, 2);
  assert.equal(participants[0].matchStats.netRunRate, 0.5);
  assert.equal(participants[1].points, 0);
  assert.equal(participants[1].matchStats.netRunRate, -0.5);
});

test("super-over results award points without changing regulation NRR", () => {
  const participants = applyCompletedMatchStats(makeParticipants(), {
    winner: "team-a",
    loser: "team-b",
    winType: "CHASE_SUCCESS",
    superOverNumber: 1,
    oversPerInnings: 5,
    firstInnings: { battingPlayer: "team-a", score: 80 },
    secondInnings: { battingPlayer: "team-b", score: 80, legalBalls: 30 },
    inningsHistory: [],
    ballHistory: [],
  });

  assert.equal(participants[0].points, 2);
  assert.equal(participants[0].matchStats.netRunRate, 0);
  assert.equal(participants[1].matchStats.netRunRate, 0);
});
