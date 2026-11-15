import { useEffect, useState } from "react";
import "./App.css";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ??
  (import.meta.env.DEV ? "" : "https://sevencl-backend.onrender.com");
const PLAYER_ROLES = ["Batter", "Bowler", "All-rounder", "Wicket-keeper"];

function numberField(formData, name) {
  return Number(formData.get(name));
}

async function adminRequest(path, { method = "GET", body } = {}) {
  const response = await fetch(`${API_BASE_URL}/api/admin${path}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    credentials: "include",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      result?.error?.code === "NOT_FOUND"
        ? "The player-management API is missing on this server. Deploy the latest backend and reload."
        : (result?.error?.message ??
          "The player request could not be completed.");
    throw new Error(
      message,
    );
  }
  return result;
}

function requirePlayer(result) {
  if (!result?.player?.name) {
    throw new Error("The server response did not include the saved player.");
  }
  return result.player;
}

async function getPlayers() {
  const result = await adminRequest("/players");
  if (!Array.isArray(result?.players)) {
    throw new Error("The server response did not include the player catalogue.");
  }
  return result.players;
}

async function addPlayer(player) {
  return requirePlayer(
    await adminRequest("/players", { method: "POST", body: player }),
  );
}

async function updatePlayer(playerId, player) {
  return requirePlayer(
    await adminRequest(`/players/${encodeURIComponent(playerId)}`, {
      method: "PUT",
      body: player,
    }),
  );
}

async function archivePlayer(playerId) {
  return requirePlayer(
    await adminRequest(
      `/players/${encodeURIComponent(playerId)}/archive`,
      { method: "PATCH", body: {} },
    ),
  );
}

function playerInputFromForm(data) {
  return {
    name: data.get("name"),
    initials: data.get("initials"),
    role: data.get("role"),
    country: data.get("country"),
    basePriceLakhs: numberField(data, "basePriceLakhs"),
    stats: {
      matches: numberField(data, "matches"),
      runs: numberField(data, "runs"),
      wickets: numberField(data, "wickets"),
      average: numberField(data, "average"),
      strikeRate: numberField(data, "strikeRate"),
    },
    active: data.get("active") === "on",
  };
}

function playerInputFromRecord(player, active = player.active) {
  return {
    name: player.name,
    initials: player.initials,
    role: player.role,
    country: player.country,
    basePriceLakhs: player.basePriceLakhs,
    stats: {
      matches: player.stats.matches,
      runs: player.stats.runs,
      wickets: player.stats.wickets,
      average: player.stats.average,
      strikeRate: player.stats.strikeRate,
    },
    active,
  };
}

function App() {
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [players, setPlayers] = useState([]);
  const [playersLoading, setPlayersLoading] = useState(true);
  const [playersError, setPlayersError] = useState("");
  const [playersLoadAttempt, setPlayersLoadAttempt] = useState(0);
  const [editingId, setEditingId] = useState(null);
  const [archivingId, setArchivingId] = useState(null);
  const [listFeedback, setListFeedback] = useState(null);
  const [playerSearch, setPlayerSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const editingPlayer =
    players.find((player) => player._id === editingId) ?? null;
  const searchTerm = playerSearch.trim().toLowerCase();
  const filteredPlayers = players.filter((player) => {
    const matchesSearch =
      !searchTerm ||
      `${player.name} ${player.initials}`.toLowerCase().includes(searchTerm);
    return matchesSearch && (!roleFilter || player.role === roleFilter);
  });

  function reloadPlayers() {
    setPlayersLoading(true);
    setPlayersError("");
    setPlayersLoadAttempt((attempt) => attempt + 1);
  }

  useEffect(() => {
    let active = true;
    getPlayers()
      .then((result) => {
        if (active) setPlayers(result);
      })
      .catch((error) => {
        if (active)
          setPlayersError(
            error instanceof Error
              ? error.message
              : "Could not load the player catalogue.",
          );
      })
      .finally(() => {
        if (active) setPlayersLoading(false);
      });

    return () => {
      active = false;
    };
  }, [playersLoadAttempt]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setSaving(true);
    setFeedback(null);

    try {
      const input = playerInputFromForm(data);
      if (editingPlayer) {
        const player = await updatePlayer(editingPlayer._id, input);
        setPlayers((current) =>
          current
            .map((item) => (item._id === player._id ? player : item))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
        setEditingId(null);
        setFeedback({
          type: "success",
          text: `${player.name} was updated.`,
        });
      } else {
        const player = await addPlayer(input);
        form.reset();
        setPlayers((current) =>
          [...current, player].sort((a, b) => a.name.localeCompare(b.name)),
        );
        setFeedback({
          type: "success",
          text: `${player.name} was added to the player catalogue.`,
        });
      }
    } catch (error) {
      setFeedback({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not connect to the API. Check that the backend server is running.",
      });
    } finally {
      setSaving(false);
    }
  }

  function startEditing(player) {
    setEditingId(player._id);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function togglePlayerActive(player) {
    const active = !player.active;
    if (
      player.active &&
      !window.confirm(
        `Archive ${player.name}? The player will be excluded from future auctions but kept in the catalogue.`,
      )
    ) {
      return;
    }

    setArchivingId(player._id);
    setListFeedback(null);
    try {
      const updated = active
        ? await updatePlayer(
            player._id,
            playerInputFromRecord(player, true),
          )
        : await archivePlayer(player._id);
      setPlayers((current) =>
        current.map((item) => (item._id === updated._id ? updated : item)),
      );
      if (!active && editingId === player._id) setEditingId(null);
      setListFeedback({
        type: "success",
        text: active
          ? `${updated.name} was restored to the active player pool.`
          : `${updated.name} was archived.`,
      });
    } catch (error) {
      setListFeedback({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not update this player.",
      });
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <div className="admin-page">
      <header className="admin-header">
        <a className="brand" href="/" aria-label="7CL admin home">
          <span className="brand-mark">7CL</span>
          <span className="brand-divider" />
          <span className="brand-caption">PLAYER ADMIN</span>
        </a>
        <span className="header-status">
          <span /> DATABASE ENTRY
        </span>
      </header>

      <main className="admin-main">
        <div className="admin-intro">
          <span className="admin-eyebrow">
            PLAYER CATALOGUE <span>·</span> MANAGEMENT
          </span>
          <h1>
            {editingPlayer ? (
              <>
                Edit <span>player</span>
              </>
            ) : (
              <>
                Add a <span>player</span>
              </>
            )}
          </h1>
          <p>
            {editingPlayer
              ? "Update the complete player profile and auction details."
              : "Enter the complete player profile and auction details. Every field is required."}
          </p>
        </div>

        <form
          key={editingPlayer?._id ?? "new-player"}
          className="admin-form"
          onSubmit={handleSubmit}
        >
          <section className="admin-form-section">
            <div className="admin-section-heading">
              <span className="admin-section-number">01</span>
              <div>
                <h2>Player profile</h2>
                <p>Identity and playing role</p>
              </div>
            </div>
            <div className="admin-field-grid">
              <label className="admin-field admin-field-wide">
                <span>Full name</span>
                <input
                  name="name"
                  type="text"
                  autoComplete="off"
                  minLength={2}
                  maxLength={80}
                  placeholder="e.g. Arjun Patel"
                  defaultValue={editingPlayer?.name ?? ""}
                  required
                />
              </label>
              <label className="admin-field">
                <span>
                  Initials <small>1–4 letters</small>
                </span>
                <input
                  name="initials"
                  type="text"
                  autoComplete="off"
                  maxLength={4}
                  pattern="[A-Za-z]{1,4}"
                  placeholder="e.g. AP"
                  defaultValue={editingPlayer?.initials ?? ""}
                  required
                />
              </label>
              <label className="admin-field">
                <span>
                  Country code <small>2–3 letters</small>
                </span>
                <input
                  name="country"
                  type="text"
                  autoComplete="off"
                  minLength={2}
                  maxLength={3}
                  pattern="[A-Za-z]{2,3}"
                  placeholder="e.g. IND"
                  defaultValue={editingPlayer?.country ?? ""}
                  required
                />
              </label>
              <label className="admin-field">
                <span>Playing role</span>
                <select
                  name="role"
                  defaultValue={editingPlayer?.role ?? ""}
                  required
                >
                  <option value="" disabled>
                    Select role
                  </option>
                  {PLAYER_ROLES.map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <label className="admin-field">
                <span>
                  Base price <small>in lakhs</small>
                </span>
                <input
                  name="basePriceLakhs"
                  type="number"
                  min="1"
                  step="any"
                  placeholder="e.g. 25"
                  defaultValue={editingPlayer?.basePriceLakhs ?? ""}
                  required
                />
              </label>
            </div>
          </section>

          <section className="admin-form-section">
            <div className="admin-section-heading">
              <span className="admin-section-number">02</span>
              <div>
                <h2>Career statistics</h2>
                <p>Use 0 when a statistic is not applicable</p>
              </div>
            </div>
            <div className="admin-field-grid admin-stats-grid">
              <label className="admin-field">
                <span>Matches</span>
                <input
                  name="matches"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  defaultValue={editingPlayer?.stats.matches ?? ""}
                  required
                />
              </label>
              <label className="admin-field">
                <span>Runs</span>
                <input
                  name="runs"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  defaultValue={editingPlayer?.stats.runs ?? ""}
                  required
                />
              </label>
              <label className="admin-field">
                <span>Wickets</span>
                <input
                  name="wickets"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  defaultValue={editingPlayer?.stats.wickets ?? ""}
                  required
                />
              </label>
              <label className="admin-field">
                <span>Batting average</span>
                <input
                  name="average"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  defaultValue={editingPlayer?.stats.average ?? ""}
                  required
                />
              </label>
              <label className="admin-field">
                <span>Strike rate</span>
                <input
                  name="strikeRate"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  defaultValue={editingPlayer?.stats.strikeRate ?? ""}
                  required
                />
              </label>
            </div>
          </section>

          <div className="admin-form-footer">
            <label className="admin-active-toggle">
              <input
                name="active"
                type="checkbox"
                defaultChecked={editingPlayer?.active ?? true}
              />
              <span>
                <strong>Active in player pool</strong>
                <small>Available for upcoming auctions</small>
              </span>
            </label>
            <div className="admin-form-actions">
              {editingPlayer && (
                <button
                  className="admin-cancel"
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setEditingId(null);
                    setFeedback(null);
                  }}
                >
                  Cancel
                </button>
              )}
              <button className="admin-submit" type="submit" disabled={saving}>
                {saving
                  ? editingPlayer
                    ? "Saving changes…"
                    : "Adding player…"
                  : editingPlayer
                    ? "Save changes"
                    : "Add player to catalogue"}
              </button>
            </div>
          </div>
          {feedback && (
            <p
              className={`admin-feedback is-${feedback.type}`}
              role={feedback.type === "error" ? "alert" : "status"}
            >
              {feedback.text}
            </p>
          )}
        </form>

        <section className="admin-players" aria-labelledby="admin-players-title">
          <div className="admin-players-heading">
            <div>
              <h2 id="admin-players-title">Player catalogue</h2>
              <p>{players.length} players, including archived records</p>
            </div>
            <button
              className="admin-refresh"
              type="button"
              disabled={playersLoading}
              onClick={reloadPlayers}
            >
              {playersLoading ? "Loading…" : "Refresh"}
            </button>
          </div>
          {listFeedback && (
            <p
              className={`admin-feedback is-${listFeedback.type}`}
              role={listFeedback.type === "error" ? "alert" : "status"}
            >
              {listFeedback.text}
            </p>
          )}
          {playersError && (
            <p className="admin-feedback is-error" role="alert">
              {playersError}
            </p>
          )}
          {!playersLoading && !playersError && players.length > 0 && (
            <div className="admin-player-filters">
              <label className="admin-field admin-player-search">
                <span>Search players</span>
                <input
                  type="search"
                  value={playerSearch}
                  onChange={(event) => setPlayerSearch(event.target.value)}
                  placeholder="Search by name or initials"
                />
              </label>
              <label className="admin-field admin-role-filter">
                <span>Filter by role</span>
                <select
                  value={roleFilter}
                  onChange={(event) => setRoleFilter(event.target.value)}
                >
                  <option value="">All roles</option>
                  {PLAYER_ROLES.map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <span className="admin-filter-count" role="status">
                Showing {filteredPlayers.length} of {players.length}
              </span>
              {(playerSearch || roleFilter) && (
                <button
                  className="admin-clear-filters"
                  type="button"
                  onClick={() => {
                    setPlayerSearch("");
                    setRoleFilter("");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
          {playersLoading ? (
            <p className="admin-list-status" role="status">
              Loading player catalogue…
            </p>
          ) : playersError ? (
            <button
              className="admin-refresh"
              type="button"
              onClick={reloadPlayers}
            >
              Try again
            </button>
          ) : players.length === 0 ? (
            <p className="admin-list-status">
              No players have been added yet.
            </p>
          ) : filteredPlayers.length === 0 ? (
            <p className="admin-list-status">
              No players match your search and role filters.
            </p>
          ) : (
            <div className="admin-player-table-wrap">
              <table className="admin-player-table">
                <thead>
                  <tr>
                    <th scope="col">Player</th>
                    <th scope="col">Role</th>
                    <th scope="col">Country</th>
                    <th scope="col">Base price</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlayers.map((player) => (
                    <tr
                      className={player.active ? "" : "is-archived"}
                      key={player._id}
                    >
                      <td>
                        <strong>{player.name}</strong>
                        <small>{player.initials}</small>
                      </td>
                      <td>{player.role}</td>
                      <td>{player.country}</td>
                      <td>{player.basePriceLakhs} L</td>
                      <td>
                        <span
                          className={`admin-player-status${player.active ? " is-active" : ""}`}
                        >
                          {player.active ? "Active" : "Archived"}
                        </span>
                      </td>
                      <td>
                        <div className="admin-player-actions">
                          <button
                            className="admin-row-action"
                            type="button"
                            disabled={saving || archivingId === player._id}
                            onClick={() => startEditing(player)}
                          >
                            Edit
                          </button>
                          <button
                            className={`admin-row-action${player.active ? " is-archive" : ""}`}
                            type="button"
                            disabled={saving || archivingId === player._id}
                            onClick={() => togglePlayerActive(player)}
                          >
                            {archivingId === player._id
                              ? "Saving…"
                              : player.active
                                ? "Archive"
                                : "Restore"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="admin-footnote">
          Player records are validated and saved to the 7CL database.
        </p>
      </main>
    </div>
  );
}

export default App;
