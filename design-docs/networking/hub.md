# Hub service

[← Back to the README](../../README.md)

`packages/hub` is a small HTTP service, separate from the game servers, that ties them together: an index of the games on every server, plus match history and player totals. It is the place for work that must not sit in a match's tick. One hub serves any number of game servers. It keeps its history in SQLite (Node's built-in `node:sqlite`).

Game servers push to it in the background; it never calls them. A server that is stopped (`SIGTERM`) sends what it has queued and takes itself out of the index. If it is slow or down, matches carry on: finished matches wait in a queue (the newest 500, in memory, so a server restart loses them) and are sent when it is back.

## In the game

On a server with a hub, the Multiplayer screen lists other servers' public games beside its own, and has a **Stats** tab (leaderboard, recent matches, servers online). The browser only talks to its own game server, which asks the hub and passes the answers on (`GET /api/v1/hub/games` and `/api/v1/hub/records`, cached for 3 s and 15 s).

Joining a game on another server opens that server's page (`WST_PUBLIC_URL?room=id`), so client and server always match. Browser storage belongs to each address: a player's name, saved designs and settings do not follow them there. Their player key does (see "Player keys").

A server in developer mode (`WST_DEV_TOOLS=1`) is shown as **Development Instance** in place of its address, and marked **may be unavailable** everywhere except on itself. To see all of this without a second server, use **Dev Rooms > Hub** on the Multiplayer screen.

## Running it

`npm run dev` starts it on `http://localhost:8090` and points the dev server at it. The database is `packages/hub/data/hub.db`.

With Docker, on one machine (after `docker network create http`; see [deployment](../engineering/deployment.md#docker)):

```sh
WST_HUB_TOKEN=change-me WST_HUB_URL=http://wst-hub:8090 WST_PUBLIC_URL=https://game.example.com docker compose --profile hub up
```

For game servers on other machines, put a TLS proxy in front of the hub (the token is sent with every write) and give each server its own `WST_PUBLIC_URL`.

| Variable | Read by | Meaning |
|---|---|---|
| `WST_HUB_TOKEN` | both | On a game server: the token it sends. On the hub: one token shared by any number of your own servers. At least 8 characters |
| `WST_HUB_SERVERS` | hub | Your servers with a token each, `eu=token,us=token`. The name is the server's `WST_INSTANCE_ID`, and a token only works for its own name, so one server can be shut out alone. The hub needs this or `WST_HUB_TOKEN`; with both, the shared token covers servers not named here |
| `WST_HUB_OUTSIDE_SERVERS` | hub | The same, for servers other people run. Their games are listed and their matches recorded, but they are never handed a player key and cannot change anyone's totals |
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
| `GET /players/<id>` | One player's totals, by the id in the leaderboard |
| `POST /players/forget` | `{ credential }`: deletes a player |
| `GET /matches?limit=` | Latest matches with every side |
| `PUT /instances/<id>` | Heartbeat, every 10 s; an instance silent for 45 s is dropped |
| `DELETE /instances/<id>` | Server shutting down |
| `POST /matches` | A finished match; a repeat of the same id is ignored |

Shapes are in `packages/hub/src/protocol.ts`. Add `?dev=1` to the match and player reads to include matches where developer commands were used (a dev game server does this for its own Stats tab).

## What is and is not counted

- **Only players who asked.** Totals go by player key, and the name shown is the last one used. Everyone else is stored as `Guest`, with no name or totals.
- Someone holding two sides of a match is a guest on both, so playing yourself earns nothing.
- A match is recorded when it is decided. A single-player or campaign game that is quit part way is not recorded. A player who leaves a match for good after building something is recorded as not winning.
- Single-player and campaign games appear in recent matches and totals, but their rooms are never listed.
- No player addresses, connection tokens or player keys are sent to the hub or stored.

## Player keys

How a player is the same player on every server and device, with no account. **Keep my stats** (in the first-visit form, or on the Player screen) makes a random 128-bit key in the browser (`client/src/playerKey.ts`). Nothing is made or stored before that, and the hub creates the player only when their first match is recorded.

- **Joining a match**: the browser sends the key in an `identify` message. The game server hashes it at once (SHA-256) and only the hash goes to the hub.
- **Another device**: the player copies the key as a 28-character code, which has a check for typing mistakes.
- **By QR code**: the Player screen shows the same key as a QR code of a link to that server's menu, with the key after the `#` as below (`client/src/qr.ts`, our own small encoder). The browser that opens it keeps the key.
- **Another server**: joining a game from the list passes the key after the `#` of the address, which browsers do not send in the request. The page takes it out of the address before anything else runs, and asks before replacing a different key. It is only passed to servers the hub marks as yours, and never from an https page to an http one.
- **What the hub stores**: a random player id, the last name used, and the key's hash in a separate table, so another way of signing in can be added later without losing totals.
- **Delete my stats** removes the player and changes their name to `Guest` in old matches. The bare hash stays, linked to nothing, so that a device still holding the key does not start a new record.

A lost key cannot be recovered. Every server a player uses sees their key, and the page itself comes from that server, so this suits servers you run yourself. Letting others host needs the sign-in described in `PLAN.md` first. Use https: on plain http the key crosses the network unprotected.

**Upgrading a hub from before player keys**: the database is converted on first start. Old matches keep their names, but the leaderboard starts empty, because totals by typed name cannot be proved to be anyone's. Update the hub and the game servers together.
