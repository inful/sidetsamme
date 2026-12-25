import {
  addPlayer, addRound, addPoint, clearCell, commit, createHistory,
  loadState, newGame, removePlayer, renamePlayer, saveState, totals, undo,
} from "./state.mjs";

const $ = (id) => document.getElementById(id);

const playersEl = $("players");
const playerForm = $("player-form");
const playerName = $("player-name");
const playerHeader = $("player-header");
const roundsEl = $("rounds");
const totalsEl = $("totals");
const bannerEl = $("banner");
const undoButton = $("undo");
const newGameButton = $("new-game");
const nextRoundButton = $("next-round");

const STORAGE_WARNING =
  "This browser is not saving your game, so it will be lost if you reload the page.";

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

function render() {
  const state = history.state;
  renderPlayers(state);
  renderTable(state);
  renderTotals(state);
  emptyNote.hidden = state.players.length > 0;
  undoButton.disabled = history.past.length === 0;
}

function renderPlayers(state) {
  for (const chip of playersEl.querySelectorAll(".chip")) chip.remove();
  for (const player of state.players) {
    playersEl.insertBefore(chipFor(player), playerForm);
  }
}

function chipFor(player) {
  const chip = document.createElement("span");
  chip.className = "chip";

  const name = document.createElement("button");
  name.type = "button";
  name.className = "chip-name";
  name.textContent = player.name;
  name.setAttribute("aria-label", `Rename ${player.name}`);
  name.addEventListener("click", () => {
    const next = prompt("Rename player", player.name);
    if (next === null) return;
    apply(renamePlayer(history.state, player.id, next));
  });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "chip-remove";
  remove.textContent = "×";
  remove.setAttribute("aria-label", `Remove ${player.name}`);
  remove.addEventListener("click", () => {
    if (hasPoints(player.id) && !confirm(`Remove ${player.name} and their points?`)) {
      return;
    }
    apply(removePlayer(history.state, player.id));
  });

  chip.append(name, remove);
  return chip;
}

function renderTable(state) {
  playerHeader.replaceChildren();
  const corner = document.createElement("th");
  corner.scope = "col";
  playerHeader.append(corner);
  for (const player of state.players) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = player.name;
    playerHeader.append(th);
  }

  roundsEl.replaceChildren();
  state.rounds.forEach((round, index) => {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = `Round ${index + 1}`;
    tr.append(th);
    for (const player of state.players) {
      const td = document.createElement("td");
      td.append(cellFor(player, index, round[player.id] ?? 0));
      tr.append(td);
    }
    roundsEl.append(tr);
  });
}

function renderTotals(state) {
  totalsEl.replaceChildren();
  const label = document.createElement("th");
  label.scope = "row";
  label.textContent = "Total";
  totalsEl.append(label);
  for (const entry of totals(state)) {
    const td = document.createElement("td");
    td.textContent = String(entry.total);
    totalsEl.append(td);
  }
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
  history = commit(history, nextState);
  render();
  persist();
}

function persist() {
  if (!saveState(storage(), history.state)) showBanner(STORAGE_WARNING);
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
