# Sidetsamme scorekeeper — design

**Date:** 2026-12-25
**Status:** draft, awaiting approval

## Intent and why

"Si det samme" is played around a table: one player reads a sentence from a
card, everyone silently picks the answer they think the others will pick,
then all answer out loud at the same time. Every player who gave the same
answer as you scores a point for it — three people who matched score 2
points each. After each card the reader changes, and the game ends when
someone reaches the target score or the cards run out.

The bookkeeping is the annoying part. Someone has to hear every answer,
work out who matched whom, count the points, and remember the running
totals — while the group is waiting for the next sentence.

This app is that bookkeeping: a single screen the scorekeeper taps, on
whatever device they happen to hold. It removes the counting and the
mistakes; it does not change the game.

## Goals

- Award and total points fast enough that the group is not waiting on it.
- Never lose a game to a reload.
- Work on a phone, a tablet, and a laptop.
- Be reachable at `https://sidetsamme.home.luguber.info`.

## Non-goals

- Storing or typing the answers themselves. The scorekeeper hears them.
- Deciding who matched whom. The scorekeeper judges that and awards points.
- Card and sentence management, reader rotation, or a mode switch for the
  "guess what the reader says" variant.
- Detecting a winner when a target score is reached.
- Accounts, logins, server-side state, or any second device.
- Offline as a PWA. The page loads once and needs no network after that,
  but it is not installable.

## Anti-goals

- No build step, no npm install, no framework, no third-party JavaScript.
- No runtime dependency that could break the party.

## Constraints

- The page must work with no internet connection and no CDN: fonts and
  scripts are local or system-provided.
- Go 1.26 (the toolchain used by the other apps on this cluster), standard
  library only.
- The container image must be multi-architecture (`linux/amd64` and
  `linux/arm64`), like the other apps on the cluster.
- Deployment follows `infrastructure/docs/ADDING-NEW-APPS.md` in the
  `turing-flux` repository; see *Deployment*.

## Approaches considered

### Who touches the app

- **(a) One shared screen — chosen.** The scorekeeper's device. Players
  shout their answers; the scorekeeper taps the points in.
- (b) Every player on their own phone. Each locks an answer privately and
  the app reveals the groups. Rejected: it turns a shouting game into a
  typing game, and needs rooms, live sync and server-side state.

### How points are entered

- **(a1) Type the answer, tap the players who gave it — rejected.** The app
  grouped the answers and did the counting, but typing one word per distinct
  answer (2–4 per round) was the slow part.
- **(a2) Tap +1 on a player — chosen.** No text at all. The scorekeeper
  groups by ear and taps each player once for every other player who
  matched them: three people who matched means three taps of +2, one per
  player. The app keeps the running totals and nothing else.
- (a1′, not built) Tapping players into groups without typing would give
  the same automatic counting as a1 with none of the typing. It is a
  natural later upgrade because the tap target is already there, but it is
  not built now.

### How it is deployed

- A new app in the cluster, following the `*.home.luguber.info` pattern —
  chosen.
- Hosting the page somewhere else — rejected: the cluster already serves
  this family of apps and the host name is in that family.

## The design

### The screen

One page. Mobile-first, because the scorekeeper may be holding a phone.

```
┌───────────────────────────────────────────────┐
│ Sidetsamme                    [Undo] [New game]│
│ [Add a player            ] [Add]               │
│ Round 3                                      │
│ ┌───────────────────────────────────────────┐ │
│ │ Player      │ R1   │ R2   │ R3 ←          │ │
│ │ Ingrid  2  ×│  2   │      │    [ ]         │ │
│ │ Birte   2  ×│  2   │      │    [ ]         │ │
│ │ Mads    2  ×│  2   │      │    [ ]         │ │
│ │ …                                          │ │
│ └───────────────────────────────────────────┘ │
│ [Next round]                                  │
│ Tap a box for +1. Hold a box to clear it. …   │
└───────────────────────────────────────────────┘
```

**The sheet is the roster: one row per player, one column per round.**
The player column is pinned to the left, the round being scored is pinned
to the right, and the round is named above the table.

That shape is not a preference; it is what the measurements forced. Nine
players at a 44 px tap target need 396 px of columns, and a 375 px phone
has 341 px after the page's padding — so a grid with the players as
columns cannot show every player on a phone at a size a fingertip can
hit, at any width. The transposed sheet shows all nine without a sideways
scroll, and a sideways swipe over cells risks awarding a point by
accident, because the swipe ends on a different cell.

- **Players.** Each row carries the player's name (click it to rename) and
  a quiet × to take them off. Removing a player who has points asks for
  confirmation first.
- **Total.** Its own column, labelled, next to the names: the sum of
  every round, always in view.
- **Colour.** The round being scored is blue, the points are amber, and
  the page follows the reader's light or dark theme — the system colours
  only follow the OS once the scheme is declared. Every pair of colours
  is checked against the page in both themes.
- **Rounds.** One column per round, labelled R1, R2, … The round being
  scored is highlighted and pinned to the right edge, so it is always in
  view however many rounds have been played.
- **Cells.** Tapping a cell adds one point to that player in that round.
  Tapping again adds another. Long-pressing a cell clears it to zero.
- **Totals.** In the player column, so they are always in view.
- **Undo.** Reverses the last change of any kind.
- **Adding a player.** One line above the table; the new player appears
  as a new row.

### The rules the app does *not* enforce

The app stores points, not answers, so the game rules stay with the
players:

- In the standard game, a group of *n* matching players scores *n−1*
  points each. The scorekeeper awards that by tapping each of them *n−1*
  times.
- In the variant, only the players who matched the reader score, and the
  reader scores one point per player who matched them. Same tapping, the
  scorekeeper decides who gets what.

### Decisions the builder was free to make, and how they were settled

- **"New game"** starts a new score but **keeps the roster** — the same
  people play the next game. It asks for confirmation first, and it is
  undoable, because it is the most destructive control in the UI.
- **Undo covers every mutation**: a tap, a cell clear, a rename, adding or
  removing a player, adding a round, and starting a new game. Each one
  pushes a snapshot; undo restores the previous one.
- **Rounds cannot be deleted individually.** An accidental round is undone
  straight away, and a round where nobody matched is a legitimate all-zero
  round — there is no way to tell the two apart, so there is no delete
  button.
- **Storage that will not cooperate is visible, never silent.** If
  `localStorage` is unavailable (private mode, an embedded browser), the
  app runs in memory and shows a banner saying the game will be lost on
  reload. If the stored value cannot be parsed, it is copied to a backup
  key before a fresh game starts, and the banner says so. Neither case
  overwrites a game silently.
- **The page is English.** Decided by the requester; the game is Danish, the
  interface is not.

### Data

Everything lives in the browser under one `localStorage` key:

```json
{
  "version": 1,
  "players": [{"id": "p1", "name": "Ingrid"}],
  "rounds": [{"p1": 2, "p3": 1}],
  "nextId": 4
}
```

The undo stack is in memory only (a snapshot per change, capped at 50) —
undo across a reload is not needed.

### Tech

- One Go binary: `main.go` serves an embedded `web/` directory
  (`index.html`, `app.css`, `app.mjs`, `state.mjs`) with `net/http`. No
  API, no database, no templates. A `/healthz` endpoint answers the
  probes.
- `state.mjs` holds the game state as pure functions — no DOM — so it can
  be tested with Node's built-in test runner: `node --test`, no packages
  to install. `app.mjs` is the only module that touches the page.
- The CSS is a small hand-written stylesheet: a system font stack, a
  sticky header and footer, and tap targets of at least 44 px.
- Flags: `-addr` (default `:8080`), read with the standard library's
  `flag` package, like the other apps on this cluster.

### Verification

- A Go test that the server serves the page and answers `/healthz`.
- Node's built-in test runner over the state functions: totals, undo,
  round edits.
- The page driven in a real browser: add players, tap points, check the
  totals, reload and check the game is still there.

### Deployment

Following `infrastructure/docs/ADDING-NEW-APPS.md`:

1. **Repository** `github.com/inful/sidetsamme` (it does not exist yet),
   with Go source, a `.goreleaser.yml`, a `Dockerfile`, and a GitHub
   Actions workflow that publishes `ghcr.io/inful/sidetsamme:vX.Y.Z` on a
   `vX.Y.Z` tag. The image is built from a `scratch` base with an
   explicit non-root user, like `blindtest`.
2. **The image must exist before the manifests are applied** — the cluster
   does not build images. So: tag, CI pushes the image, then the manifests.
3. **Cluster manifests** in `turing-flux`, under
   `infrastructure/controllers/sidetsamme/`: `namespace.yaml`,
   `deployment.yaml`, `service.yaml`, `ingress.yaml`,
   `kustomization.yaml`. No PVC — the app keeps no server-side state — and
   no SSE middleware.
   - The Deployment's `image:` line carries the
     `# {"$imagepolicy": "flux-system:sidetsamme"}` marker, in the
     whole-image form.
   - The probes use `/healthz`.
   - The Ingress uses the `web` entrypoint: TLS terminates at the public
     edge, as it does for the other apps on this hostname.
   - The namespace carries the pod-security labels
     (`enforce: baseline`, `warn: restricted`, `audit: restricted`) and the
     pod spec is restricted-compliant — non-root, read-only root
     filesystem, all capabilities dropped.
4. **Image automation**: one input in the `image-automation` ResourceSet.
   The ResourceSet owns the app's tree, so `sidetsamme` must **not** also
   be listed in `infrastructure/controllers/kustomization.yaml` — two
   FluxKustomizations owning one tree starts a prune fight.
5. **Public edge**: a `Host(sidetsamme.home.luguber.info)` rule in the OKE
   Traefik route, which also issues the TLS certificate.
6. **CI baselines**: the four rendered baselines in `.ci-baselines/` are
   regenerated with `kustomize build`, or the render check goes red.
7. **DNS**: the `*.home.luguber.info` wildcard already resolves, so no DNS
   change is needed.

## Left to the builder

- The exact CSS: colours, spacing, the look of a tapped cell.
- The wording of the buttons.
