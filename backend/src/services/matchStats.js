function getNetRunRateChange(game, won) {
  if (game.superOverNumber > 0 || !game.firstInnings || !game.secondInnings)
    return 0;

  let margin;
  if (game.winType === "CHASE_SUCCESS") {
    const ballsRemaining =
      game.oversPerInnings * 6 - game.secondInnings.legalBalls;
    margin = Math.max(0, ballsRemaining) * 0.05;
  } else if (game.winType === "RUNS_MARGIN") {
    margin =
      Math.abs(game.firstInnings.score - game.secondInnings.score) * 0.05;
  } else {
    return 0;
  }

  return won ? margin : -margin;
}

export function resetParticipantMatchStats(participants) {
  return participants.map((participant) => ({
    ...participant,
    points: 0,
    matchStats: {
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
    },
  }));
}

export function applyCompletedMatchStats(participants, game) {
  const innings = game.inningsHistory ?? [];
  return participants.map((participant) => {
    const participantId = String(participant.userId);
    if (
      participantId !== String(game.winner) &&
      participantId !== String(game.loser)
    ) {
      return participant;
    }

    const battingInnings = innings.filter(
      (entry) => String(entry.battingPlayer) === participantId,
    );
    const bowlingInnings = innings.filter(
      (entry) => String(entry.bowlingPlayer) === participantId,
    );
    const playerBalls = (game.ballHistory ?? []).filter((ball) =>
      battingInnings.some(
        (entry) =>
          entry.superOverNumber === ball.superOverNumber &&
          entry.inningsNumber === ball.inningsNumber,
      ),
    );
    const matchStats = participant.matchStats ?? {};
    const matchesPlayed = (matchStats.matchesPlayed ?? 0) + 1;
    const won = String(game.winner) === participantId;
    const wins = (matchStats.wins ?? 0) + (won ? 1 : 0);
    const losses = (matchStats.losses ?? 0) + (won ? 0 : 1);
    const netRunRate =
      (matchStats.netRunRate ?? 0) + getNetRunRateChange(game, won);

    return {
      ...participant,
      points: (participant.points ?? 0) + (won ? 2 : 0),
      matchStats: {
        ...matchStats,
        matchesPlayed,
        wins,
        losses,
        netRunRate: Math.round(netRunRate * 100) / 100,
        totalRuns:
          (matchStats.totalRuns ?? 0) +
          battingInnings.reduce((sum, item) => sum + item.score, 0),
        totalWickets:
          (matchStats.totalWickets ?? 0) +
          bowlingInnings.reduce((sum, item) => sum + item.wickets, 0),
        fours:
          (matchStats.fours ?? 0) +
          playerBalls.filter((ball) => ball.runs === 4).length,
        fives:
          (matchStats.fives ?? 0) +
          playerBalls.filter((ball) => ball.runs === 5).length,
        sixes:
          (matchStats.sixes ?? 0) +
          playerBalls.filter((ball) => ball.runs === 6).length,
        highestScore: Math.max(
          matchStats.highestScore ?? 0,
          ...battingInnings.map((item) => item.score),
        ),
        rating: Math.max(0, (matchStats.rating ?? 0) + (won ? 25 : -15)),
        winPercentage: Math.round((wins / matchesPlayed) * 100),
      },
    };
  });
}

export function createMatchResult(match, game) {
  return {
    winnerId: game.winner,
    winnerName:
      String(game.winner) === String(match.homeTeamId)
        ? match.homeTeamName
        : match.awayTeamName,
    winType: game.winType,
    winMargin: game.winMargin,
    firstInnings: game.firstInnings,
    secondInnings: game.secondInnings,
    superOverNumber: game.superOverNumber,
  };
}
