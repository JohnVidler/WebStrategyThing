# Hub service

[← Back to the README](../README.md)

`packages/hub` is a small HTTP service, separate from the game servers, that ties them together: an index of the games on every server, plus match history and player totals. It is the place for work that must not sit in a match's tick. One hub serves any number of game servers. It keeps its history in SQLite (Node's built-in `node:sqlite`).

Game servers push to it in the background; it never calls them. If it is slow or down, matches carry on: finished matches wait in a queue (the newest 500, in memory, so a server restart loses them) and are sent when it is back.

## In the game

On a server with a hub, the Multiplayer screen lists other servers' public games beside its own, and has a **Stats** tab (leaderboard, recent matches, servers online). The browser only talks to its own game server, which asks the hub and passes the answers on (`GET /api/v1/hub/games` and `/api/v1/hub/records`, cached for 3 s and 15 s).

Joining a game on another server opens that server's page (`WST_PUBLIC_URL?room=id`), so client and server always match. Browser storage belongs to each address: a player's name, saved designs and settings do not follow them there.

A server in developer mode (`WST_DEV_TOOLS=1`) is shown as **Development Instance** in place of its address, and marked **may be unavailable** everywhere except on itself. To see all of this without a second server, use **Dev Rooms > Hub** on the Multiplayer screen.

## Running it

`npm run dev` starts it on `http://localhost:8090` and points the dev server at it. The database is `packages/hub/data/hub.db`.

With Docker, on one machine:

```sh
WST_HUB_TOKEN=change-me WST_HUB_URL=http://hub:8090 WST_PUBLIC_URL=https://game.example.com docker compose --profile hub up
```

For game servers on other machines, put a TLS proxy in front of the hub (the token is sent with every write) and give each server its own `WST_PUBLIC_URL`.

| Variable | Read by | Meaning |
|---|---|---|
| `WST_HUB_TOKEN` | both | Shared secret for writing, at least 8 characters. The hub will not start without it |
| `WST_HUB_URL` | game server | Where the hub is. Unset: the server reports nothing and shows nothing from it |
| `WST_PUBLIC_URL` | game server | The address players open to play on this server. Unset: its games are not listed elsewhere (a dev server lists itself as `localhost`) |
| `WST_INSTANCE_ID` | game server | Its name in the index (default: host name and port) |
| `WST_HUB_DB` | hub | Database file (default `./data/hub.db`) |
| `PORT`, `HOST` | hub | Where to listen (default 8090 on every address) |

## API

Under `/api/v1`. Reads are open and limited per client address (a burst of 30, then 5 a second); writes need `Authorization: Bearer <token>`. Bodies are at most 64 KB and are validated whole.

| Request | Does |
|---|---|
| `GET /health` | `{ ok: true }` |
| `GET /games` | `{ instances, games }`: every live server and its public rooms, each with the server's `url` and `dev` flag |
| `GET /players?limit=` | Leaderboard: matches, wins, time played, kills and losses (limit 1 to 100, default 20) |
| `GET /players/<name>` | One player's totals |
| `GET /matches?limit=` | Latest matches with every side |
| `PUT /instances/<id>` | Heartbeat, every 10 s; an instance silent for 45 s is dropped |
| `DELETE /instances/<id>` | Server shutting down |
| `POST /matches` | A finished match; a repeat of the same id is ignored |

Shapes are in `packages/hub/src/protocol.ts`. Add `?dev=1` to the match and player reads to include matches where developer commands were used (a dev game server does this for its own Stats tab).

## What is and is not counted

- **Names are not accounts.** Totals are by the name a player typed (ignoring case), so anyone can use any name. Placeholder names (`anon12345`, `Player 2`) are kept in match history but not totalled.
- A match is recorded when it is decided. A single-player or campaign game that is quit part way is not recorded. A player who leaves a match for good after building something is recorded as not winning.
- Single-player and campaign games appear in recent matches and totals, but their rooms are never listed.
- No player addresses or connection tokens are sent to the hub or stored.
