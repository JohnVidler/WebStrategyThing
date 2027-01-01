# Networking and multiplayer

## Executive summary

The server runs every match and every unit program. Browsers send orders and draw what the server tells them, ten times a second. A separate, optional service called the hub links several servers, with a shared game list, match history and leaderboard.

**Key points**

- Each player is sent only what their side can see, so hidden units cannot be found by cheating.
- Matches are spread over worker threads, so a slow match does not hold up those in other threads.
- A dropped player has 60 seconds to come back, or 10 minutes if the game was paused.
- The browser smooths over late updates by guessing movement for at most two ticks. This affects drawing only.
- If the hub is down, matches carry on, and finished results wait to be sent.

**Decisions**

- **The server is the authority.** Opponents never receive your programs, and editing the client gains nothing.
- **Matches are deterministic**: a seed and a command log reproduce a match exactly.
- **One match stays on one thread** (accepted 2026-12-27). Workers spread matches out; they do not speed up a single match.
- **Abandoned games close.** A decided match closes after 5 minutes, a paused one after 30 minutes without activity. Saving a game for another day was left out on purpose.
- **Players are identified by an optional random key** (2026-12-26), and only its hash reaches the hub. Browser fingerprints, email and logins from other companies were ruled out.
- **All servers are our own for now.** The plan for passkeys and signed passes is kept for the day others host servers (2027-01-01).

**Open**

- Carry a player's name and designs between servers.
- Security leftovers: a Content-Security-Policy, and the reconnect token in the address.
- Clearer match states in the server code.

## Stack

- **Authoritative server**: it runs every match and every unit program.
- **Transport**: `ws` on the server, native WebSocket in the browser. Binary frames for tick deltas, JSON text frames for control messages.
- **Protocol and codec**: `packages/engine/src/net/`.
- **Matches in worker threads**: `packages/server/src/room.ts`, `workerPool.ts`, `matchWorker.ts`.
- **Hub**: `packages/hub/`, game listing and match history across servers.

## Documents

- [server.md](server.md): authority, rooms, fog, limits, reconnecting, pausing, worker threads
- [hub.md](hub.md): hub service and player keys
- [hub-and-identity.md](hub-and-identity.md): next steps and the identity design
- [Client](../ui/client.md), "Movement between ticks": prediction
- [Deployment](../engineering/deployment.md)
- [Issues](issues.md)
