# Sidetsamme scorekeeper — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-screen web app where one scorekeeper taps points onto a grid of players and rounds, totals update live, and the game survives a reload — published at `https://sidetsamme.home.luguber.info`.

**Architecture:** One Go binary that serves an embedded `web/` directory (HTML + CSS + ES module) and a `/healthz` endpoint. All game state lives in the browser's `localStorage`; the server holds nothing. The state logic is a set of pure functions in `web/state.mjs`, tested with Node's built-in test runner; the DOM wiring in `web/app.mjs` is verified in a real browser.

**Tech Stack:** Go 1.26 (stdlib only), vanilla ES modules, CSS, Node's built-in `node --test`, GoReleaser + Docker for `linux/amd64`/`linux/arm64`, GitHub Actions → `ghcr.io/inful/sidetsamme`, Flux manifests in `turing-flux`.

**Spec:** `docs/superpowers/specs/2026-12-25-sidetsamme-design.md`

## Global Constraints

- Go 1.26, standard library only. No third-party Go modules.
- No npm install, no framework, no third-party JavaScript, no CSS framework, no build step.
- The page's copy is **English**, including every button label and the storage warnings.
- The server holds no state: no API, no database, no cookies. `localStorage` is the only store.
- `GET /healthz` returns `200` with the body `ok`.
- The container image is published as `ghcr.io/inful/sidetsamme:vX.Y.Z` and builds for `linux/amd64` and `linux/arm64`.
- The app is reachable at `https://sidetsamme.home.luguber.info`.
- Before every commit: `go test -race -count=1 ./...` and `golangci-lint run ./...` must pass.
- Commit messages are Conventional Commits (`feat:`, `fix:`, `test:`, `build:`, `ci:`, `docs:`, `chore:`).
- Follow the `modern-web-guidance` skill for the HTML, CSS and client-side JavaScript.

## Review Focus

1. **The browser refuses to store** (private mode, an in-app browser): the game must still be playable in memory, and a banner must say it will be lost on reload — never a silent loss.
2. **The stored game cannot be parsed** (a deploy changed the shape, a partial write): the raw value must be copied to the backup key before anything overwrites it, and the banner must say so.
3. **The scorekeeper miscounts** and taps the wrong number of points: Undo must restore the exact previous state — points *and* totals — not merely the last cell.
4. **A player is removed mid-game**: their points must disappear from every round, the totals must stay correct, and Undo must bring the points back.
5. **Eight players on a phone**: the grid stays usable — horizontal scroll, a sticky header and footer, and tap targets of at least 44 px.

---

### Task 1: The repository and the static file server

**Files:**
- Create: `go.mod`, `main.go`, `main_test.go`
- Create: `web/index.html`, `web/app.mjs`, `web/app.css` (placeholders with the ids the later tasks fill in)
- Create: `.gitignore`, `README.md`
- Create on GitHub: `inful/sidetsamme` (public)

**Interfaces:**
- Consumes: nothing.
- Produces: `newServer() http.Handler` — serves `/healthz`, `/`, and the embedded `web/` directory. Later tasks change `main.go` only if the handler contract changes.

- [ ] **Step 1: Create the repository and the Go module**

```sh
cd /Users/inful/Code/github.com/inful/sidetsamme
git init -b main
go mod init github.com/inful/sidetsamme
```

`.gitignore`:

```
bin/
data/
```

`README.md` — one paragraph: what the app is, the URL, and how to run it locally (`go run .` → `http://localhost:8080`).

- [ ] **Step 2: Write the failing server test**

`main_test.go`:

```go
func TestHealthz(t *testing.T) {
	rec := httptest.NewRecorder()
	newServer().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if got := rec.Body.String(); got != "ok" {
		t.Fatalf("body = %q, want %q", got, "ok")
	}
}

func TestIndexIsServed(t *testing.T) {
	rec := httptest.NewRecorder()
	newServer().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Fatalf("Content-Type = %q, want text/html", ct)
	}
	body := rec.Body.String()
	for _, id := range []string{`id="players"`, `id="rounds"`, `id="totals"`, `id="undo"`, `id="new-game"`, `id="next-round"`, `id="banner"`, `id="player-name"`, `id="add-player"`} {
		if !strings.Contains(body, id) {
			t.Errorf("index is missing %s", id)
		}
	}
}

func TestAssetsAreServed(t *testing.T) {
	for path, wantType := range map[string]string{"/app.mjs": "text/javascript", "/app.css": "text/css"} {
		rec := httptest.NewRecorder()
		newServer().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("%s: status = %d, want %d", path, rec.Code, http.StatusOK)
			continue
		}
		if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, wantType) {
			t.Errorf("%s: Content-Type = %q, want %s", path, ct, wantType)
		}
	}
}
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `go test ./...`
Expected: FAIL — `undefined: newServer`

- [ ] **Step 4: Implement the server**

`main.go`:

```go
// Package main serves the Sidetsamme scorekeeper.
package main

import (
	"embed"
	"flag"
	"io/fs"
	"log"
	"mime"
	"net/http"
)

//go:embed web
var webFS embed.FS

func newServer() http.Handler {
	// .mjs is not registered in every Go version; register it so the
	// module is served as JavaScript and not as an octet stream.
	_ = mime.AddExtensionType(".mjs", "text/javascript")

	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("ok"))
	})
	mux.Handle("/", http.FileServer(http.FS(mustSub(webFS, "web"))))
	return mux
}

func mustSub(fsys fs.FS, dir string) fs.FS {
	sub, err := fs.Sub(fsys, dir)
	if err != nil {
		panic(err)
	}
	return sub
}

func main() {
	addr := flag.String("addr", ":8080", "address to listen on (e.g. :8080)")
	flag.Parse()
	log.Printf("listening on %s", *addr)
	if err := http.ListenAndServe(*addr, newServer()); err != nil {
		log.Fatal(err)
	}
}
```

`web/index.html` — the skeleton with the nine ids the test asserts and empty containers:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sidetsamme</title>
<link rel="stylesheet" href="app.css">
</head>
<body>
<h1>Sidetsamme</h1>
<p id="banner" hidden></p>
<div id="players"></div>
<input id="player-name" type="text" autocomplete="off" placeholder="Add a player">
<button id="add-player" type="button">Add</button>
<table>
  <tbody id="rounds"></tbody>
  <tfoot><tr id="totals"></tr></tfoot>
</table>
<button id="next-round" type="button">Next round</button>
<button id="undo" type="button">Undo</button>
<button id="new-game" type="button">New game</button>
<script type="module" src="app.mjs"></script>
</body>
</html>
```

`web/app.mjs` and `web/app.css` — placeholders (`export {}` in the module; a comment in the stylesheet).

- [ ] **Step 5: Run the tests to verify they pass**

Run: `go test ./...`
Expected: PASS — three tests, `ok github.com/inful/sidetsamme`

- [ ] **Step 6: Commit and publish the repository**

```sh
git add -A
git commit -m "feat: serve the scorekeeper page from an embedded web directory"
gh repo create inful/sidetsamme --public --description "Scorekeeper for the Si det samme party game" --source=. --remote=origin --push
```

Then protect the default branch — a pull request is required, CI must be green, history stays linear, no force pushes:

```sh
gh api -X PUT repos/inful/sidetsamme/branches/main/protection \
  --input - <<'JSON'
{
  "required_status_checks": {"strict": true, "contexts": ["test"]},
  "required_pull_request_reviews": {"dismiss_stale_reviews": true, "required_approving_review_count": 0},
  "enforce_admins": false,
  "restrictions": null,
  "required_linear_history": true,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": true
}
JSON
```

- [ ] **Step 7: Commit the plan and spec**

```sh
git add docs/
git commit -m "docs: add the design spec and the implementation plan"
git push origin main
```

---

### Task 2: The state logic

**Files:**
- Create: `web/state.mjs`
- Create: `test/state.test.mjs`

**Interfaces:**
- Consumes: nothing from Task 1 (the module is independent of the DOM).
- Produces: the module `web/state.mjs`, imported by `web/app.mjs` in Task 4 and by `test/state.test.mjs` in this task. Every export below is part of the contract:

```js
export const STORAGE_KEY = "sidetsamme.v1";
export const BACKUP_KEY = "sidetsamme.v1.broken";
export const MAX_HISTORY = 50;

export function createState()                          // → {version: 1, players: [], rounds: [{}], nextId: 1}
export function createHistory()                        // → {state: createState(), past: []}
export function commit(history, nextState)             // → {state: nextState, past: [...past, old].slice(-50)}
export function undo(history)                          // → the previous state, or the history unchanged when it is empty
export function addPlayer(state, name)                 // → a new state; a blank name changes nothing
export function renamePlayer(state, id, name)          // → a new state
export function removePlayer(state, id)               // → a new state without the player and without their points
export function addRound(state)                       // → a new state with one more empty round
export function addPoint(state, roundIndex, playerId)  // → a new state with that cell one higher
export function clearCell(state, roundIndex, playerId) // → a new state with that cell back to zero
export function newGame(state)                         // → a new state with the same players and one empty round
export function totals(state)                          // → [{id, name, total}] in player order
export function loadState(storage)                     // → {state, warning}; warning is a string or null
export function saveState(storage, state)              // → true, or false when the storage threw
```

Every function returns a **new** state object and never mutates its argument.

- [ ] **Step 1: Write the failing tests**

`test/state.test.mjs`:

```js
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` for `../web/state.mjs`

- [ ] **Step 3: Implement the module**

`web/state.mjs` — write the exports above. The decisions the signatures leave open, resolved:

- The player id is `"p" + state.nextId`, and `nextId` is incremented after the player is added.
- `addPlayer` trims the name and returns the state unchanged when the trimmed name is empty.
- `addRound` appends `{}` to `rounds`.
- `addPoint` ignores a round index outside `rounds` and a player id that is not in `players`.
- `clearCell` sets the cell to `0` (the key stays, so the cell renders as zero).
- `removePlayer` deletes the player from `players` and deletes their key from every round.
- `newGame` keeps `players` and `nextId` and resets `rounds` to `[{}]`.
- `totals` returns every player, including the ones with zero points, in the order they were added.
- `commit` appends the old state to `past` and keeps the last 50.
- `undo` returns the last state in `past` when there is one, and the history unchanged when there is none.
- `loadState` reads `STORAGE_KEY`. When the value is missing it returns a fresh state and no warning. When the value cannot be parsed, or has the wrong shape, it copies the raw value to `BACKUP_KEY` (ignoring a failure to write) and returns a fresh state with the warning `"The saved game could not be read, so a new one was started. The old one is kept under " + BACKUP_KEY + "."`. When `getItem` throws, it returns a fresh state with the warning `"This browser is not saving your game, so it will be lost if you reload the page."`.
- `saveState` writes `JSON.stringify(state)` to `STORAGE_KEY` and returns `true`; when the write throws it returns `false`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test/`
Expected: PASS — 16 tests, 0 failed

- [ ] **Step 5: Commit**

```sh
git add web/state.mjs test/state.test.mjs
git commit -m "feat: add the game state logic with undo, totals and storage"
```

---

### Task 3: The page — layout and styles

> **Amended 2026-12-25** after the phone review: the screen is one row per
> player and one column per round, with the player column pinned left and
> the round being scored pinned right. The spec's screen section carries
> the measurements that forced it; the contract table below still names
> the ids the code binds to.

**Files:**
- Modify: `web/index.html`
- Create: `web/app.css`
- Modify: `main_test.go` (extend `TestIndexIsServed`)

**Interfaces:**
- Consumes: the element ids from Task 1.
- Produces: the ids and class names that `web/app.mjs` (Task 4) drives. The contract, fixed here:

| id / class | element | purpose |
|---|---|---|
| `#players` | div | one chip per player, plus the add-player form |
| `#player-header` | tr | one th per player, holding the name |
| `#rounds` | tbody | one tr per round, the first cell a th with the round number |
| `.cell` | button | one point cell; holds the number and carries `data-points="<n>"` |
| `#totals` | tr | one td per player, holding the total |
| `#undo` | button | undoes the last change |
| `#new-game` | button | starts a new score, keeping the roster |
| `#next-round` | button | adds a round |
| `#banner` | p | the storage warning; hidden when there is none |
| `#player-form`, `#player-name`, `#add-player` | form | adds a player |

- [ ] **Step 1: Write the failing test**

Extend `TestIndexIsServed` in `main_test.go` with the ids the contract adds:

```go
	for _, id := range []string{`id="players"`, `id="player-header"`, `id="rounds"`, `id="totals"`, `id="undo"`, `id="new-game"`, `id="next-round"`, `id="banner"`, `id="player-form"`, `id="player-name"`, `id="add-player"`, `id="hint"`} {
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `go test ./...`
Expected: FAIL — `index is missing id="player-header"`

- [ ] **Step 3: Write the page and the stylesheet**

`web/index.html` — the structure from the spec's sketch. Every id in the contract table appears exactly once:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sidetsamme</title>
<link rel="stylesheet" href="app.css">
</head>
<body>
<header>
  <h1>Sidetsamme</h1>
  <div>
    <button id="undo" type="button">Undo</button>
    <button id="new-game" type="button">New game</button>
  </div>
</header>
<p id="banner" hidden></p>
<div id="players">
  <form id="player-form">
    <input id="player-name" type="text" autocomplete="off" placeholder="Add a player">
    <button id="add-player" type="submit">Add</button>
  </form>
</div>
<div class="table-wrap">
  <table>
    <thead><tr id="player-header"></tr></thead>
    <tbody id="rounds"></tbody>
    <tfoot><tr id="totals"></tr></tfoot>
  </table>
</div>
<button id="next-round" type="button">Next round</button>
<p id="hint">Tap a box for +1. Hold a box to clear it. Undo fixes a mistake.</p>
<script type="module" src="app.mjs"></script>
</body>
</html>
```

`web/app.css` — the rules the spec asks for:

- A system font stack: `font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`.
- The table sits in a `.table-wrap` with `overflow-x: auto`, so eight players scroll sideways instead of squashing.
- `thead th` and `tfoot td` are `position: sticky` — the header at `top: 0`, the footer at `bottom: 0` — with a background colour so the rows scroll under them.
- `.cell` is at least `44px` wide and `44px` tall (`min-width`, `min-height`), so it is a comfortable tap target.
- The first column holds the round number and is narrow (`width: 72px`).
- A cell with points reads as a raised, filled box; a cell at zero is flat.
- The banner is styled as a warning (`border-left`, amber) and is hidden with `[hidden] { display: none; }`.
- The player chips are `display: inline-flex` with the remove button as a small `×`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `go test ./...`
Expected: PASS

- [ ] **Step 5: Commit**

```sh
git add web/index.html web/app.css main_test.go
git commit -m "feat: lay out the scorekeeper page"
```

---

### Task 4: The page — wiring the DOM to the state

**Files:**
- Create: `web/app.mjs`

**Interfaces:**
- Consumes: every export of `web/state.mjs` (Task 2) and the ids in Task 3's contract table.
- Produces: nothing for later tasks. `web/app.mjs` is the only module that touches the DOM. `web/index.html` needs no change in this task — every id it binds to is already in the contract table.

- [ ] **Step 1: Write the failing test**

There is no DOM test runner in this repository, and adding one is out of scope. The test for this task is the browser check in Step 4, and the contract test is the one in Task 3 — the ids in `web/index.html` are what this task binds to, so a rename in either file breaks the Go test.

- [ ] **Step 2: Implement the wiring**

`web/app.mjs` — import the state module and wire it to the page:

```js
import {
  addPlayer, addRound, addPoint, clearCell, commit, createHistory,
  loadState, newGame, removePlayer, renamePlayer, saveState, totals, undo,
} from "./state.mjs";
```

The behaviour, in full:

- **Load.** On start, call `loadState(window.localStorage)`. Put the result in the history (`{state, past: []}`) and show `warning` in `#banner` (removing `hidden`) when it is not null.
- **Save.** After every change, call `saveState(window.localStorage, history.state)`. When it returns `false`, show the storage warning in `#banner` — the game is in memory only.
- **Render.** One `render()` function redraws the player chips, the table header, the round rows and the totals from `history.state`. It is called after every change. Re-rendering replaces the rows' contents, not the whole table, so the scroll position is kept.
- **Players.** `#player-form` submits: trim the name, ignore it when empty, `commit(addPlayer(...))`, then clear the input. Each chip shows the name and a `×`; the `×` removes the player after a `confirm()` when that player has points in any round. Clicking the name in the chip asks for the new name with `prompt()` and calls `renamePlayer`.
- **Rounds.** `#next-round` commits `addRound`. The round label reads `Round N`, counting from 1.
- **Cells.** Each cell is a `<button class="cell">` carrying `data-points="<n>"`. A tap (`click`) commits `addPoint`. A long press (600 ms without moving more than 10 px) commits `clearCell` and suppresses the click that follows it. The cell's text is the number of points, and its accessible name is `<name>, round <n>, <n> points`.
- **Undo.** `#undo` commits nothing and instead sets the history to `undo(history)`.
- **New game.** `#new-game` asks for confirmation (`confirm("Start a new game? The current scores are cleared.")`) and then commits `newGame(state)`, which keeps the roster.
- **Empty state.** With no players, the table shows one empty round row and a line saying to add the players above.

- [ ] **Step 3: Run the tests to verify nothing broke**

Run: `go test ./... && node --test test/`
Expected: PASS both

- [ ] **Step 4: Check it in a real browser**

Run the server and drive it with the `playwright-cli` skill:

```sh
go run . &
```

Then, in the browser at `http://localhost:8080`:

1. Add "Ingrid", "Birte" and "Mads" — three chips appear.
2. Tap Ingrid's cell in round 1 twice — the cell reads 2, and the total row reads Ingrid 2.
3. Tap "Next round" — a second round row appears; the first row's points are still there.
4. Tap Mads's cell in round 2 once — the total row reads Mads 1.
5. Tap Undo — Mads's total is 0 again and the cell is empty.
6. Reload the page — the players, the rounds and the points are all still there.
7. Tap "New game" and cancel — nothing changed. Tap it again and confirm — the rounds are empty and the three players are still there.
8. Turn off JavaScript storage (or use a private window) and reload — the banner appears and the app still works.
9. Check the layout at 390 px wide — the table scrolls sideways, the header and the totals stay visible, and the cells are at least 44 px.

Expected: every step behaves as written. Fix what does not and re-run the whole list.

- [ ] **Step 5: Commit**

```sh
git add web/app.mjs web/index.html
git commit -m "feat: wire the scorekeeper page to the game state"
```

---

### Task 5: Publish the image

**Files:**
- Create: `.goreleaser.yml`, `Dockerfile`, `.github/workflows/ci.yml`
- Modify: `README.md`

**Interfaces:**
- Consumes: the Go module from Task 1.
- Produces: `ghcr.io/inful/sidetsamme:vX.Y.Z`, built for `linux/amd64` and `linux/arm64`.

- [ ] **Step 1: Write the container and the release configuration**

`Dockerfile`:

```dockerfile
FROM scratch
ARG TARGETPLATFORM
COPY $TARGETPLATFORM/sidetsamme /sidetsamme
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/sidetsamme"]
```

`.goreleaser.yml` — the same shape as the sibling app `wordtris`, with the project name and image changed:

```yaml
version: 2

project_name: sidetsamme

builds:
  - id: sidetsamme
    main: ./
    binary: sidetsamme
    goos:
      - linux
    goarch:
      - amd64
      - arm64
    env:
      - CGO_ENABLED=0

dockers_v2:
  - id: docker-sidetsamme
    ids: [sidetsamme]
    images:
      - ghcr.io/inful/sidetsamme
    tags:
      - "{{ .Tag }}"
    dockerfile: Dockerfile

archives:
  - formats: [tar.gz]
    name_template: "{{ .ProjectName }}_{{ .Version }}_{{ .Os }}_{{ .Arch }}"

checksum:
  name_template: "checksums.txt"

release:
  github:
    owner: inful
    name: sidetsamme
```

- [ ] **Step 2: Write the workflow**

`.github/workflows/ci.yml`:

```yaml
name: CI

on:
  push:
    branches: [main]
    tags: ["v*"]
  pull_request:

permissions:
  contents: read

jobs:
  test:
    name: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-go@v5
        with:
          go-version: "1.26"
      - run: go test -race -count=1 ./...
      - run: node --test test/

  release:
    name: release
    if: startsWith(github.ref, 'refs/tags/v')
    needs: test
    runs-on: ubuntu-latest
    permissions:
      contents: write
      packages: write
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-go@v5
        with:
          go-version: "1.26"
      - uses: docker/setup-qemu-action@v3
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: goreleaser/goreleaser-action@v6
        with:
          distribution: goreleaser
          version: <the version installed locally, checked with `goreleaser --version`>
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

- [ ] **Step 3: Check the configuration locally**

Run: `goreleaser check && go build -o /dev/null .`
Expected: both succeed.

- [ ] **Step 4: Build the image and prove it starts**

```sh
docker buildx build --platform linux/amd64,linux/arm64 --provenance=false \
  -t ghcr.io/inful/sidetsamme:dev --load .
docker run --rm -p 18080:8080 ghcr.io/inful/sidetsamme:dev &
curl -sS http://localhost:18080/healthz
```

Expected: `ok`

- [ ] **Step 5: Commit and open a pull request**

```sh
git add .goreleaser.yml Dockerfile .github/workflows/ci.yml README.md
git commit -m "build: publish the image to ghcr on a version tag"
git push -u origin HEAD
gh pr create --title "build: publish the image to ghcr on a version tag" --body "..."
```

Wait for the `test` job to go green, then merge by rebase:

```sh
gh pr merge --rebase --auto
```

- [ ] **Step 6: Tag the release**

```sh
git fetch origin && git checkout main && git pull --rebase
git tag -a v0.1.0 -m "v0.1.0"
git push origin v0.1.0
```

Expected: the `release` job publishes `ghcr.io/inful/sidetsamme:v0.1.0`.

```sh
docker buildx imagetools inspect ghcr.io/inful/sidetsamme:v0.1.0
```

Expected: the tag exists and lists both `linux/amd64` and `linux/arm64`.

---

### Task 6: Deploy to the cluster

**Files in `turing-flux` (`/Users/inful/Code/gitlab.com/jonemarius/turing-flux`):**
- Create: `infrastructure/controllers/sidetsamme/namespace.yaml`
- Create: `infrastructure/controllers/sidetsamme/deployment.yaml`
- Create: `infrastructure/controllers/sidetsamme/service.yaml`
- Create: `infrastructure/controllers/sidetsamme/ingress.yaml`
- Create: `infrastructure/controllers/sidetsamme/kustomization.yaml`
- Modify: `infrastructure/resourcesets/image-automation.yaml`
- Modify: `infrastructure/apps/oke/services/turingingress.yaml`
- Modify: the four files in `.ci-baselines/`

**Interfaces:**
- Consumes: the image `ghcr.io/inful/sidetsamme:v0.1.0` from Task 5.
- Produces: the running app at `https://sidetsamme.home.luguber.info`.

- [ ] **Step 1: Write the manifests**

`namespace.yaml`:

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: sidetsamme
  labels:
    app.kubernetes.io/name: sidetsamme
    pod-security.kubernetes.io/enforce: baseline
    pod-security.kubernetes.io/enforce-version: latest
    pod-security.kubernetes.io/warn: restricted
    pod-security.kubernetes.io/warn-version: latest
    pod-security.kubernetes.io/audit: restricted
    pod-security.kubernetes.io/audit-version: latest
```

`deployment.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: sidetsamme
  namespace: sidetsamme
  labels:
    app: sidetsamme
spec:
  replicas: 1
  selector:
    matchLabels:
      app: sidetsamme
  template:
    metadata:
      labels:
        app: sidetsamme
    spec:
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 65532
        runAsGroup: 65532
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: sidetsamme
          image: ghcr.io/inful/sidetsamme:v0.1.0 # {"$imagepolicy": "flux-system:sidetsamme"}
          imagePullPolicy: IfNotPresent
          ports:
            - name: http
              containerPort: 8080
              protocol: TCP
          readinessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 3
            periodSeconds: 5
            timeoutSeconds: 2
          livenessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 15
            periodSeconds: 10
            timeoutSeconds: 2
          resources:
            requests:
              cpu: 10m
              memory: 32Mi
            limits:
              cpu: 250m
              memory: 128Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop:
                - ALL
```

`service.yaml`:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: sidetsamme
  namespace: sidetsamme
  labels:
    app: sidetsamme
spec:
  type: ClusterIP
  selector:
    app: sidetsamme
  ports:
    - name: http
      port: 80
      targetPort: http
      protocol: TCP
```

`ingress.yaml`:

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: sidetsamme
  namespace: sidetsamme
  labels:
    app: sidetsamme
  annotations:
    kubernetes.io/ingress.class: traefik
    traefik.ingress.kubernetes.io/router.entrypoints: web
    tailscale.com/expose: "true"
spec:
  rules:
    - host: sidetsamme.home.luguber.info
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: sidetsamme
                port:
                  name: http
```

`kustomization.yaml`:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: sidetsamme

resources:
  - namespace.yaml
  - deployment.yaml
  - service.yaml
  - ingress.yaml
```

- [ ] **Step 2: Register the app in exactly one place**

In `infrastructure/resourcesets/image-automation.yaml`, add to `inputs` (every field present, even the empty ones — the template touches all of them):

```yaml
    - app: sidetsamme
      imageRepo: ghcr.io/inful/sidetsamme
      updatePath: ./infrastructure/controllers/sidetsamme
      imageInterval: 30m
      updateInterval: 30m
      filterTags: {}
      policy: {}
      semver: '>=0.0.0'
      secretRef: ''
      postBuild:
        substitute: {}
```

Do **not** add `sidetsamme` to `infrastructure/controllers/kustomization.yaml`: the generated `sidetsamme-infrastructure` Kustomization owns the tree, and two owners is the prune bug the runbook documents.

- [ ] **Step 3: Add the public edge route**

In `infrastructure/apps/oke/services/turingingress.yaml`, add a rule next to the other `home.luguber.info` hosts:

```yaml
    - kind: Rule
      match: Host(`sidetsamme.home.luguber.info`)
      services:
        - name: turing-ingress
          port: 80
```

- [ ] **Step 4: Build the manifests locally**

Run:

```sh
cd /Users/inful/Code/gitlab.com/jonemarius/turing-flux
kustomize build infrastructure/controllers/sidetsamme --load-restrictor=LoadRestrictionsNone
```

Expected: the five objects render, with the `image:` line still carrying the `$imagepolicy` marker.

- [ ] **Step 5: Regenerate the CI baselines**

```sh
kustomize build infrastructure/controllers --load-restrictor=LoadRestrictionsNone > .ci-baselines/turingpi.yaml
kustomize build infrastructure/apps/oke > .ci-baselines/oke.yaml
kustomize build clusters/turingpi --load-restrictor=LoadRestrictionsNone > .ci-baselines/turingpi-entry.yaml
kustomize build clusters/oke > .ci-baselines/oke-entry.yaml
git diff --stat .ci-baselines/
```

Expected: only the four baseline files changed.

- [ ] **Step 6: Commit and push**

```sh
git add infrastructure/controllers/sidetsamme/ \
  infrastructure/resourcesets/image-automation.yaml \
  infrastructure/apps/oke/services/turingingress.yaml \
  .ci-baselines/
git commit -m "feat(sidetsamme): add the sidetsamme deployment"
git push origin main
```

If the repository requires a pull request, open one instead of pushing to `main`.

- [ ] **Step 7: Watch the rollout**

```sh
flux get kustomization sidetsamme-infrastructure
kubectl -n sidetsamme get all
kubectl -n sidetsamme get events --sort-by=.lastTimestamp
```

Expected: the Kustomization reconciles, the pod reaches `1/1 Running`, and `/healthz` answers inside the cluster:

```sh
kubectl -n sidetsamme exec deploy/sidetsamme -- wget -qO- http://localhost:8080/healthz
```

Expected: `ok`

---

### Task 7: Verify the live app

**Files:** none.

**Interfaces:**
- Consumes: the running deployment from Task 6.
- Produces: the confirmation that the app is live.

- [ ] **Step 1: Check the public URL**

```sh
curl -sS -o /dev/null -w "%{http_code}\n" https://sidetsamme.home.luguber.info/
curl -sS https://sidetsamme.home.luguber.info/healthz
```

Expected: `200` and `ok`

- [ ] **Step 2: Check the page and the assets**

```sh
curl -sS https://sidetsamme.home.luguber.info/ | grep -c 'id="rounds"'
curl -sS -o /dev/null -w "%{content_type}\n" https://sidetsamme.home.luguber.info/app.mjs
```

Expected: `1` and `text/javascript`

- [ ] **Step 3: Check the TLS certificate**

```sh
echo | openssl s_client -connect sidetsamme.home.luguber.info:443 -servername sidetsamme.home.luguber.info 2>/dev/null | openssl x509 -noout -subject -issuer -dates
```

Expected: a certificate for `sidetsamme.home.luguber.info`, issued by the cluster's Let's Encrypt resolver, with a valid start date.

- [ ] **Step 4: Play a round on the live host**

Open `https://sidetsamme.home.luguber.info` on a phone. Add three players, tap points across two rounds, reload, and confirm the game is still there and the totals are right.

- [ ] **Step 5: Record what was built**

```sh
cd /Users/inful/Code/github.com/inful/sidetsamme
```

Update `README.md` with the URL, how to run it, and how to publish a release. Commit:

```sh
git commit -m "docs: describe the scorekeeper and how to release it"
git push origin HEAD
```
