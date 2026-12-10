import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../../api.js";
import { useAuth } from "../../contexts/useAuth.js";
import { useRoom } from "../../contexts/useRoom.js";
import Icon from "../Icon.jsx";
import RoomLayout from "./RoomLayout.jsx";
import { isSpeechSupported, speak, stopSpeech } from "./speech.js";

const matchId = new URLSearchParams(window.location.search).get("matchId");

function playerRole(player) {
  return player.role?.replaceAll("_", " ") ?? "PLAYER";
}

function getBallAnnouncement(ball) {
  if (ball.wicket) return "WICKET";

  switch (ball.runs) {
    case 0:
      return "DOT BALL";
    case 1:
      return "SINGLE";
    case 2:
      return "DOUBLE";
    case 3:
      return "TRIPLE";
    case 4:
      return "FOUR";
    case 5:
      return "FIVE";
    case 6:
      return "SIX";
    default:
      return `${ball.runs} RUNS`;
  }
}

function ScorecardPanel({ innings, teamName }) {
  const { scorecard } = innings;
  if (!scorecard) return null;

  return (
    <section className="room-panel match-scorecard-panel">
      <div className="room-panel-heading">
        <div>
          <span className="auction-overline">
            {innings.superOverNumber
              ? `SUPER OVER ${innings.superOverNumber}`
              : `INNINGS ${innings.inningsNumber}`}{" "}
            SCORECARD
          </span>
          <small>
            {teamName} · {scorecard.total.score}/{scorecard.total.wickets} (
            {scorecard.total.overs} overs)
          </small>
        </div>
      </div>
      <div className="match-scorecard-section">
        <h3>Batting</h3>
        <div className="match-scorecard-table-wrap">
          <table className="match-scorecard-table">
            <thead>
              <tr>
                <th>Batter</th>
                <th>Dismissal</th>
                <th>R</th>
                <th>B</th>
                <th>4s</th>
                <th>6s</th>
                <th>SR</th>
              </tr>
            </thead>
            <tbody>
              {scorecard.batters.map((batter) => (
                <tr key={batter.playerId}>
                  <th scope="row">{batter.name}</th>
                  <td>
                    {batter.status === "DNB"
                      ? "Did not bat"
                      : batter.dismissal || batter.status}
                  </td>
                  <td>{batter.runs}</td>
                  <td>{batter.balls}</td>
                  <td>{batter.fours}</td>
                  <td>{batter.sixes}</td>
                  <td>
                    {batter.balls
                      ? ((batter.runs / batter.balls) * 100).toFixed(1)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="match-scorecard-section">
        <h3>Bowling</h3>
        <div className="match-scorecard-table-wrap">
          <table className="match-scorecard-table">
            <thead>
              <tr>
                <th>Bowler</th>
                <th>O</th>
                <th>R</th>
                <th>W</th>
                <th>Econ</th>
              </tr>
            </thead>
            <tbody>
              {scorecard.bowlers
                .filter((bowler) => bowler.legalBalls > 0)
                .map((bowler) => (
                  <tr key={bowler.playerId}>
                    <th scope="row">{bowler.name}</th>
                    <td>{bowler.overs}</td>
                    <td>{bowler.runsConceded}</td>
                    <td>{bowler.wickets}</td>
                    <td>{bowler.economy.toFixed(2)}</td>
                  </tr>
                ))}
              {scorecard.bowlers.every((bowler) => bowler.legalBalls === 0) && (
                <tr>
                  <td colSpan="5">No overs bowled yet</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {scorecard.overs.length > 0 && (
        <div className="match-scorecard-section">
          <h3>Over-by-over</h3>
          <div className="match-over-score-list">
            {scorecard.overs.map((over) => (
              <article
                className={`match-over-score${over.complete ? " is-complete" : ""}`}
                key={over.over}
              >
                <strong>
                  Over {over.over}
                  {over.complete ? "" : " · IN PROGRESS"}
                </strong>
                <span>
                  +{over.runs} runs, {over.wickets}{" "}
                  {over.wickets === 1 ? "wicket" : "wickets"}
                </span>
                <small>
                  {over.score}/{over.wicketsTotal} · {over.bowlerName}
                </small>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function MatchGamePage() {
  const { activeRoom } = useRoom();
  const { user } = useAuth();
  const [match, setMatch] = useState(null);
  const [game, setGame] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [batterChoices, setBatterChoices] = useState({});
  const [bowlerChoice, setBowlerChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [clockNow, setClockNow] = useState(null);
  const speechSupported = isSpeechSupported();
  const [speechEnabled, setSpeechEnabled] = useState(speechSupported);
  const speechHistoryInitialized = useRef(false);
  const announcedBallIds = useRef(new Set());
  const announcedWinner = useRef(false);
  const roomId = activeRoom?._id;

  useEffect(() => {
    if (!roomId || !matchId) return undefined;
    let active = true;
    const loadMatch = () => {
      apiRequest(
        `/rooms/${encodeURIComponent(roomId)}/matches/${encodeURIComponent(matchId)}`,
      )
        .then((response) => {
          if (!active) return;
          setMatch(response.match);
          setGame(response.game);
          setError("");
        })
        .catch((requestError) => {
          if (active)
            setError(requestError.message ?? "Could not load this match.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    loadMatch();
    const interval = window.setInterval(loadMatch, 1500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [roomId]);

  useEffect(() => {
    const ballHistory = game?.ballHistory;
    if (!Array.isArray(ballHistory)) return;

    if (!speechHistoryInitialized.current) {
      for (const ball of ballHistory) {
        announcedBallIds.current.add(ball.ballId);
      }
      speechHistoryInitialized.current = true;
      return;
    }

    for (const ball of ballHistory) {
      if (announcedBallIds.current.has(ball.ballId)) continue;
      announcedBallIds.current.add(ball.ballId);
      if (!speechEnabled || !speechSupported) continue;

      speak(getBallAnnouncement(ball), { repetitions: 3, rate: 1.15 });
      if (ball.ball === 6) {
        const wicketLabel = ball.wicketsAfterBall === 1 ? "wicket" : "wickets";
        speak(
          `Over ${ball.over}, ${ball.scoreAfterBall} runs for ${ball.wicketsAfterBall} ${wicketLabel}`,
        );
      }
    }
  }, [game?.ballHistory, speechEnabled, speechSupported]);

  useEffect(() => {
    if (
      announcedWinner.current ||
      game?.matchState !== "COMPLETED" ||
      !game.winner ||
      !game.winMargin ||
      !match
    ) {
      return;
    }

    const winnerName =
      game.winner === match.homeTeamId
        ? match.homeTeamName
        : game.winner === match.awayTeamId
          ? match.awayTeamName
          : null;
    if (!winnerName) return;

    announcedWinner.current = true;
    if (speechEnabled && speechSupported) {
      speak(`${winnerName} won by ${game.winMargin}`);
    }
  }, [
    game?.matchState,
    game?.winner,
    game?.winMargin,
    match,
    speechEnabled,
    speechSupported,
  ]);

  useEffect(
    () => () => {
      stopSpeech();
    },
    [],
  );

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, []);

  function toggleSpeech() {
    if (speechEnabled && speechSupported) stopSpeech();
    setSpeechEnabled((enabled) => !enabled);
  }

  const ownId = user?._id;
  const opponentId =
    match?.homeTeamId === ownId ? match?.awayTeamId : match?.homeTeamId;
  const isBatting = game?.battingPlayer === ownId;
  const isBowling = game?.bowlingPlayer === ownId;
  const myTeamName =
    match?.homeTeamId === ownId ? match.homeTeamName : match?.awayTeamName;
  const opponentName =
    match?.homeTeamId === ownId ? match.awayTeamName : match?.homeTeamName;
  const ownSquad = game?.ownSquad ?? [];
  const selectedPlayers = ownSquad.filter((player) =>
    selectedIds.includes(player.playerId),
  );
  const currentTime = clockNow ?? 0;
  const nextBallAt = game?.nextBallAt ? Date.parse(game.nextBallAt) : null;
  const nextBallPaused = Boolean(
    nextBallAt && (clockNow === null || nextBallAt > currentTime),
  );
  const nextBallSeconds = nextBallAt
    ? clockNow === null
      ? 3
      : Math.max(0, Math.ceil((nextBallAt - currentTime) / 1000))
    : 0;
  const secondsLeft = game?.ballDeadlineAt
    ? clockNow === null
      ? 15
      : Math.max(
          0,
          Math.ceil((Date.parse(game.ballDeadlineAt) - currentTime) / 1000),
        )
    : 0;
  const resultAgeMs = game?.lastBallResult
    ? clockNow === null
      ? 0
      : currentTime - Date.parse(game.lastBallResult.timestamp)
    : Number.POSITIVE_INFINITY;
  const showBallResult =
    Boolean(game?.lastBallResult) &&
    (nextBallPaused || (resultAgeMs >= 0 && resultAgeMs < 3000));

  async function performAction(action, extra = {}) {
    if (!activeRoom?._id || !matchId || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await apiRequest(
        `/rooms/${encodeURIComponent(activeRoom._id)}/matches/${encodeURIComponent(matchId)}/actions`,
        { method: "POST", body: { action, ...extra } },
      );
      setMatch((current) =>
        current ? { ...current, ...response.match } : response.match,
      );
      setGame(response.game);
      setBatterChoices({});
      setBowlerChoice("");
      setError("");
    } catch (requestError) {
      setNotice(requestError.message ?? "Could not submit your match action.");
    } finally {
      setBusy(false);
    }
  }

  function togglePlayer(playerId) {
    if (game?.ownXIConfirmed) return;
    setSelectedIds((current) =>
      current.includes(playerId)
        ? current.filter((id) => id !== playerId)
        : current.length < 11
          ? [...current, playerId]
          : current,
    );
  }

  if (loading) {
    return (
      <RoomLayout activePath="/matches" breadcrumb="Live match">
        <p className="empty-state">Loading match…</p>
      </RoomLayout>
    );
  }

  if (error && !game) {
    return (
      <RoomLayout activePath="/matches" breadcrumb="Live match">
        <div className="room-page-content">
          <p className="empty-state" role="alert">
            {error}
          </p>
          <button
            className="button button-gold"
            type="button"
            onClick={() => window.location.reload()}
          >
            Retry
          </button>
        </div>
      </RoomLayout>
    );
  }

  if (!game || !match) {
    return (
      <RoomLayout activePath="/matches" breadcrumb="Live match">
        <p className="empty-state">Match is unavailable.</p>
      </RoomLayout>
    );
  }

  const isReady = game.readyPlayers?.includes(ownId);
  const isTossWinner = game.tossWinner === ownId;
  const isCompleted = game.matchState === "COMPLETED";
  const roleLabel = isBatting ? "BATTING" : isBowling ? "BOWLING" : "";
  const battingXI = game.battingXI ?? [];
  const bowlingXI = game.bowlingXI ?? [];
  const findPlayerName = (players, playerId) =>
    players.find((player) => player.playerId === playerId)?.name ??
    "Select player";
  const needsOpeners = game.nextBatterSlot === "openers";
  const canSubmitBall =
    !nextBallPaused &&
    Boolean(
      game.ballDeadlineAt &&
      game.strikerId &&
      game.nonStrikerId &&
      game.bowlerId,
    ) &&
    !game.nextBatterSlot;
  const firstInCurrentFormat =
    game.superOverNumber > 0
      ? game.inningsHistory?.find(
          (innings) =>
            innings.superOverNumber === game.superOverNumber &&
            innings.inningsNumber === 1,
        )
      : game.firstInnings;
  const scoreFor = (teamId) => {
    if (game.battingPlayer === teamId) return `${game.score}/${game.wickets}`;
    return firstInCurrentFormat?.battingPlayer === teamId
      ? `${firstInCurrentFormat.score}/${firstInCurrentFormat.wickets}`
      : "—";
  };
  const scorecardInnings = [
    ...(game.inningsHistory ?? []),
    ...(!isCompleted && game.currentInnings > 0
      ? [
          {
            inningsNumber: game.currentInnings,
            superOverNumber: game.superOverNumber,
            battingPlayer: game.battingPlayer,
            scorecard: game.scorecard,
          },
        ]
      : []),
  ];

  return (
    <RoomLayout activePath="/matches" breadcrumb="Live match">
      <div className="room-page-content live-match-page">
        <div className="room-page-heading">
          <div>
            <p className="auction-overline">MATCH {match.matchNumber}</p>
            <h1>
              {match.homeTeamName} <span>vs</span> {match.awayTeamName}
            </h1>
            <p className="room-page-description">
              {game.superOverNumber > 0
                ? `SUPER OVER ${game.superOverNumber}`
                : `HAND CRICKET · ${game.oversPerInnings}-OVER INNINGS`}
            </p>
          </div>
          <div className="match-schedule-actions">
            <button
              className="button button-quiet"
              type="button"
              aria-pressed={speechSupported && speechEnabled}
              disabled={!speechSupported}
              onClick={toggleSpeech}
            >
              {speechSupported
                ? `Commentary ${speechEnabled ? "on" : "off"}`
                : "Voice unavailable"}
            </button>
            <a
              className="button button-quiet"
              href={`/matches?roomId=${encodeURIComponent(activeRoom?._id ?? "")}`}
            >
              <Icon name="calendar" size={15} /> Schedule
            </a>
          </div>
        </div>

        {notice && (
          <p className="match-notice" role="alert">
            {notice}
          </p>
        )}
        {error && (
          <p className="match-notice" role="alert">
            {error}
          </p>
        )}

        <section className="room-panel live-score-panel" aria-live="polite">
          <div
            className={`live-score-team ${game.battingPlayer === match.homeTeamId ? "is-batting" : ""}`}
          >
            <small>
              {match.homeTeamName}
              {game.battingPlayer === match.homeTeamId ? " · BAT" : ""}
            </small>
            <strong>{scoreFor(match.homeTeamId)}</strong>
          </div>
          <div className="live-score-center">
            <span>
              {isCompleted
                ? "FINAL RESULT"
                : game.target
                  ? `TARGET ${game.target}`
                  : `INNINGS ${game.currentInnings || "—"}`}
            </span>
            <b>
              {game.battingPlayer
                ? `${game.currentOver}.${game.currentBall} OVERS`
                : "MATCH CENTRE"}
            </b>
            {(game.ballDeadlineAt || game.nextBallAt) && (
              <small>
                {nextBallSeconds > 0
                  ? `Next ball in ${nextBallSeconds}s`
                  : `${secondsLeft}s left to choose`}
              </small>
            )}
          </div>
          <div
            className={`live-score-team ${game.battingPlayer === match.awayTeamId ? "is-batting" : ""}`}
          >
            <small>
              {match.awayTeamName}
              {game.battingPlayer === match.awayTeamId ? " · BAT" : ""}
            </small>
            <strong>{scoreFor(match.awayTeamId)}</strong>
          </div>
          {game.lastBallResult && (
            <div className="live-last-ball">
              <span>LAST BALL</span>
              <strong>{game.lastBallResult.result}</strong>
              <small>
                {game.lastBallResult.scoreAfterBall}/
                {game.lastBallResult.wicketsAfterBall} ·{" "}
                {game.lastBallResult.over}.{game.lastBallResult.ball}
              </small>
              <span className="live-revealed-numbers">
                BAT {game.lastBallResult.batterNumber} · BOWL{" "}
                {game.lastBallResult.bowlerNumber}
              </span>
            </div>
          )}
        </section>

        {showBallResult && (
          <section
            key={game.lastBallResult.ballId}
            className={`ball-result-card${game.lastBallResult.wicket ? " is-wicket" : game.lastBallResult.runs >= 4 ? " is-boundary" : ""}`}
            aria-live="assertive"
          >
            <span>
              {game.lastBallResult.inningsNumber}
              {game.lastBallResult.superOverNumber
                ? ` · SUPER OVER ${game.lastBallResult.superOverNumber}`
                : ""}{" "}
              · {game.lastBallResult.over}.{game.lastBallResult.ball} BALL
            </span>
            <strong>
              {game.lastBallResult.wicket
                ? "WICKET!"
                : `${game.lastBallResult.runs} ${game.lastBallResult.runs === 1 ? "RUN" : "RUNS"}!`}
            </strong>
            <p>
              {game.lastBallResult.strikerName} vs{" "}
              {game.lastBallResult.bowlerName}
            </p>
            <small>
              BAT {game.lastBallResult.batterNumber} · BOWL{" "}
              {game.lastBallResult.bowlerNumber}
            </small>
            <small>
              SCORE {game.lastBallResult.scoreAfterBall}/
              {game.lastBallResult.wicketsAfterBall}
            </small>
          </section>
        )}

        {!isCompleted && game.matchState === "WAITING_FOR_PLAYERS" && (
          <section className="room-panel match-stage-panel">
            <p className="auction-overline">MATCH READY</p>
            <h2>Both teams need to check in</h2>
            <p>Confirm you are here before selecting your Playing XI.</p>
            <div className="match-ready-row">
              <span>
                {myTeamName}: {isReady ? "Ready" : "Not ready"}
              </span>
              <span>
                {opponentName}:{" "}
                {game.readyPlayers?.includes(opponentId)
                  ? "Ready"
                  : "Not ready"}
              </span>
            </div>
            {!isReady && (
              <button
                className="button button-gold"
                type="button"
                disabled={busy}
                onClick={() => performAction("READY")}
              >
                I’m ready
              </button>
            )}
          </section>
        )}

        {!isCompleted && game.matchState === "PLAYERS_READY" && (
          <section className="room-panel match-stage-panel">
            <p className="auction-overline">
              {isReady ? "WAITING FOR OPPONENT" : "MATCH READY"}
            </p>
            <h2>{isReady ? "You’re checked in" : "Your opponent is ready"}</h2>
            <p>
              {isReady
                ? `The Playing XI selection opens as soon as ${opponentName} is ready.`
                : "Check in to unlock Playing XI selection for both teams."}
            </p>
            <div className="match-ready-row">
              <span>
                {myTeamName}: {isReady ? "Ready" : "Not ready"}
              </span>
              <span>
                {opponentName}:{" "}
                {game.readyPlayers?.includes(opponentId)
                  ? "Ready"
                  : "Not ready"}
              </span>
            </div>
            {isReady ? (
              <span className="match-pulse">Waiting for the other team…</span>
            ) : (
              <button
                className="button button-gold"
                type="button"
                disabled={busy}
                onClick={() => performAction("READY")}
              >
                I’m ready
              </button>
            )}
          </section>
        )}

        {["PLAYING_XI_SELECTION", "PLAYING_XI_CONFIRMED"].includes(
          game.matchState,
        ) && (
          <section className="room-panel match-stage-panel">
            <p className="auction-overline">
              PLAYING XI · {selectedIds.length}/11 SELECTED
            </p>
            <h2>
              {game.ownXIConfirmed
                ? "Your XI is locked"
                : "Choose your 11 players"}
            </h2>
            {game.ownXIConfirmed ? (
              <p>
                Waiting for {opponentName} to confirm their Playing XI. Both
                lineups lock for the entire match.
              </p>
            ) : (
              <>
                <p>
                  Select 11 players from your auction squad. The role
                  composition will be validated when you confirm.
                  <br />
                  <b className="text-[#e3b951]">
                    WK · 1-3 | BAT · 2-5 | ALL · 2-5 | BOW · 3-5
                  </b>
                </p>
                <div className="xi-picker-grid">
                  {ownSquad.map((player) => (
                    <button
                      className={`xi-picker-player ${selectedIds.includes(player.playerId) ? "is-selected" : ""}`}
                      type="button"
                      key={player.playerId}
                      onClick={() => togglePlayer(player.playerId)}
                    >
                      <span>
                        {selectedIds.includes(player.playerId) ? "✓" : "+"}
                      </span>
                      <strong>{player.name}</strong>
                      <small>{playerRole(player)}</small>
                    </button>
                  ))}
                </div>
                <button
                  className="button button-gold"
                  type="button"
                  disabled={busy || selectedIds.length !== 11}
                  onClick={() =>
                    performAction("CONFIRM_PLAYING_XI", {
                      playerIds: selectedPlayers.map(
                        (player) => player.playerId,
                      ),
                    })
                  }
                >
                  Confirm Playing XI
                </button>
              </>
            )}
          </section>
        )}

        {["TOSS_COMPLETED", "SUPER_OVER_TOSS"].includes(game.matchState) && (
          <section className="room-panel match-stage-panel toss-panel">
            <span className="toss-coin">7CL</span>
            <p className="auction-overline">
              {game.matchState === "SUPER_OVER_TOSS"
                ? `SUPER OVER ${game.superOverNumber} TOSS`
                : "THE TOSS"}
            </p>
            <h2>
              {game.tossWinner === ownId
                ? "You won the toss!"
                : `${opponentName} won the toss`}
            </h2>
            {isTossWinner ? (
              <>
                <p>Choose whether your team bats or bowls first.</p>
                <div className="match-toss-actions">
                  <button
                    className="button button-gold"
                    disabled={busy}
                    onClick={() =>
                      performAction("BAT_OR_BOWL", { decision: "BAT" })
                    }
                  >
                    Bat first
                  </button>
                  <button
                    className="button button-quiet"
                    disabled={busy}
                    onClick={() =>
                      performAction("BAT_OR_BOWL", { decision: "BOWL" })
                    }
                  >
                    Bowl first
                  </button>
                </div>
              </>
            ) : (
              <p>
                Waiting for {opponentName} to choose whether to bat or bowl.
              </p>
            )}
          </section>
        )}

        {[
          "FIRST_INNINGS",
          "SECOND_INNINGS",
          "SUPER_OVER_FIRST_INNINGS",
          "SUPER_OVER_SECOND_INNINGS",
        ].includes(game.matchState) && (
          <section className="room-panel match-stage-panel number-panel">
            <p className="auction-overline">
              {roleLabel} · {isBatting ? myTeamName : opponentName}{" "}
              {isBatting ? "batting" : "batting"}
            </p>
            <h2>
              {isBatting ? "Pick your runs" : "Choose the batter’s number"}
            </h2>
            <p>
              Choose a number from 1 to 6. Your choice stays secret until your
              opponent locks theirs.
            </p>
            <div className="match-lineup-strip" aria-live="polite">
              <div>
                <small>STRIKER</small>
                <strong>{findPlayerName(battingXI, game.strikerId)}</strong>
              </div>
              <div>
                <small>NON-STRIKER</small>
                <strong>{findPlayerName(battingXI, game.nonStrikerId)}</strong>
              </div>
              <div>
                <small>BOWLER</small>
                <strong>{findPlayerName(bowlingXI, game.bowlerId)}</strong>
              </div>
            </div>
            {isBatting && game.nextBatterSlot && !nextBallPaused && (
              <div className="match-player-selection">
                <strong>
                  {needsOpeners
                    ? "Choose your opening batters"
                    : `Choose the next ${game.nextBatterSlot === "striker" ? "striker" : "non-striker"}`}
                </strong>
                {needsOpeners ? (
                  <div className="match-player-select-row">
                    <label>
                      Striker
                      <select
                        value={batterChoices.strikerId ?? ""}
                        onChange={(event) =>
                          setBatterChoices((current) => ({
                            ...current,
                            strikerId: event.target.value,
                          }))
                        }
                      >
                        <option value="">Select striker</option>
                        {battingXI.map((player) => (
                          <option key={player.playerId} value={player.playerId}>
                            {player.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Non-striker
                      <select
                        value={batterChoices.nonStrikerId ?? ""}
                        onChange={(event) =>
                          setBatterChoices((current) => ({
                            ...current,
                            nonStrikerId: event.target.value,
                          }))
                        }
                      >
                        <option value="">Select non-striker</option>
                        {battingXI
                          .filter(
                            (player) =>
                              player.playerId !== batterChoices.strikerId,
                          )
                          .map((player) => (
                            <option
                              key={player.playerId}
                              value={player.playerId}
                            >
                              {player.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button
                      className="button button-gold"
                      type="button"
                      disabled={
                        busy ||
                        !batterChoices.strikerId ||
                        !batterChoices.nonStrikerId ||
                        batterChoices.strikerId === batterChoices.nonStrikerId
                      }
                      onClick={() =>
                        performAction("SET_BATTERS", {
                          strikerId: batterChoices.strikerId,
                          nonStrikerId: batterChoices.nonStrikerId,
                        })
                      }
                    >
                      Confirm batters
                    </button>
                  </div>
                ) : (
                  <div className="match-player-select-row">
                    <label>
                      Next batter
                      <select
                        value={batterChoices.batterId ?? ""}
                        onChange={(event) =>
                          setBatterChoices({ batterId: event.target.value })
                        }
                      >
                        <option value="">Select batter</option>
                        {battingXI
                          .filter(
                            (player) =>
                              player.playerId !== game.strikerId &&
                              player.playerId !== game.nonStrikerId &&
                              !game.dismissedBatters?.includes(player.playerId),
                          )
                          .map((player) => (
                            <option
                              key={player.playerId}
                              value={player.playerId}
                            >
                              {player.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button
                      className="button button-gold"
                      type="button"
                      disabled={busy || !batterChoices.batterId}
                      onClick={() =>
                        performAction("SET_BATTERS", {
                          batterId: batterChoices.batterId,
                        })
                      }
                    >
                      Send batter
                    </button>
                  </div>
                )}
              </div>
            )}
            {!isBatting && game.nextBatterSlot && !nextBallPaused && (
              <span className="match-pulse">
                Waiting for {opponentName} to select{" "}
                {needsOpeners ? "the opening batters" : "a replacement batter"}…
              </span>
            )}
            {isBowling && !game.bowlerId && !nextBallPaused && (
              <div className="match-player-selection">
                <strong>Choose your bowler for this over</strong>
                <div className="match-player-select-row">
                  <label>
                    Bowler
                    <select
                      value={bowlerChoice}
                      onChange={(event) => setBowlerChoice(event.target.value)}
                    >
                      <option value="">Select bowler</option>
                      {bowlingXI.map((player) => (
                        <option key={player.playerId} value={player.playerId}>
                          {player.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="button button-gold"
                    type="button"
                    disabled={busy || !bowlerChoice}
                    onClick={() =>
                      performAction("SELECT_BOWLER", { bowlerId: bowlerChoice })
                    }
                  >
                    Confirm bowler
                  </button>
                </div>
              </div>
            )}
            {!isBowling && !game.bowlerId && !nextBallPaused && (
              <span className="match-pulse">
                Waiting for {opponentName} to choose this over’s bowler…
              </span>
            )}
            {nextBallPaused ? (
              <div className="ball-result-wait" role="status">
                {game.lastBallResult?.wicket
                  ? "Wicket!"
                  : `${game.lastBallResult?.runs ?? 0} ${game.lastBallResult?.runs === 1 ? "run" : "runs"}`}
                {" · "}Next ball starts in {nextBallSeconds}s
              </div>
            ) : !canSubmitBall ? (
              <div className="match-pulse" role="status">
                Select the batters and bowler to continue.
              </div>
            ) : game.myNumberSubmitted ? (
              <div className="match-pulse" role="status">
                Your number is locked. Waiting for {opponentName}…
              </div>
            ) : (
              <div
                className="number-picker"
                aria-label="Choose a number from 1 to 6"
              >
                {[1, 2, 3, 4, 5, 6].map((number) => (
                  <button
                    type="button"
                    className={`number-pick number-${number}`}
                    key={number}
                    disabled={busy || nextBallPaused}
                    onClick={() => performAction("SUBMIT_NUMBER", { number })}
                    aria-label={`Choose ${number}`}
                  >
                    {number}
                  </button>
                ))}
              </div>
            )}
            {game.opponentNumberSubmitted && !game.myNumberSubmitted && (
              <span className="match-pulse">
                Opponent has locked their number.
              </span>
            )}
          </section>
        )}

        {isCompleted && (
          <section className="room-panel match-stage-panel match-winner-panel">
            <span className="room-metric-icon gold">
              <Icon name="trophy" size={21} />
            </span>
            <p className="auction-overline">MATCH COMPLETED</p>
            <h2>{game.winner === ownId ? "Victory!" : "Match result"}</h2>
            <strong className="winner-team-name">
              {game.winner === match.homeTeamId
                ? match.homeTeamName
                : match.awayTeamName}{" "}
              wins by {game.winMargin}
            </strong>
            <p>
              Final score: {game.firstInnings?.score}/
              {game.firstInnings?.wickets} ({game.firstInnings?.overs}) ·{" "}
              {game.secondInnings?.score}/{game.secondInnings?.wickets} (
              {game.secondInnings?.overs})
            </p>
            {game.superOverNumber > 0 && (
              <p>
                Decided in Super Over {game.superOverNumber}:{" "}
                {game.superOverHistory
                  .slice(-2)
                  .map((innings) => `${innings.score}/${innings.wickets}`)
                  .join(" · ")}
              </p>
            )}
            <a
              className="button button-gold"
              href={`/matches?roomId=${encodeURIComponent(activeRoom?._id ?? "")}`}
            >
              Back to schedule
            </a>
          </section>
        )}

        {scorecardInnings.map((innings, index) => (
          <ScorecardPanel
            key={`${innings.superOverNumber}-${innings.inningsNumber}-${index}`}
            innings={innings}
            teamName={
              innings.battingPlayer === match.homeTeamId
                ? match.homeTeamName
                : match.awayTeamName
            }
          />
        ))}

        {game.ballHistory?.length > 0 && (
          <section className="room-panel match-history-panel">
            <div className="room-panel-heading">
              <div>
                <span className="auction-overline">BALL-BY-BALL</span>
                <small>Resolved selections and score progression</small>
              </div>
            </div>
            <div className="match-ball-history">
              {[...game.ballHistory].reverse().map((ball) => (
                <article className="match-history-ball" key={ball.ballId}>
                  <span>
                    {ball.superOverNumber ? `SO${ball.superOverNumber} ` : ""}
                    {ball.inningsNumber} · {ball.over}.{ball.ball}
                  </span>
                  <strong className={ball.wicket ? "is-wicket" : ""}>
                    {ball.result}
                  </strong>
                  <small>
                    BAT {ball.batterNumber} / BOWL {ball.bowlerNumber}
                  </small>
                  <b>
                    {ball.scoreAfterBall}/{ball.wicketsAfterBall}
                  </b>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </RoomLayout>
  );
}

export default MatchGamePage;
