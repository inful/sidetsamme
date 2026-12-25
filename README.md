# Sidetsamme

A scorekeeper for the "Si det samme" party game. One scorekeeper taps the
points onto a grid of players and rounds; the totals update live and the
game survives a reload.

The app lives at <https://sidetsamme.home.luguber.info>.

## How it is used

"Si det samme" is played around a table. Someone reads a sentence from a
card, everyone picks the answer they think the others will pick, and then
all answer out loud at the same time. Everyone who gave the same answer as
you scores a point for it, so three players who matched score 2 points
each. The reader changes after each card.

The scorekeeper adds the players, and after each sentence taps a point onto
each player who matched somebody else — one tap per other player who gave
the same answer. A tap on the same box adds another point, a long press
clears it, and Undo takes back the last change.

The app keeps the points, not the answers: the game rules stay with the
players.

## Running it locally

```sh
go run .
```

Then open <http://localhost:8080>. The web app is embedded in the binary,
so that single file is all there is. The game lives in the browser's
`localStorage`, so the server keeps nothing.

| Flag    | Default | What it does                     |
| ------- | ------- | -------------------------------- |
| `-addr` | `:8080` | address to listen on             |

## Tests

```sh
go test ./...            # the server
node --test test/*.test.mjs   # the game state
```

## Releasing

Tag the merged commit on `main` and push the tag:

```sh
git tag -a v0.1.0 -m "v0.1.0"
git push origin v0.1.0
```

The release workflow builds the image for `linux/amd64` and `linux/arm64`
and publishes it as `ghcr.io/inful/sidetsamme:v0.1.0`. The cluster picks
up new tags on its own — see the manifests in the `turing-flux` repository
under `infrastructure/controllers/sidetsamme/`.
