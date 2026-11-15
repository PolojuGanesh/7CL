export function createDoubleRoundRobinSchedule(participants) {
  if (participants.length < 2) return [];

  const rotation = [...participants];
  if (rotation.length % 2 === 1) rotation.push(null);

  const roundsPerHalf = rotation.length - 1;
  const fixturesPerRound = rotation.length / 2;
  const firstHalf = [];

  for (let round = 0; round < roundsPerHalf; round += 1) {
    for (let match = 0; match < fixturesPerRound; match += 1) {
      const first = rotation[match];
      const second = rotation[rotation.length - 1 - match];
      if (!first || !second) continue;

      const home = round % 2 === 0 ? first : second;
      const away = round % 2 === 0 ? second : first;
      firstHalf.push({
        round: round + 1,
        matchNumber: firstHalf.length + 1,
        homeTeamId: home.userId,
        homeTeamName: home.teamName,
        awayTeamId: away.userId,
        awayTeamName: away.teamName,
        status: "scheduled",
      });
    }

    rotation.splice(1, 0, rotation.pop());
  }

  const secondHalf = firstHalf.map((fixture, index) => ({
    ...fixture,
    round: fixture.round + roundsPerHalf,
    matchNumber: firstHalf.length + index + 1,
    homeTeamId: fixture.awayTeamId,
    homeTeamName: fixture.awayTeamName,
    awayTeamId: fixture.homeTeamId,
    awayTeamName: fixture.homeTeamName,
  }));

  return [...firstHalf, ...secondHalf];
}

export function refreshFixtures(matches) {
  return matches.map((match, index) => ({
    round: match.round,
    matchNumber: index + 1,
    oversPerInnings: match.oversPerInnings ?? 2,
    homeTeamId: match.homeTeamId,
    homeTeamName: match.homeTeamName,
    awayTeamId: match.awayTeamId,
    awayTeamName: match.awayTeamName,
    status: "scheduled",
  }));
}
