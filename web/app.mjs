import {
  addPlayer, addRound, addPoint, clearCell, commit, createHistory,
  loadState, newGame, removePlayer, renamePlayer, saveState, totals, undo,
  STORAGE_UNAVAILABLE,
} from "./state.mjs";

const $ = (id) => document.getElementById(id);

const playerForm = $("player-form");
const playerName = $("player-name");
const roundHeader = $("round-header");
const roundsEl = $("rounds");
const currentRoundEl = $("current-round");
const bannerEl = $("banner");
const undoButton = $("undo");
const newGameButton = $("new-game");
const nextRoundButton = $("next-round");

const LONG_PRESS_MS = 600;
const LONG_PRESS_SLOP_PX = 10;

let history = createHistory();
// A long press clears a cell and re-renders, so the click that follows it
// can land on a new element. This window makes that click harmless.
let ignoreClickUntil = 0;

const emptyNote = document.createElement("p");
emptyNote.className = "empty";
emptyNote.textContent = "Add the players above to start.";
document.querySelector(".table-wrap").before(emptyNote);

// --- rendering -----------------------------------------------------------
//
// The sheet is the roster: every player is a row, with their name, their
// total and a way to take them off. One row per player and one column per
// round, with the round being scored pinned to the right, so a phone
// never has to scroll sideways to reach a player.

function render() {
  const state = history.state;
  renderTable(state);
  currentRoundEl.textContent = `Round ${state.rounds.length}`;
  emptyNote.hidden = state.players.length > 0;
  undoButton.disabled = history.past.length === 0;
}

function renderTable(state) {
  const current = state.rounds.length - 1;

  roundHeader.replaceChildren();
  const corner = document.createElement("th");
  corner.scope = "col";
  corner.textContent = "Player";
  roundHeader.append(corner);
  const totalHead = document.createElement("th");
  totalHead.scope = "col";
  totalHead.textContent = "Total";
  roundHeader.append(totalHead);

  state.rounds.forEach((_, index) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = `R${index + 1}`;
    th.setAttribute("aria-label", `Round ${index + 1}`);
    roundHeader.append(th);
  });

  roundsEl.replaceChildren();
  const totalsById = new Map(totals(state).map((entry) => [entry.id, entry.total]));
  for (const player of state.players) {
    const tr = document.createElement("tr");
    tr.append(playerCell(player));

    const total = document.createElement("td");
    total.className = "total";
    const sum = String(totalsById.get(player.id) ?? 0);
    total.textContent = sum;
    total.setAttribute("aria-label", `${player.name}, total ${sum} points`);
    tr.append(total);

    state.rounds.forEach((round, index) => {
      const td = document.createElement("td");
      td.className = "round";
      td.append(cellFor(player, index, round[player.id] ?? 0));
      tr.append(td);
    });
    roundsEl.append(tr);
  }
}

function playerCell(player) {
  const th = document.createElement("th");
  th.scope = "row";

  const wrap = document.createElement("span");
  wrap.className = "player";

  const name = document.createElement("button");
  name.type = "button";
  name.className = "player-name";
  name.textContent = player.name;
  name.setAttribute("aria-label", `Rename ${player.name}`);
  name.addEventListener("click", () => {
    const next = prompt("Rename player", player.name);
    if (next === null) return;
    apply(renamePlayer(history.state, player.id, next));
  });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "player-remove";
  remove.textContent = "×";
  remove.setAttribute("aria-label", `Remove ${player.name}`);
  remove.addEventListener("click", () => {
    if (hasPoints(player.id) && !confirm(`Remove ${player.name} and their points?`)) {
      return;
    }
    apply(removePlayer(history.state, player.id));
  });

  wrap.append(name, remove);
  th.append(wrap);
  return th;
}

function cellFor(player, roundIndex, points) {
  const cell = document.createElement("button");
  cell.type = "button";
  cell.className = "cell";
  cell.dataset.points = String(points);
  cell.textContent = points > 0 ? String(points) : "";
  cell.setAttribute(
    "aria-label",
    `${player.name}, round ${roundIndex + 1}, ${points} points`,
  );
  bindCell(cell, roundIndex, player.id);
  return cell;
}

// --- the cells -----------------------------------------------------------

function bindCell(cell, roundIndex, playerId) {
  let timer = null;
  let originX = 0;
  let originY = 0;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  cell.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // A new gesture means the click the long press suppressed has already
    // come and gone; the next tap must count.
    ignoreClickUntil = 0;
    originX = event.clientX;
    originY = event.clientY;
    timer = setTimeout(() => {
      timer = null;
      ignoreClickUntil = Date.now() + 500;
      apply(clearCell(history.state, roundIndex, playerId));
    }, LONG_PRESS_MS);
  });

  cell.addEventListener("pointermove", (event) => {
    if (timer === null) return;
    const moved = Math.hypot(event.clientX - originX, event.clientY - originY);
    if (moved > LONG_PRESS_SLOP_PX) cancel();
  });

  cell.addEventListener("pointerup", cancel);
  cell.addEventListener("pointercancel", cancel);
  cell.addEventListener("pointerleave", cancel);

  cell.addEventListener("click", () => {
    if (Date.now() < ignoreClickUntil) return;
    apply(addPoint(history.state, roundIndex, playerId));
  });
}

// --- changing the game ---------------------------------------------------

function apply(nextState) {
  if (nextState === history.state) return;
  history = commit(history, nextState);
  render();
  persist();
}

function persist() {
  if (!saveState(storage(), history.state)) showBanner(STORAGE_UNAVAILABLE);
}

function hasPoints(playerId) {
  return history.state.rounds.some((round) => (round[playerId] ?? 0) > 0);
}

function showBanner(message) {
  bannerEl.textContent = message;
  bannerEl.hidden = false;
}

// Some browsers refuse to touch localStorage at all. Let the state module
// see the refusal instead of the page.
function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// --- the controls --------------------------------------------------------

playerForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = playerName.value.trim();
  if (name === "") return;
  apply(addPlayer(history.state, name));
  playerName.value = "";
  playerName.focus();
});

nextRoundButton.addEventListener("click", () => {
  apply(addRound(history.state));
});

undoButton.addEventListener("click", () => {
  history = undo(history);
  render();
  persist();
});

newGameButton.addEventListener("click", () => {
  if (!confirm("Start a new game? The current scores are cleared.")) return;
  apply(newGame(history.state));
});

// --- start ---------------------------------------------------------------

const loaded = loadState(storage());
history = { state: loaded.state, past: [] };
if (loaded.warning) showBanner(loaded.warning);
render();
