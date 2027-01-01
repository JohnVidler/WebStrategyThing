# Unit programs (flowcode)

_Moved from `PLAN.md` on 2027-01-01._

## flowcode: how it works (done)

Event-driven visual and textual programming, merged into `main` and fully replacing the old polling text language (last commit with it: `8d2f1d5`).

- **One model, two views.** The canonical Flow IR (JSON, `format: wst-flow`) is shown as a node graph (Rete.js + Lit, `client/src/flow/`) or as TypeScript-subset text (Lezer parser, deterministic printer). Both edit one `FlowDocument`; invalid text freezes the graph with a banner. View-only data (positions, loose pieces) lives in `views`, stripped before upload. Stored in the existing `source` fields (`LIMITS.sourceLength` 32000).
- **Events are the only entry points** (`Spawned`, `Idle`, `Every`, `Timer`, `Order`, `Arrived`, `Damaged`, `Detected`, `Visitor`, `Button`, `EnergyLow/Full`, `Message`, own events). Configuration (sensor `watch/range/interval/sort/limit`, filters, button label/key) lives on the event block and is checked against hardware limits; runtime settings are `config.*` nodes. An event with no handler costs nothing.
- **Cost model**: 1 cycle per node executed plus the API call cost, 1 per arc; literals cost memory (distinct values), not cycles. Handlers suspend between statements when a tick's cycles run out (a statement may overdraw and repay); a hard per-handler cap faults and reboots the unit. Everything is in `flow/cost.ts`.
- **Engine** (`engine/src/flow/`): `ir`, `events`, `nodes`, `text`, `check`, `compile` (flat instruction list with jumps), `run` (resumable interpreter, struct-of-arrays state), `blocks`. Reactive units are skipped by a flag check. The 1024-unit benchmark runs a tick in about 1.3 ms.
- **Phase 2**: durable activities (`goTo`, `approach`, `harvest`, `dock`, `take`, `build`, `repair`, `charge`, `supply`, `engage`) run in the engine and report outcomes as continuations (outcome pins in the graph), so busy units cost no CPU; `Order { urgent }` policy and `nextOrder`; custom events with `emit`/`on(Name)`; built-in blocks (TakeOrders, RechargeWhenLow, ReviveFlatUnits, HarvestLoop, BuildJobs, RepairJobs, MaintainNearby, EngageEnemies, Resupply, RallyPoint, DispatchHarvesters, StorageController, RadarPing) that `Expand` into plain event blocks. Every starter class is blocks only and none uses `Idle` (a test enforces it).
- **Decisions still standing**: `Detected` reports what is in range on each sweep (a `fresh` option may come later); source options are fixed at upload (runtime override deferred); `rest(n)` exists as `config.rest`; event parameter names avoid API names (`Order(type, tx, ty, target)`); a variable may not reuse a built-in name.


## Lists and chains: follow-ups (added 2026-10-29)

Done: find calls, chains and the harvester rewrite (see `PROGRESS.md`). Open: (1) graph editing of chains (steps are text-only in the graph today: add step nodes or an inspector); (2) lists you can keep in a variable (needs a bounded per-unit list heap; today a list lives only inside a chain so the VM needs no per-unit memory); (3) more sources (`findUnits(kind)`, `findHarvesters()`) and per-thing queries once a program needs them; (4) the player-like AI (`ai.ts` `assignHarvesters`) could use the same depot/field choice; (5) the other starter blocks (`BuildJobs`, `RepairJobs`, `MaintainNearby`) still use `nearestSite()` / `nearestDamaged()` and could spread builders over sites with `findSites().minBy(s => dist(s) + 8 * crowd(s, 2))`; (6) harvesters whose silos are all full could say so with `notify`.

