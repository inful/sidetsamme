// The game state: a roster of players, a list of rounds, and the points
// each player scored in each round. Every function here returns a new
// state and never mutates the one it is given, so the caller can keep the
// old one for undo.

export const STORAGE_KEY = "sidetsamme.v1";
export const BACKUP_KEY = "sidetsamme.v1.broken";
export const MAX_HISTORY = 50;

export const STORAGE_UNAVAILABLE =
  "This browser is not saving your game, so it will be lost if you reload the page.";

export function createState() {
  return { version: 1, players: [], rounds: [{}], nextId: 1 };
}

export function createHistory() {
  return { state: createState(), past: [] };
}

export function commit(history, nextState) {
  return {
    state: nextState,
    past: [...history.past, history.state].slice(-MAX_HISTORY),
  };
}

export function undo(history) {
  if (history.past.length === 0) return history;
  return {
    state: history.past[history.past.length - 1],
    past: history.past.slice(0, -1),
  };
}

export function addPlayer(state, name) {
  const trimmed = (name ?? "").trim();
  if (trimmed === "") return state;
  const id = "p" + state.nextId;
  return {
    ...state,
    players: [...state.players, { id, name: trimmed }],
    nextId: state.nextId + 1,
  };
}

export function renamePlayer(state, id, name) {
  const trimmed = (name ?? "").trim();
  if (trimmed === "") return state;
  if (!hasPlayer(state, id)) return state;
  return {
    ...state,
    players: state.players.map((player) =>
      player.id === id ? { ...player, name: trimmed } : player,
    ),
  };
}

export function removePlayer(state, id) {
  if (!hasPlayer(state, id)) return state;
  const rounds = state.rounds.map((round) => {
    if (!(id in round)) return round;
    const { [id]: _points, ...rest } = round;
    return rest;
  });
  return {
    ...state,
    players: state.players.filter((player) => player.id !== id),
    rounds,
  };
}

export function addRound(state) {
  return { ...state, rounds: [...state.rounds, {}] };
}

export function addPoint(state, roundIndex, playerId) {
  const round = state.rounds[roundIndex];
  if (!round || !hasPlayer(state, playerId)) return state;
  const rounds = state.rounds.map((r, i) =>
    i === roundIndex ? { ...r, [playerId]: (r[playerId] ?? 0) + 1 } : r,
  );
  return { ...state, rounds };
}

export function clearCell(state, roundIndex, playerId) {
  const round = state.rounds[roundIndex];
  if (!round || !hasPlayer(state, playerId)) return state;
  const rounds = state.rounds.map((r, i) =>
    i === roundIndex ? { ...r, [playerId]: 0 } : r,
  );
  return { ...state, rounds };
}

export function newGame(state) {
  return { ...state, rounds: [{}] };
}

export function totals(state) {
  return state.players.map((player) => ({
    id: player.id,
    name: player.name,
    total: state.rounds.reduce(
      (sum, round) => sum + (round[player.id] ?? 0),
      0,
    ),
  }));
}

export function loadState(storage) {
  let raw;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { state: createState(), warning: STORAGE_UNAVAILABLE };
  }
  if (raw === null || raw === undefined) {
    return { state: createState(), warning: null };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: createState(), warning: unreadable(storage, raw) };
  }
  if (!isState(parsed)) {
    return { state: createState(), warning: unreadable(storage, raw) };
  }
  return { state: parsed, warning: null };
}

export function saveState(storage, state) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function hasPlayer(state, id) {
  return state.players.some((player) => player.id === id);
}

function unreadable(storage, raw) {
  let kept = true;
  try {
    storage.setItem(BACKUP_KEY, raw);
  } catch {
    kept = false;
  }
  if (!kept) {
    return (
      "The saved game could not be read, and it could not be kept either, " +
      "so it is lost."
    );
  }
  return (
    "The saved game could not be read, so a new one was started. " +
    `The old one is kept under ${BACKUP_KEY}.`
  );
}

function isState(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    value.version === 1 &&
    Array.isArray(value.players) &&
    value.players.every(
      (player) =>
        player !== null &&
        typeof player === "object" &&
        typeof player.id === "string" &&
        typeof player.name === "string",
    ) &&
    new Set(value.players.map((player) => player.id)).size ===
      value.players.length &&
    Array.isArray(value.rounds) &&
    value.rounds.length > 0 &&
    value.rounds.every(
      (round) =>
        round !== null &&
        typeof round === "object" &&
        !Array.isArray(round) &&
        Object.values(round).every(
          (points) => typeof points === "number" && Number.isFinite(points),
        ),
    ) &&
    typeof value.nextId === "number"
  );
}
