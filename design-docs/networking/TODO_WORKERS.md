# TODO: run matches in worker threads

Status: **built** (written 2026-12-27, done 2026-12-28 on branch `worker-threads`). Related: `REVIEW.md` P12, "Scaling the sim" in `README.md`.

## Why

Every match, the HTTP server and all the WebSockets share one thread. A long step in one match delays every other match, and all matches share one 100 ms tick budget (`MAX_ROOMS` is 20). Engine figures already recorded (desktop, not re-measured for this plan): about 0.6 ms a tick with parked armies, 3.2 to 4.8 ms mean and 6.3 to 9.2 ms p95 in heavy combat, and about 15 ms for a power rebuild at 400 buildings a side. Twenty heavy battles would use most of a tick before fog filtering and encoding.

Workers spread matches over the cores. They do **not** make a single match any faster.

## Before starting

- [x] Fix the known spikes first (`REVIEW.md` P2 power rebuild, P3 team sight). They help with one match or many.
- [x] Measure: log per-match tick duration and lateness, and event loop delay (`perf_hooks.monitorEventLoopDelay`), in the stats line in `server.ts`.
- [x] Measure under load: a script that runs N heavy matches in one process. Record the N at which ticks start running late. `npm run load`; 2026-12-27, Apple silicon with 12 cores, one process: ticks run late at **64** matches (73.8% of ticks over 25 ms late), 48 borderline (4.8%), about 1.4 ms a tick each.
- [x] Find out how many cores the production host has: 32, of which up to 16 may be used (John, 2026-12-27).
- [x] Decide whether to go ahead: yes (John, 2026-12-27).

## Proposed shape

- **Main thread:** HTTP, the WebSockets, rate limits, rooms (id, title, creator, campaign), the hub link, traffic counts, campaign loading.
- **Workers:** a small fixed pool, each holding several `Match` objects. New rooms go to the least loaded worker. Not one worker per room: 20 rooms would mean 20 heaps.
- **Sockets stay on the main thread.** In the worker, each player gets a stand-in with `send`, `close` and `readyState`, so `Match` changes very little and the existing server tests can keep using fake sockets.

Messages, main to worker: `open` (room id and plain options), `join` (connection id, token), `message` (connection id, parsed `ClientMessage`), `leave`, `forget` (credential), `stop`.

Messages, worker to main: `send` (connection ids, payload), `close` (connection id, code, reason), `summary` (what the room lists need), `result` (finished match, for the hub), `crashed`.

## Steps

Each step should leave the server working.

- [x] Give `Match` a small socket interface in place of `ws`'s `WebSocket` (it uses `send`, `close`, `readyState` and the `OPEN` constant).
- [x] Put a room handle between `server.ts` and `Match`, with an in-process version first. `server.ts` stops reading `Match` getters and reads a summary from the handle.
- [x] Add the worker version of the handle, the worker entry file and the pool. Keep the in-process version behind a setting such as `WST_WORKERS=0`, for tests, debugging and rollback.
- [x] Handle worker failure: close that worker's players with 1011, remove its rooms, start a replacement.
- [x] A match also ends itself when its closing count runs out (`Match.close`): the worker handle must report it as it does a crash.
- [x] Shutdown: stop matches, collect any pending results, then close the hub link and end the workers.
- [x] Tests: join, play, leave and reconnect through a real worker; a crash in one worker leaves the others running; limits still hold.
- [x] Docker (built and run with podman, arm64, 2 GiB; not at 16 CPUs): build and run the image with Node 24; document the setting in `design-docs/engineering/deployment.md`.
- [x] Measure again with the same load script and record before and after in `PROGRESS.md` (2026-12-28: at 64 heavy matches one thread is late or collapses, 11 workers run clean).

## Concerns

### Code that expects an immediate answer

- `server.ts` reads `playerCount`, `inLobby`, `isOver`, `mode`, `map`, `scenario`, `capacity`, `elapsedSeconds`, `pauseReasons`, `roster()` and `empty` directly, for the menu count, room list, room description, hub heartbeat and empty-room cleanup. These become a cached `summary` from the worker, pushed on change and about once a second. Lists may be up to a second old.
- `match.join()` can refuse a player ("Match full", "Match crashed"). The refusal arrives later, so the "player connected" log and the join count must wait for the answer.
- A room that was just opened has no summary yet. The main thread must fill in the fixed fields itself, and must not treat it as empty and remove it.
- `MAX_ROOMS` and the per-address limit must be counted on the main thread, at the moment the room is requested.

### Passing data between threads

- Everything is copied unless transferred. Tick frames are the bulk of it. `encodeTick` returns a new copy each time, so a frame can be transferred, but the shared (no fog) frame goes to several players: send it **once** with a list of connection ids, because a transferred buffer cannot be used again.
- With fog, each player gets a separate frame every tick. The cost of the extra messages is unmeasured.
- `onOver` is a function and cannot be sent to a worker. It becomes the `result` message.
- Level and map data look like plain data and should copy cleanly. Check this for every option in `MatchOptions`.

### Loading TypeScript in a worker

- The server runs from source with `tsx`, with no build step. A quick check (Node 26.15.1, tsx 4.23.16, macOS) started a worker from a `.ts` file with an extensionless import. **Not checked:** Node 24 in the Docker image, the `@wst/engine` workspace package, and reload under `tsx watch`.
- `tsx` and `ws` are not pinned (`REVIEW.md` S9). Pin `tsx` first, since worker loading depends on it.

### State that is split between threads

- Each worker has its own copy of every module variable. Anything the main thread caches is not seen by workers: campaign data (`campaign.ts`), play-test levels (`devTestLevels.ts`), `traffic` counts. Pass what a match needs in `open`, and check `match.ts` and `levelMatch.ts` for reads of such caches.
- Engine scratch buffers (for example in `path.ts`, `shield.ts`, `flame.ts`) are safe: one copy per worker, and a worker runs one step at a time.
- Traffic must be counted on the main thread only, or it will be lost or counted twice.
- Dev tools are switched on by the environment; check that workers see the same value.

### Failure and overload

- A worker that dies takes all of its matches with it. That is better than today (all matches), but worse than one worker per match.
- A hung step still freezes its worker's matches. The main thread could now notice missing summaries and end the worker, which it cannot do today.
- Messages to a busy worker queue without limit. The per-connection rate limit bounds what one player can add, but not the total.
- `ws` keeps unsent data for slow clients, and the server does not check `bufferedAmount` today. Not new, but the main thread is the place to add a limit.
- A worker out of memory should end that worker only. Set `resourceLimits` and test it.

### Cost and limits

- Each worker loads its own engine and has its own heap. Measure memory per worker before choosing the pool size.
- The pool size must allow for the container's CPU limit, not just the host's cores. Check what `os.availableParallelism()` reports inside the container. Leave one core for the main thread.
- One match is still limited to one core. If a single heavy match is the problem, this does not help.
- Debugging, profiling and stack traces are more awkward across threads. The in-process setting is there for this.

### What should not change

- The client protocol.
- Determinism: a match still runs on one thread, from its seed. Do not split a single match across threads.

## How the concerns were handled

- **Immediate answers:** `Room.summary`; joins are counted on the `joined` answer; fixed fields come from `roomShape`; a new or joining room is never `empty`; both room limits are counted on the main thread.
- **Passing data:** one message per turn of the worker's event loop, frames transferred, a shared frame listed once with its connections; `onOver` became the `result` message; every campaign level is tested to play the same from a structured clone.
- **TypeScript in a worker:** `worker.mjs` registers tsx itself; works under `tsx`, `tsx watch` (restarts on worker-only files too), vitest and Node 24 in the image. `tsx` and `ws` are pinned.
- **Split state:** a match gets everything in `open` (it reads no main-thread cache); traffic is counted on the main thread on delivery; dev tools are an option, not read from the worker's environment.
- **Failure and overload:** failed, hung and out-of-memory workers are replaced; messages for a far-behind worker are dropped; `WST_MAX_UNSENT_BYTES` limits unsent data; `resourceLimits` set and tested.
- **Cost:** memory measured (PROGRESS.md); `availableParallelism` honours `--cpus`; one match is still one core.

## Alternatives

- **Do nothing** beyond the spike fixes, if only a few matches run at once.
- **Child processes:** better isolation, but more memory and frames must be copied between processes.
- **Several server instances** (the hub already lists more than one): no code changes to matches, but each needs its own address or a proxy that sends a room to the instance that holds it.

## Open questions

- [x] How many matches at once should one server support? About 20 now, scaling gracefully beyond (John, 2026-12-27).
- [x] What hardware does production run on? 32 cores, up to 16 for this (John, 2026-12-27).
- [x] Is a crash that ends a group of matches acceptable? Yes (John, 2026-12-27): accept it and work on not crashing. No per-match isolation.
