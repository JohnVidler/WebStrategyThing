# Code review: open actions

Compacted 2026-10-27. The reviews of 2026-10-18 and 2026-10-24 (security pass S1 to S17, engine and flow pass, correctness, performance and architecture passes) are in git with all their reproductions and fix notes: `git show b449816:REVIEW.md`. Tick an item when fixed and log it in `PROGRESS.md`.

## Done (for reference, nothing to do)

S1 to S3 server crashes, S4 budgets and rate limits, S5 class cap, S6 HTML escaping (with `client/test/html.test.ts`); stored-program nesting and stack depth, Visitor chains on entity 0, orders lost to a full event queue, Button hotkeys on the server compile path; path planning floods and group-order stalls; capped power bridges, bridge cap on total flow, `lastHp` leaks, resign state, lobby `loadDesigns`, pause-panel invite link, `powerSystem` per-tick bucketing, Pixi text pooling, menu spark timer; power topology moved to `power.ts` and precomputed; `forfeit`/`leave` messages and one shared message allowlist; `removeForces`; UI handlers moved into `UiActions`. "Parallel antenna bridges lose capacity" was closed as not a bug (links form a spanning forest). The power transmission floor bug was fixed 2026-12-25 (test in `power-balance.test.ts`).

## Open actions

### Performance hot spots in heavy combat (review 2026-12-25)
Ranked by least change for most gain. Engine numbers are from the `perf-combat` battle (2 x 200 mixed units, 40 towers a side) run the way `Match.tick` runs, **with placement vision on as in every fogged match** (the test leaves it off), CPU-profiled in Node; client items are from reading the code and the browser profile in `PROGRESS.md` (Combat performance). Not hot: bandwidth (3.3 KB per client per tick mean, 5.6 KB peak), `encodeTick`, sound (capped per tag).
- [x] **P1 Interpolate from where the unit is drawn** (done 2026-12-27 as movement prediction, `client/src/prediction.ts`) (`renderer.ts` `sync`): the interpolation origin is reset to last tick's target, so a tick that arrives early snaps every moving thing forward and a late one freezes it. That shows only with real network jitter or a late server tick, which fits "smooth locally, hitches in production". Set `prev` to the drawn position at the current `alpha`. Few lines. Follow-up: a one-tick playout buffer for late ticks.
- [x] **P2 Power rebuild** (`rebuildNetworks`, `powerLinks`): all-pairs over every building of every owner, and `powerLinks` runs twice per rebuild. Measured 1.7 / 6.1 / 15.4 ms at 100 / 200 / 400 buildings a side. It runs on every building death, site placement or completion and every module broken or mended on a building, so every tick while a big base is under fire. Compute links once, pair only same-owner nodes, and mark dirty only when footprint, link range, link throughput or steam can change. Done 2026-12-27: links once, same-owner pairs, no rebuild when nothing it reads changed.
- [x] **P3 One team sight per tick**: `exploreSystem` repeats, every other tick, the same team shadowcast the server's `visibleTo` does after the step (1.46 ms per team per pass; with it on, step mean 3.2 to 4.8 ms, p95 6.3 to 9.2). `spotTarget` (`lob.ts`) runs a full team shadowcast for each artillery shot attempt (1.1 ms each), as do `canSeeTile` and the director's `checkPois`. Keep one stamped tile set per team per tick on `Simulation` and reuse it in all of them and in `Match.visibleTo`. Done 2026-12-27 (`TeamSight`: rescanned only when viewers, terrain or smoke differ).
- [ ] **P4 Cap and cull effects**: Death-event blasts skip `MAX_EXPLOSIONS` (every other blast source checks it), and blasts, shots, sparks, shrapnel, missiles and shells are drawn and re-tessellated off screen (only flames and health bars are culled).
- [x] **P5 Cone trig in fog** (`vision.ts` `inWedge`, `mark`): atan2, sin, cos, atan2 and sqrt per tile of every weapon or light cone, 7% of all CPU time in the battle (self). Precompute the heading's sin and cos once per viewer and use one atan2 of cross and dot. Runs on the server, the explore pass and the client. Keep `vision-cache.test.ts` passing. Done 2026-12-27.
- [ ] **P6 Side panel every tick** (`ui.ts` `renderResources`, `renderActions`): `innerHTML` is rewritten each tick with sparklines that sum 150 samples per selected unit per metric, and every action button's title is rewritten. Skip unchanged HTML, recompute on history sample ticks only (or 2 to 4 Hz).
- [ ] **P7 Textures made mid-fight** (`renderer.ts` `texture`): unit, gait, turret, heap and debris textures are made by `generateTexture` the first time they are needed, so an enemy army coming into view or the first deaths of each kind make a burst of them in one frame. Make them when `blueprints` arrives, spread over idle frames.
- [ ] **P8 Per-frame allocation** (S13): `screenOf` returns a new object per call (several per sprite per frame), effect lists are rebuilt with `filter` every frame, `drawOverlay` builds two string-keyed `Map`s for power flow every frame. Steady garbage means minor GCs and the odd long pause.
- [x] **P9 Tick frames are lumped**: `applyTick`, `updateVision` (a full shadowcast and two whole-map passes on the main thread), the fog upload, `sync`, sounds and the panel all land in the frame that receives the tick. Move vision and fog to the next frame, or to a worker. Done 2026-12-27: sight and fog move to the next frame (no worker).
- [x] **P10 `powerSystem` per tick**: 5.7% of the battle's CPU time with two bases; fresh arrays and closures per network per tick. Reuse buffers. Done 2026-12-27.
- [ ] **P11 Script VM**: `scriptSystem` 13%, `runFlow` 9% of the battle's CPU time. The "Script-system hot paths" items under Engine now have a profile behind them.
- [x] **P12 One thread for every match** (2026-12-28): matches run in a pool of worker threads ([server.md](../networking/server.md), "Threads"). A late match loop still runs up to 4 ticks back to back, sent as a burst.

### Security and web hardening
- [ ] **S7** Add a Content-Security-Policy (test in a browser) and tighten the open CORS header on the room list. nginx already sends `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`.
- [ ] **S8** The reconnect token is in the WebSocket URL (low: 128 random bits, usable only in the 60 s grace). Send it as a first message or keep it out of access logs.
- [x] **S9** (2026-12-28) Pin `tsx` and `ws` in the server package. (`@wst/engine: "*"` is the normal workspace link, not a problem.)
- [ ] **S10** Per-job permissions in the GitHub workflows.
- [ ] **S11** One name rule (`cleanName`) for players and classes.
- [ ] **S12** A short cache on the sound/music manifests.

### Consistency (S13 to S17)
- [ ] **S13** Per-frame allocations in `renderer.ts`.
- [ ] **S14** Health is tracked twice on the client (`lastHp` and `Health.hp`): goes away with `SimEvent.Damage` below.
- [ ] **S15** `esc()` is copied into ten files: one shared `client/src/util/html.ts` that also escapes `'`.
- [ ] **S16** Dead CPU-profile code (`requestCpuProfile`, `cpuLines`, `state.cpuProfiles`): show it in Dev Options or delete it.
- [ ] **S17** `Math.random` is used for the start corner; use the simulation `Rng` for determinism.

### Engine
- [ ] **Script-system hot paths** (small, per unit per tick; parked until a profile shows it matters, median tick is ~0.5 ms at 256 a side): cache `resolveSweep` per (handler, stats); resolve `configInt`/`configInts` once onto `CompiledHandler`; per-event filter functions instead of a closure per `raise`; `sensorSweep` allocation for `limit: 1, sort: NEAREST` (use `spatial.nearest`).
- [ ] **Path planning**: one shared search per command batch; build `freeMoveTile`'s taken set once per batch (22 ms to issue 256 orders).
- [ ] **Side tables** not reset when an index is reused: `chargeFlow` (cosmetic; `repairCarry` and `radarReady` are done). Clear in `destroyEntity` / `addCommon`.
- [ ] Add a comment on `SpatialGrid.rebuild` that the grid is rebuilt once at the start of `step()` (new units and missiles are missing until next tick; destroyed indices linger, callbacks check `has`).

### Server: match lifecycle (needs a design decision)
- [ ] Replace the `started`/`over` and `defeated`/`spectating`/`hadForces`/`away` booleans in `match.ts` with an explicit `phase: 'lobby' | 'running' | 'over'` and per-player `status: 'playing' | 'defeated' | 'spectating'`, with named transitions (`startMatch`, `defeat`, `spectate`). `messageAllowed` already centralises what a client may send.
- [ ] Detect natural elimination every running tick (a `defeat(player)` check) instead of inside `reportScoreboard` (every 5 ticks, not while paused); the scoreboard should only report.
- [ ] A "designs synced" marker from the server after `blueprints` and `program` messages (or programs inside `blueprints`), so `DesignStore` autosave cannot save too early; then drop the `programsLoaded` guess and the silent empty-program restore.

### Client
- [ ] **`SimEvent.Damage`** (victim, amount, visibility-filtered like Shot/Death/Pulse) replaces damage numbers inferred from `Health.hp` deltas, and removes the `lastHp` map. Needs an engine event, codec change and a play-test of damage numbers.
- [ ] One per-entity renderer record created in `ensureSprite` and destroyed in a single `removeEntity(e)` path (today `lastHp`, `blastRadius` and `powerLabels` are separate maps, cleaned up together but not unified).
- [ ] Per-bridge flow (`bridgeFlow` from `powerSystem`) in `NetworkInfo` so the link animation shows caps and saturation; today a capped bridge looks as busy as an uncapped one. Check by eye.
- [ ] Move `showPowerLabels` off `ClientState` (a small `ViewState` or a renderer setter). Low priority.
- [ ] `POWER_GOOD`/`POWER_BAD` in `renderer.ts` copy the `--good`/`--bad` CSS values by hand: read them from CSS or share one source.
