# Networking and multiplayer

## Stack

- **Authoritative server**: it runs every match and every unit program.
- **Transport**: `ws` on the server, native WebSocket in the browser. Binary frames for tick deltas, JSON text frames for control messages.
- **Protocol and codec**: `packages/engine/src/net/`.
- **Matches in worker threads**: `packages/server/src/room.ts`, `workerPool.ts`, `matchWorker.ts`.
- **Hub**: `packages/hub/`, game listing and match history across servers.

## Documents

- [server.md](server.md): authority, rooms, fog, limits, reconnecting
- [hub.md](hub.md): hub service and player keys
- [hub-and-identity.md](hub-and-identity.md): next steps and the identity design
- [PAUSE_PLAN.md](PAUSE_PLAN.md): pausing and closing idle matches (built)
- [TODO_WORKERS.md](TODO_WORKERS.md): worker threads (built)
- [Client](../ui/client.md), "Movement between ticks": prediction
- [Deployment](../engineering/deployment.md)
- [Issues](issues.md)
