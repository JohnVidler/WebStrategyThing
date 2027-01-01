# Deployment

[← Back to the README](../../README.md)

## Running locally

Requires Node 24+ (see `.nvmrc`) and npm 11.

```sh
npm install
npm run dev        # client on http://localhost:5173; /api/v1/* proxies to the server on port 8080
npm test           # engine + client tests (VM, pathing, energy, construction, orders, buttons, fog, sandbox,
                   # design files, docs, diff, sparklines, turrets)
npm run typecheck
```

## Docker

Requires Docker with Compose.

The shipped `docker-compose.yml` is for running behind a reverse proxy, and publishes no ports. It expects an existing Docker network called `http`, shared with the proxy:

```sh
docker network create http   # once, if the proxy's setup has not already made it
docker compose up -d
```

In the proxy (e.g. nginx-proxy-manager), forward your host name over `http` to `wst-client`, port 80, with WebSocket support on. The containers talk to each other on a second network, `internal`, which has no route out. The server also joins `http` so that it can reach a hub elsewhere.

To run it without a proxy, on a local port:

```sh
docker network create http   # once
docker compose -f docker-compose.yml -f docker-compose.local.yml up
```

By default, Compose pulls the latest client and server images from GHCR. Add `--build` to build both targets from the current checkout instead; the image has no `.git`, so pass the version shown on the main menu with `GIT_HASH=$(git rev-parse --short HEAD) GIT_BRANCH=$(git rev-parse --abbrev-ref HEAD) GIT_TAG=$(git describe --tags --exact-match --match 'v*' 2>/dev/null) docker compose -f docker-compose.yml -f docker-compose.local.yml up --build` (the published images get it from the CI workflow; without it the menu shows `unknown`). When `GIT_TAG` is set, the menu shows the tag and branch in place of the branch and hash. Set `IMAGE_TAG` to pull another published tag. With the local file, open `http://localhost:8081`. The client's Nginx forwards `/api/v1/*` to the private game server, including WebSocket upgrades at `/api/v1/ws`. The room-list endpoint is `/api/v1/rooms`. Set `CLIENT_PORT` to change the local published port. The client derives HTTP and WebSocket endpoints from the current origin, using `wss` on HTTPS. Set `VITE_SERVER_URL` only when the WebSocket endpoint is hosted elsewhere; it must include `/api/v1/ws`. Set `FOG=off` to disable fog of war. 

**Behind another proxy (e.g. nginx-proxy-manager):** the server limits sockets (30) and open rooms (5) per client address, so it needs the real address, not the proxy's. The client container's Nginx takes it from `X-Forwarded-For` (skipping private addresses, `set_real_ip_from` in `docker/nginx.conf`) and passes it on as `X-Real-IP`; the server trusts that header only when the connection comes from a private address. Make sure the outer proxy sends `X-Forwarded-For` (nginx-proxy-manager does), and if it sits behind a CDN, configure the real-IP header there too. If addresses still all look the same, raise or turn off the limits with `WST_MAX_SOCKETS_PER_ADDRESS` and `WST_MAX_ROOMS_PER_ADDRESS` (`0` = no limit; Compose passes both through).

### Match workers and capacity

Matches run in a pool of worker threads, so a long tick in one match does not delay the matches in other threads. The main thread keeps HTTP, the WebSockets, rate limits, the room lists and the hub link. One match still runs on one core: this spreads matches out, it does not make a single match faster.

The pool keeps two threads ready, adds one whenever every thread already holds two matches, up to the maximum, and stops a thread that has been idle for a minute. The maximum is one less than the CPUs available (leaving one for the main thread) and never more than 15, so no more than 16 threads in all. With one CPU, matches run on the main thread. `os.availableParallelism()` is what is counted, and it honours a container's CPU limit (checked with Node 24 and `--cpus`: 2.5 counts as 2).

| Setting | Default | Meaning |
|---|---|---|
| `WST_WORKERS` | CPUs - 1, at most 15 | Most worker threads; `0` runs every match on the main thread (for debugging, profiling or rolling back) |
| `WST_WORKER_MEMORY_MB` | 512 | JavaScript heap limit of each worker (at least 64). A worker that runs out is ended on its own. Unit data is in typed arrays, which this does not count |
| `WST_MAX_ROOMS` | 20 | Rooms at once, 1 to 1000 |
| `WST_BUSY_LOAD` | 0.75 | No new room on a thread that has been busy more than this share of the time over the last few seconds (`0` turns it off). The player is told "The server is busy"; running matches are left alone |
| `WST_MAX_UNSENT_BYTES` | 8388608 | A client with more than this waiting to be sent is disconnected (it reconnects and is sent the state afresh). `0` turns it off |
| `WST_SERVER_CPUS` | 0 (no limit) | Compose only: the server container's CPU limit (`cpus`) |

**Production (32 cores, up to 16 for the game):** set `WST_SERVER_CPUS=16` and leave `WST_WORKERS` unset, which gives at most 15 workers. About 20 matches fit the default `WST_MAX_ROOMS` with room to spare. Neither the 16-CPU setting nor an x86-64 host has been tested.

**Memory** (measured on macOS, arm64): about 60 MB for the server itself, 45 MB for each idle worker, 20 matches just started about 800 MB in 11 workers (225 MB on one thread), and 20 heavy battles about 1.1 GB. Allow 2 GB for about 20 matches; the heap limit allows each worker 512 MB at worst.

**If a worker fails** (an error nothing caught, out of memory, or silent for 10 s), the players in its matches are disconnected with code 1011, those rooms are removed and a new worker takes its place; the other matches carry on. Repeated failures make the replacements wait longer (up to 30 s). If no worker can start at all, matches run on the main thread and the log says so. Results not yet handed to the main thread are lost with the worker.

**Stopping:** on `SIGTERM` or `SIGINT` the server stops the matches, takes what results they hold, sends them to the hub and leaves its list, then exits (within 8 s).

### Background music

Music lives under `assets/` (see "Sound effects" below for the `core` and `licensed` layout, which music shares): `assets/<core|licensed>/music/` each hold a `music_manifest.json` and their audio files. The Kevin MacLeod and Scott Buckley tracks (CC BY 4.0) are in `core`; `licensed/music` is currently empty (the Pixabay tracks were removed on 2026-12-24 over their licence). Outside Docker the server reads `./assets` in the project root, or `ASSETS_DIR`; `MUSIC_DIR` names a single folder instead. Each manifest entry's `tags` pick when it plays: `menu` (main menu), `idle` (in a match) `combat` (while anything in view is losing health, plus 15 s) and `credits` (only while the Credits screen is open; other screens never pick these tracks). When a track ends another is chosen at random from the current tag. The server lists tracks at `/api/v1/music` and streams them from `/api/v1/music/<file>`; with no folder there is simply no music.

```sh
docker compose down
```

The `Publish Docker images` GitHub Action runs tests and typechecking on pull requests and pushes to `main`, and publishes the Dockerfile's targets to GHCR only for `v*` tags (or a manual run). The images are `ghcr.io/johnvidler/webstrategything-client`, `-server` and `-hub`; each gets tag (or, for a manual run, branch) and short-SHA tags, and `latest` is updated by `v*` tags. The client and server images must run on the same Docker network so the client Nginx proxy can reach the server at `wst-server:8080`.

### Sound effects

Audio lives under `assets/`, in two tiers, each with `sound/` and `music/` subfolders holding a manifest and audio files (`sound_manifest.json`, `music_manifest.json`). The server reads both tiers and serves everything they list (set `ASSETS_DIR` to move the root, or `SOUND_DIR` / `MUSIC_DIR` to use a single folder). Sound files may be in subfolders: the manifest's `filename` is the path inside the sound folder (with or without a leading `sound/`), so copy or mount the folder with its whole tree. Music is flat.

- `assets/core/`: redistributable files (CC0, or CC BY 4.0 with the credit the manifests carry). Committed whole, copied into the server image, and the home of the sound tag entries (the first folder to define a tag wins).
- `assets/licensed/`: files whose licence forbids redistribution (the Pixabay licence). Only the manifests are committed; the audio is ignored by git and not in the image. Compose mounts the folder read-only at `/app/assets/licensed` (set `LICENSED_ASSETS_PATH` to use another).

`assets.lock.json` lists every file the manifests name with its tier, source page, licence, size and SHA-256. Run `npm run assets:check` to see what is missing, `npm run assets:fetch` to download files that have a `download` URL (it verifies the hash and only warns on failure), and `npm run assets:lock` after editing a manifest or adding files. Files with no `download` URL must be fetched by hand from their page into the folder; the server skips entries whose file is missing. To add a file that is CC0 or CC BY, put it and its manifest entry under `assets/core`; anything else goes under `assets/licensed`, and `npm run assets:lock` then records it. A test fails if git tracks audio that is not under `assets/core` and listed under a redistributable licence. The manifest is an array of sound-file entries (`filename`, `name`, `author`, `license`, `url`, `tags`, optional `volume` (a number, or `{ "min", "max" }` for a random level per play), `pitchVariance`, `loop`) and tag entries (`{ "tag": "ui.click", "use": [] }`, optionally `use`, `only`, `cooldownMs`, `maxVoices`, `positional`). Every event the game can raise already has a tag entry that plays nothing: add a sound entry carrying the tag, or point a tag at another with `use`. See [SOUND_EVENTS.md](../audio/sfx/SOUND_EVENTS.md).
