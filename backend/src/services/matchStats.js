export function applyCompletedMatchStats(participants, game) {
  const innings = game.inningsHistory ?? [];
  return participants.map((participant) => {
    const participantId = String(participant.userId);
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

    return {
      ...participant,
      matchStats: {
        ...matchStats,
        matchesPlayed,
        wins,
        losses,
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
