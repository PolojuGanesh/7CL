import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import {
  createDoubleRoundRobinSchedule,
  refreshFixtures,
} from "../src/utils/matchSchedule.js";

function makeParticipants(count) {
  return Array.from({ length: count }, (_, index) => ({
    userId: new mongoose.Types.ObjectId(),
    teamName: `Team ${index + 1}`,
  }));
}

test("double round-robin gives each team two home-and-away fixtures against every opponent", () => {
  const participants = makeParticipants(4);
  const fixtures = createDoubleRoundRobinSchedule(participants);
  const expectedMatches = participants.length * (participants.length - 1);

  assert.equal(fixtures.length, expectedMatches);
  assert.deepEqual(
    fixtures.map((fixture) => fixture.matchNumber),
    Array.from({ length: expectedMatches }, (_, index) => index + 1),
  );
  for (const team of participants) {
    for (const opponent of participants) {
      if (team.userId.equals(opponent.userId)) continue;
      const pairFixtures = fixtures.filter(
        (fixture) =>
          (fixture.homeTeamId.equals(team.userId) &&
            fixture.awayTeamId.equals(opponent.userId)) ||
          (fixture.homeTeamId.equals(opponent.userId) &&
            fixture.awayTeamId.equals(team.userId)),
      );
      assert.equal(pairFixtures.length, 2);
      assert.equal(
        pairFixtures.filter((fixture) => fixture.homeTeamId.equals(team.userId))
          .length,
        1,
      );
    }
  }

  const rounds = new Map();
  for (const fixture of fixtures) {
    const teams = rounds.get(fixture.round) ?? new Set();
    assert.equal(teams.has(fixture.homeTeamId.toString()), false);
    assert.equal(teams.has(fixture.awayTeamId.toString()), false);
    teams.add(fixture.homeTeamId.toString());
    teams.add(fixture.awayTeamId.toString());
    rounds.set(fixture.round, teams);
  }
  assert.equal(rounds.size, participants.length - 1 + participants.length - 1);
});

test("every supported league size schedules both legs of every matchup with unique match numbers", () => {
  for (let teamCount = 2; teamCount <= 10; teamCount += 1) {
    const participants = makeParticipants(teamCount);
    const fixtures = createDoubleRoundRobinSchedule(participants);
    assert.equal(fixtures.length, teamCount * (teamCount - 1));
    assert.equal(
      new Set(fixtures.map((fixture) => fixture.matchNumber)).size,
      fixtures.length,
    );

    for (const team of participants) {
      for (const opponent of participants) {
        if (team.userId.equals(opponent.userId)) continue;
        const meetings = fixtures.filter(
          (fixture) =>
            (fixture.homeTeamId.equals(team.userId) &&
              fixture.awayTeamId.equals(opponent.userId)) ||
            (fixture.homeTeamId.equals(opponent.userId) &&
              fixture.awayTeamId.equals(team.userId)),
        );
        assert.equal(
          meetings.length,
          2,
          `team ${team.teamName} vs ${opponent.teamName}`,
        );
        assert.equal(
          meetings.filter((fixture) => fixture.homeTeamId.equals(team.userId))
            .length,
          1,
          `${team.teamName} should host ${opponent.teamName} once`,
        );
      }
    }
  }
});

test("double round-robin schedules with an odd number of teams include byes without fixtures", () => {
  const participants = makeParticipants(3);
  const fixtures = createDoubleRoundRobinSchedule(participants);

  assert.equal(fixtures.length, 3 * 2);
  assert.equal(new Set(fixtures.map((fixture) => fixture.round)).size, 6);
});

test("no fixtures are created when fewer than two teams participate", () => {
  assert.deepEqual(createDoubleRoundRobinSchedule(makeParticipants(1)), []);
});

test("rescheduling every fixture clears prior match state and resets every status", () => {
  const scheduled = {
    _id: "old-scheduled-id",
    round: 2,
    matchNumber: 3,
    homeTeamId: "home",
    homeTeamName: "Home",
    awayTeamId: "away",
    awayTeamName: "Away",
    status: "scheduled",
    game: { score: 99 },
    result: { winnerId: "home" },
  };
  const live = {
    _id: "live-id",
    round: 1,
    matchNumber: 1,
    homeTeamId: "home",
    homeTeamName: "Home",
    awayTeamId: "away",
    awayTeamName: "Away",
    status: "playing",
    game: { score: 12 },
  };
  const completed = {
    _id: "completed-id",
    round: 1,
    matchNumber: 2,
    homeTeamId: "away",
    homeTeamName: "Away",
    awayTeamId: "home",
    awayTeamName: "Home",
    status: "completed",
    result: { winnerId: "away" },
  };

  const originalFixtures = [scheduled, live, completed];
  const refreshed = refreshFixtures(originalFixtures);

  assert.equal(refreshed.length, originalFixtures.length);
  for (const [index, fixture] of refreshed.entries()) {
    assert.equal(fixture._id, undefined);
    assert.equal(fixture.status, "scheduled");
    assert.equal(fixture.game, undefined);
    assert.equal(fixture.result, undefined);
    assert.equal(fixture.round, originalFixtures[index].round);
    assert.equal(fixture.matchNumber, index + 1);
    assert.equal(fixture.homeTeamId, originalFixtures[index].homeTeamId);
    assert.equal(fixture.awayTeamId, originalFixtures[index].awayTeamId);
  }
});
