import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createState, createHistory, commit, undo, addPlayer, renamePlayer,
  removePlayer, addRound, addPoint, clearCell, newGame, totals,
  loadState, saveState, STORAGE_KEY, BACKUP_KEY,
} from "../web/state.mjs";

test("a new state has one empty round and no players", () => {
  const s = createState();
  assert.deepEqual(s.players, []);
  assert.deepEqual(s.rounds, [{}]);
  assert.equal(s.nextId, 1);
});

test("addPlayer gives the player an id and bumps nextId", () => {
  const s = addPlayer(createState(), "Ingrid");
  assert.equal(s.players.length, 1);
  assert.equal(s.players[0].name, "Ingrid");
  assert.equal(s.players[0].id, "p1");
  assert.equal(s.nextId, 2);
});

test("addPlayer ignores a blank name", () => {
  assert.deepEqual(addPlayer(createState(), "   "), createState());
});

test("renamePlayer changes the name", () => {
  const s = renamePlayer(addPlayer(createState(), "Ingrid"), "p1", "Ingrid B");
  assert.equal(s.players[0].name, "Ingrid B");
});

test("renamePlayer ignores a blank name", () => {
  const s = addPlayer(createState(), "Ingrid");
  assert.deepEqual(renamePlayer(s, "p1", "   "), s);
});

test("addPoint raises one cell and leaves the others alone", () => {
  let s = addPlayer(createState(), "Ingrid");
  s = addPlayer(s, "Birte");
  s = addRound(s);
  s = addPoint(s, 1, "p1");
  s = addPoint(s, 1, "p1");
  assert.equal(s.rounds[1].p1, 2);
  assert.equal(s.rounds[1].p2, undefined);
  assert.equal(s.rounds[0].p1, undefined);
});

test("addPoint ignores an unknown player or round", () => {
  const s = addPlayer(createState(), "Ingrid");
  assert.deepEqual(addPoint(s, 0, "nope"), s);
  assert.deepEqual(addPoint(s, 7, "p1"), s);
});

test("clearCell puts a cell back to zero", () => {
  let s = addPoint(addPlayer(createState(), "Ingrid"), 0, "p1");
  s = addPoint(s, 0, "p1");
  s = clearCell(s, 0, "p1");
  assert.equal(s.rounds[0].p1, 0);
});

test("removePlayer takes the player and their points out of every round", () => {
  let s = addPlayer(createState(), "Ingrid");
  s = addPlayer(s, "Birte");
  s = addPoint(s, 0, "p1");
  s = addRound(s);
  s = addPoint(s, 1, "p1");
  s = removePlayer(s, "p1");
  assert.equal(s.players.length, 1);
  assert.deepEqual(s.rounds[0], {});
  assert.deepEqual(s.rounds[1], {});
});

test("undo brings back a removed player's points", () => {
  let h = createHistory();
  const withPlayer = addPlayer(h.state, "Ingrid");
  h = commit(h, withPlayer);
  const scored = addPoint(withPlayer, 0, "p1");
  h = commit(h, scored);
  h = commit(h, removePlayer(scored, "p1"));
  h = undo(h);
  assert.equal(h.state.players.length, 1);
  assert.equal(h.state.rounds[0].p1, 1);
});

test("totals sums every round and keeps the player order", () => {
  let s = addPlayer(createState(), "Ingrid");
  s = addPlayer(s, "Birte");
  s = addPoint(s, 0, "p1");
  s = addPoint(s, 0, "p1");
  s = addRound(s);
  s = addPoint(s, 1, "p1");
  s = addPoint(s, 1, "p2");
  assert.deepEqual(totals(s), [
    { id: "p1", name: "Ingrid", total: 3 },
    { id: "p2", name: "Birte", total: 1 },
  ]);
});

test("newGame keeps the players and starts a fresh score", () => {
  let s = addPlayer(createState(), "Ingrid");
  s = addPoint(s, 0, "p1");
  const fresh = newGame(s);
  assert.equal(fresh.players.length, 1);
  assert.deepEqual(fresh.rounds, [{}]);
  assert.equal(fresh.nextId, s.nextId);
});

test("undo restores the previous state exactly", () => {
  let h = createHistory();
  const withPlayer = addPlayer(h.state, "Ingrid");
  h = commit(h, withPlayer);
  h = commit(h, addPoint(withPlayer, 0, "p1"));
  h = undo(h);
  assert.equal(h.state.players.length, 1);
  assert.equal(h.state.rounds[0].p1, undefined);
});

test("undo on an empty history changes nothing", () => {
  const h = createHistory();
  assert.deepEqual(undo(h), h);
});

test("the history keeps at most 50 states", () => {
  let h = createHistory();
  for (let i = 0; i < 60; i++) h = commit(h, addPlayer(h.state, `P${i}`));
  assert.equal(h.past.length, 50);
});

test("loadState returns a fresh state when nothing is stored", () => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const { state, warning } = loadState(storage);
  assert.deepEqual(state, createState());
  assert.equal(warning, null);
});

test("loadState keeps an unreadable game under the backup key and warns", () => {
  const store = new Map([[STORAGE_KEY, "{not json"]]);
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const { state, warning } = loadState(storage);
  assert.deepEqual(state, createState());
  assert.match(warning, /could not be read/i);
  assert.equal(store.get(BACKUP_KEY), "{not json");
});

test("loadState warns when the browser refuses to store", () => {
  const storage = { getItem: () => { throw new Error("denied"); } };
  const { state, warning } = loadState(storage);
  assert.deepEqual(state, createState());
  assert.match(warning, /not saving your game/i);
});

test("loadState backs up a game in the wrong shape", () => {
  const store = new Map([[STORAGE_KEY, '{"version":99}']]);
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const { state, warning } = loadState(storage);
  assert.deepEqual(state, createState());
  assert.match(warning, /could not be read/i);
  assert.equal(store.get(BACKUP_KEY), '{"version":99}');
});

test("loadState says the game was lost when the backup write fails", () => {
  const storage = {
    getItem: () => "{not json",
    setItem: (key) => {
      if (key === BACKUP_KEY) throw new Error("denied");
    },
    removeItem: () => {},
  };
  const { state, warning } = loadState(storage);
  assert.deepEqual(state, createState());
  assert.match(warning, /could not be read/i);
  assert.doesNotMatch(warning, /kept under/);
});

test("loadState rejects a game whose points are not numbers", () => {
  const store = new Map([
    [STORAGE_KEY, JSON.stringify({ version: 1, players: [{ id: "p1", name: "Ingrid" }], rounds: [{ p1: "3" }], nextId: 2 })],
  ]);
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const { state, warning } = loadState(storage);
  assert.deepEqual(state, createState());
  assert.match(warning, /could not be read/i);
});

test("loadState rejects a game with two players under the same id", () => {
  const store = new Map([
    [STORAGE_KEY, JSON.stringify({ version: 1, players: [{ id: "p1", name: "Ingrid" }, { id: "p1", name: "Birte" }], rounds: [{}], nextId: 3 })],
  ]);
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const { state, warning } = loadState(storage);
  assert.deepEqual(state, createState());
  assert.match(warning, /could not be read/i);
});

test("saveState reports whether the write worked", () => {
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  assert.equal(saveState(storage, createState()), true);
  assert.equal(store.get(STORAGE_KEY) !== undefined, true);
  const broken = { setItem: () => { throw new Error("denied"); } };
  assert.equal(saveState(broken, createState()), false);
});
