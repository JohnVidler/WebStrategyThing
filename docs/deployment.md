# Deployment

[← Back to the README](../README.md)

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

```sh
docker compose up
```

By default, Compose pulls the latest client and server images from GHCR. Use `docker compose up --build` to build both targets from the current checkout instead; the image has no `.git`, so pass the version shown on the main menu with `GIT_HASH=$(git rev-parse --short HEAD) GIT_BRANCH=$(git rev-parse --abbrev-ref HEAD) docker compose up --build` (the published images get it from the CI workflow; without it the menu shows `unknown`). Set `IMAGE_TAG` to pull another published tag. Open `http://localhost:8081`. Compose publishes only the client port; its Nginx forwards `/api/v1/*` to the private game server, including WebSocket upgrades at `/api/v1/ws`. The room-list endpoint is `/api/v1/rooms`. For `nginx-proxy`, route the host to the client container on port 80. Set `CLIENT_PORT` to change the local published port. The client derives HTTP and WebSocket endpoints from the current origin, using `wss` on HTTPS. Set `VITE_SERVER_URL` only when the WebSocket endpoint is hosted elsewhere; it must include `/api/v1/ws`. Set `FOG=off` to disable fog of war. 

**Behind another proxy (e.g. nginx-proxy-manager):** the server limits sockets (30) and open rooms (5) per client address, so it needs the real address, not the proxy's. The client container's Nginx takes it from `X-Forwarded-For` (skipping private addresses, `set_real_ip_from` in `docker/nginx.conf`) and passes it on as `X-Real-IP`; the server trusts that header only when the connection comes from a private address. Make sure the outer proxy sends `X-Forwarded-For` (nginx-proxy-manager does), and if it sits behind a CDN, configure the real-IP header there too. If addresses still all look the same, raise or turn off the limits with `WST_MAX_SOCKETS_PER_ADDRESS` and `WST_MAX_ROOMS_PER_ADDRESS` (`0` = no limit; Compose passes both through).

### Background music

Music lives under `assets/` (see "Sound effects" below for the `core` and `licensed` layout, which music shares): `assets/<core|licensed>/music/` each hold a `music_manifest.json` and their audio files. The Kevin MacLeod and Scott Buckley tracks (CC BY 4.0) are in `core`; `licensed/music` is currently empty (the Pixabay tracks were removed on 2026-12-24 over their licence). Outside Docker the server reads `./assets` in the project root, or `ASSETS_DIR`; `MUSIC_DIR` names a single folder instead. Each manifest entry's `tags` pick when it plays: `menu` (main menu), `idle` (in a match) `combat` (while anything in view is losing health, plus 15 s) and `credits` (only while the Credits screen is open; other screens never pick these tracks). When a track ends another is chosen at random from the current tag. The server lists tracks at `/api/v1/music` and streams them from `/api/v1/music/<file>`; with no folder there is simply no music.

```sh
docker compose down
```

The `Publish Docker images` GitHub Action runs tests and typechecking on pull requests, then publishes the Dockerfile's two targets to GHCR on pushes to `main` and `v*` tags. The images are `ghcr.io/johnvidler/webstrategything-client` and `ghcr.io/johnvidler/webstrategything-server`; each gets branch/tag and short-SHA tags, and `latest` is updated from the default branch. The client and server images must run on the same Docker network so the client Nginx proxy can reach the server at `server:8080`.

### Sound effects

Audio lives under `assets/`, in two tiers, each with `sound/` and `music/` subfolders holding a manifest and audio files (`sound_manifest.json`, `music_manifest.json`). The server reads both tiers and serves everything they list (set `ASSETS_DIR` to move the root, or `SOUND_DIR` / `MUSIC_DIR` to use a single folder). Sound files may be in subfolders: the manifest's `filename` is the path inside the sound folder (with or without a leading `sound/`), so copy or mount the folder with its whole tree. Music is flat.

- `assets/core/`: redistributable files (CC0, or CC BY 4.0 with the credit the manifests carry). Committed whole, copied into the server image, and the home of the sound tag entries (the first folder to define a tag wins).
- `assets/licensed/`: files whose licence forbids redistribution (the Pixabay licence). Only the manifests are committed; the audio is ignored by git and not in the image. Compose mounts the folder read-only at `/app/assets/licensed` (set `LICENSED_ASSETS_PATH` to use another).

`assets.lock.json` lists every file the manifests name with its tier, source page, licence, size and SHA-256. Run `npm run assets:check` to see what is missing, `npm run assets:fetch` to download files that have a `download` URL (it verifies the hash and only warns on failure), and `npm run assets:lock` after editing a manifest or adding files. Files with no `download` URL must be fetched by hand from their page into the folder; the server skips entries whose file is missing. To add a file that is CC0 or CC BY, put it and its manifest entry under `assets/core`; anything else goes under `assets/licensed`, and `npm run assets:lock` then records it. A test fails if git tracks audio that is not under `assets/core` and listed under a redistributable licence. The manifest is an array of sound-file entries (`filename`, `name`, `author`, `license`, `url`, `tags`, optional `volume` (a number, or `{ "min", "max" }` for a random level per play), `pitchVariance`, `loop`) and tag entries (`{ "tag": "ui.click", "use": [] }`, optionally `use`, `only`, `cooldownMs`, `maxVoices`, `positional`). Every event the game can raise already has a tag entry that plays nothing: add a sound entry carrying the tag, or point a tag at another with `use`. See [SOUND_EVENTS.md](../SOUND_EVENTS.md).
