# Plan

Planned work and decisions. Compacted 2026-10-27: finished milestones are summarised and the open work is listed first. The full earlier text (flowcode design sections 1 to 14, milestone tables, as-built notes) is in git: `git show b449816:PLAN.md`.

## Open work, in rough priority order

- **Computer players drop in too** (added 2026-11-07): humans start with a pod drop (`engine/src/game/drop.ts`) but `setUpAi`, the sandbox and the scenario tests still use the full `setUpPlayer` base. Teaching `AiPlayer` to build up from an HQ, Builder and one battery pack (and the horde/campaign setups to use `scheduleDrop` where the story wants it) would make the start fair.

1. **Playtest phases P1 to P4** (below): simpler UI, unit identification, combat balance, a purpose for the designer. P1 first, then P3 and P2, then P4 (needs P3).
2. **Power bug (FIXED 2026-12-25, see `PROGRESS.md`; the rest of this item is the history).** `powerSystem` (`systems.ts`) floors each generator's output a second time when transmission loss is applied (`gen[i] = Math.floor(gen[i] * efficiency)`). Any link gap makes efficiency just under 1, so a generator making 2 to 3 per tick loses 1 (two wind turbines one tile apart make about half). Expected failure in `engine/test/known-bugs.test.ts`. Fix: apply the efficiency to the exact total before the carry/floor step. It raises generation on every map with gapped links, so recheck the energy balance of starter bases and bots.
3. **Big-unit balance (decision needed).** Super-heavy and colossus cost x6.25 and x15.6 (`SIZE_COST_FACTOR`, `rules.ts`) but are no stronger, so per matter they lose to many cheap units. Buff hp/damage, shorten build time, or leave as expensive status units; then retune the Colossus-vs-scouts test in `tiers.test.ts`. Part of P3.
4. **Security and consistency leftovers** (details in `REVIEW.md`): S7 a Content-Security-Policy and CORS on the room list; S8 reconnect token out of the URL; S9 pin `tsx`/`ws`; S10 workflow permissions; S11 one name rule; S12 manifest cache; S13 to S17 consistency. Open question: add a process-level `uncaughtException` handler? Prefer fixing causes and keeping per-match isolation (`Match.crash`).
5. **Engine follow-ups**: one shared path search per command batch and `freeMoveTile`'s taken set once per batch (22 ms to issue 256 orders); script-system hot-path allocations (parked: median tick ~0.5 ms, revisit only with a profile); the player-like AI (`ai.ts`) fields light and medium units, missiles and flak but not heavy or super-heavy tiers or legs, and uses neither `config.aim` nor repair drones: teach it those and long-march energy (see `PROGRESS.md`); difficulty levels exist (`difficulty.ts`, 2026-10-30) with pickers on every mode that has bots; unit-cap weight per tier if micro swarms hurt.
5a. **Shield follow-ups** (see `PROGRESS.md`, 2026-10-29): pathfinding that plans round an enemy shield instead of waiting at it (the arc is a dynamic wall: needs a per-tick obstacle test in `findPath`, or a re-plan when a unit is blocked); bots and the player-like AI do not field shields or use `config.shieldAngle`; a missile's splash just outside the arc still hurts; maybe a second, heavier emitter tier (bigger arc and radius, `minSize` 3) and an "overload" the player can trigger; tesla and flak ignore shields by design (revisit if a counter is wanted).
6. **Module damage follow-ups**: starter programs and bots do not use `config.aim` or `brokenOf` yet; integrity numbers (25 + 6 per mass, legs 12/30/100) are a first guess; only the broken bit is networked; a broken factory or silo should be clear in the UI; flying units ignore height by design.
7. **Art follow-ups**: spinning helicopter rotors, scrolling tracks, role hints on the hull, turrets that track a lock before the first shot (needs a `Lock` event or the target networked), a broken-module look, antenna/sensor/CPU/wind glyphs and shaped buildings that do not yet grow with modules (the 2026-10-28 module pass covered batteries, factories, solar, silos, chargers), a browser check of the 2026-10-28 night lighting, crystal deposits and spark effects (see `TODO.md`), sounds for `Break` and `Harvest`, height shown only as shading plus a cliff rim.
8. **Sound**: audio for the silent tags (`SOUND_EVENTS.md`; the hooks are in), a sound for the missile burst; give any new combat/explosion tag `cooldownMs`/`maxVoices`; a global voice cap (~32) only if big fights still sound muddy; first-play drops (await decode for important tags); a `play()` test needs an `AudioContext` stub.
9. **Menus**: push the room list over the presence socket instead of polling every 3 s (keep keyed rows); migrate the designer tabs and Code tab view switch to `.glass-tabs` if the look works; remove or relocate dead CPU-profile code (`requestCpuProfile`, `cpuLines`); dev styles ship inert in production CSS; server dev code ships unreachable in the image (only worth removing with a server build step); a server-side "fake player" for Dev Rooms; Reduce motion is not yet honoured by the in-game renderer (screen shake, particles, build sparks); credits roll could get a skip-to-top.
10. **Flowcode M7 polish**: editor sounds, balance of cost constants (`flow/cost.ts`) and CPU cycles per tick, copy/paste of nodes, quick-add search on double-click, an error list panel, subgraphs/functions; optional M6 follow-ups (heat on data wires, per-class CPU summary, in-game profile in the Code tab). Readability review of the M12 graph cards with the user (do outcome pins and `emit` wires need arrows to the hooking `on(Name)` block? a settings inspector).
11. **Single Player scenarios** (below): playtest and tune Horde and Surrounded, show Horde progress, then more scenarios.
12. **Campaigns** (below): triggers, victory conditions, scripted starts, placed objects (all in the level editor). The tutorial for first-time players is built (`TUTORIAL_CAMPAIGN.md`).
13. **`REVIEW.md` architecture items** that need a design decision: explicit match/player state machine, per-tick elimination check, one per-entity renderer record, `SimEvent.Damage`, per-bridge flow in `NetworkInfo`, a `DesignStore` "designs synced" marker, `showPowerLabels` off `ClientState`.

14. **Steam vents and scenery follow-ups** (added 2026-10-28): bots do not build steam plants on vents (teach `ai.ts`: they already pick generators by count), and bot expansion should weigh scenery blocking a field. More scenery kinds and per-map clusters (made-by-hand layouts for the scenario maps), vents that sputter or cool down, a night glow for vents, `Wreck`-style destructible scenery, a sound for an open vent, and a minimap mark for vents.

15. **Water, lava and void** (W1 to W5 built 2026-10-30, as-built notes and follow-ups in the section below).

16. **New weapons and modules W-A to W-F** (decided and built 2026-10-31, section at the end): flak hits fliers, smoke launcher, point defence, railgun, ion gun, drone bay. Open: browser check and balance (`TODO.md`), sounds, bots that use them, drifting smoke, a unit cap for docked drones.

17. **Pausing single-player games** (built 2026-12-27; browser checks in `TODO.md`): a player's pause that closes the match after 30 minutes with no activity, and closing any match 5 minutes after it is decided or its last human is out. Full plan in `PAUSE_PLAN.md`.

18. **Main menu speed, the rest** (analysed 2026-12-28; the three changes that keep the look are built, see `PROGRESS.md`). Also built 2026-12-28: Options > Graphics > Menu background, which steps down by itself on slow computers (`menuDetail.ts`). Left, if Full itself should get cheaper: a cheaper stand-in for the blur behind the panels; the haze; `will-change` during the ship's zooms; no panel blur while the menu is faded; a depth pass before the ship's costly shading.

## Design by area

The design sections that used to be in this file now live with their subject. "Below" and "section at the end" in the list above mean these:

| Section | Now in |
| --- | --- |
| Weapon weight, several weapons, new weapons W-A to W-F, drones | [gameplay/combat.md](gameplay/combat.md) |
| Water, lava and void | [gameplay/liquids.md](gameplay/liquids.md), drawing in [graphics/liquid-rendering.md](graphics/liquid-rendering.md) |
| flowcode; lists and chains | [gameplay/scripting.md](gameplay/scripting.md) |
| Single Player scenarios | [gameplay/scenarios.md](gameplay/scenarios.md) |
| Unit size tiers | [gameplay/unit-tiers.md](gameplay/unit-tiers.md) |
| Playtest phases P1 to P4 | [gameplay/playtest-phases.md](gameplay/playtest-phases.md) |
| Campaigns | [narrative/single-player/campaigns.md](narrative/single-player/campaigns.md) |
| Hub next steps, player identity | [networking/hub-and-identity.md](networking/hub-and-identity.md) |

## Credits, options, perf budgets (reference)

- `client/src/settings.ts` holds client-only settings (reduce motion in `wst-reduce-motion`, sets `data-reduce-motion` on `<html>`; show alpha maps). New motion keys off that attribute or `reduceMotion()`. Add contributors to `CREDIT_PEOPLE` in `lobby.ts`.
- Perf budgets (`engine/test/perf.test.ts`, run by `npm test`; `npm run test:perf` alone; `WST_PERF_SLACK` loosens wall-clock ones): 256-a-side tick mean < 15 ms and p95 < 50 ms; 4x units costs < 8x the median tick; VM > 1000 cycles/ms; a reactive unit uses 0 cycles between events; corner-to-corner path on Badlands < 25 ms; issuing a 256-unit order < 100 ms. Add a budget with any new per-unit per-tick system. `engine/test/perf-scaling.test.ts` times real fights of 64 to 1024 units including fog filtering and encoding, and checks growth over 4x units; add a case there for any new per-unit system that shows up only in combat. The single-number budgets in `perf.test.ts` were tightened to about 5x measured on 2026-10-27 (the 256-unit order stays at 3x: the open O(n^2) item).

