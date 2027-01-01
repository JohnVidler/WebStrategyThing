# Weapons and combat

_Moved from `PLAN.md` on 2027-01-01._

## Weapon weight follow-ups (added 2026-11-16)
- Lobbed artillery fires on an Attack order at anything allies see or radar just showed (built 2026-12-27). Still open: firing at such targets without an order (a `scan` that includes allied sight, or a spotter block), bots that build and use mortars, howitzers and spotters, sounds (`combat.lob_*`) and a lock indicator.
- Consider counter-battery (a firing flash that radar can see), and whether lobs should hurt friendly units.
- Armour: only lasers use `armourShare` today; decide whether other weapons should get armour-piercing or armour-light rules (the railgun is meant to pierce).

# Several weapons per class (built 2026-11-01, except the follow-ups)

Scripts already see weapons as a list: `self.modules.weapon.length`, `self.modules.weapon[i].fire(h)` / `.laserPower(n)` / `.aim(k)` / `.kind` / `.range`, and `self.modules.weapon.filter(i => self.modules.weapon[i].kind === W_LASER).first()` (builtins `weaponCount`, `weapons`, `weaponKind`, `weaponRange`, `weaponFire`, `weaponLaserPower`, `weaponAim` in `game/api.ts`, names in `game/members.ts`). A class carries up to `WEAPONS_BY_SIZE` weapons (micro 1, light 2, medium 2, heavy 3, super-heavy and colossus 4; a building up to its footprint, at most 4), each with its own target, cooldown, laser power and aim; the plain `fire(h)`, `laserPower(n)` and `aim(k)` act on every weapon, the indexed forms on one. Decisions from the owner: a weapon never picks its own target (a weapon with no lock holds fire; the owner's "fire at its current angle" is NOT built, see below), matter is shared through the one cargo bay, and the limit follows chassis size. 

Follow-ups listed when it was built (not rechecked against the 2026-12-26 graphics):
- **Rendering and sound**: mount positions on the hull, one beam or shell origin per weapon, per-weapon cooldown flashes.
- A weapon that fires at its current angle when it has no lock.
- Dev tools, a balance pass, and bots designing multi-weapon classes.
- The same for shield, light and smoke, only if wanted (they are objects, not lists, today).

# Weapons and modules added 2026-10-31

Flak against aircraft, smoke launcher, point defence, railgun, ion gun and drone bay. How they work: [game.md](game.md), "Flak against aircraft, smoke, point defence, railgun, ion gun, drone bay". All numbers were first guesses.

Open: a browser check and balance pass (`TODO.md`), sounds, bots that use them, drifting smoke, and a cap for docked drones.

# How to add a part

Read the code named here before writing anything; copy the closest existing part rather than inventing a new pattern.

1. **Rules**: tuning in `PART_TUNING` (`engine/src/game/rules.ts`) plus any named constants near the related ones (e.g. next to `FLAK_BURST_RADIUS`, `TESLA_*`).
2. **Catalogue**: an entry in `CATALOGUE` (`engine/src/game/parts.ts`) with a player-facing `description` built from the tuning values (see how `flak.cannon` and `shield.emitter` do it). A new weapon kind goes in the `WeaponKind` union; a new module type needs a new `PartSlot`, a new number at the end of `SLOT_CODES` (never renumber existing codes: scripts use them), and an entry in `SWITCHABLE` if it uses energy.
3. **Blueprint stats** (`engine/src/game/blueprint.ts`, `statsFor`): add the fields the systems need. A class can carry several weapons (`weapons[]`), up to a limit set by its size; a part that is not aimed and fired like a weapon (point defence, smoke) is its own slot.
4. **System**: the game logic, in `systems.ts` or a new file beside it when it is more than a few dozen lines (follow `light.ts`, `shield.ts`, `flame.ts`, `shell.ts`, `missile.ts`: a header comment explaining the rule, state that does not replicate in a side table on `Simulation`, state the client must draw in a small replicated component in `components.ts`). Register the system in the tick in `simulation.ts` with a small, focused edit.
5. **Hot path rules** (`AGENTS.md`, "Performance goals"): no new arrays, objects or closures per unit per tick; use `sim.spatial.forEachInRadius`, never all-pairs; do expensive work only when a cooldown is ready or a projectile/effect exists. Randomness only from `sim.rng` (determinism). Hard caps on anything that spawns entities (like `MAX_FLAMES`).
6. **Script API** (`engine/src/game/api.ts`, `flow/blocks.ts`, `flow/check.ts`): any new call gets a cycle cost and its docs string; actions go in the action list, settings in `SETTINGS` and are called as `config.x(...)`. Keep the checker and the sandbox in step. A starter block for the common use (like the ShieldGuard and Spotlight blocks) is welcome.
7. **Network**: new replicated fields are encoded compactly like the existing components; nothing big per tick. Validate anything new arriving from clients (`net/protocol.ts`).
8. **Client**: a turret/glyph per new weapon kind in `client/src/art.ts` (the `weapon` union and the `case` list: one readable shape per weapon kind), shot effects (`beams.ts`, `blasts.ts`, or a new file like `spotBeam.ts`), sounds (`gameSounds.ts`, with `cooldownMs`/`maxVoices`), Reduce motion respected (`STYLE.md`). Do not rebuild Pixi objects per frame.
9. **Content**: at least one stock design using the part in `engine/src/game/content.ts` (with a short program, like `FLAK_PROGRAM_TEXT`), so the Dev Options Spawn tab and the factory list can produce it.
10. **Dev tools** (`AGENTS.md` rule 9): a `DevCommand` in `engine/src/net/dev.ts` handled in `Match.dev` where the effect can be forced, a control on the matching tab of `client/src/devTools.ts`, and a test in `server/test/dev.test.ts`.
11. **Docs**: the in-game Docs (`client/src/docs.ts`), the Manual (`client/src/manual.ts`) and `design-docs/gameplay/game.md`.
12. **Tests**: an engine test file per part in `engine/test/` (e.g. `railgun.test.ts`) covering the rule and its edge cases; `npm test` and `npm run typecheck` pass, including `engine/test/perf.test.ts` (do not loosen a budget; add one if the step adds a per-unit per-tick system).
13. **Record**: `PROGRESS.md`, a `TODO.md` entry for what only a person can check in a browser (looks, feel, balance), and a player changelog bullet (`AGENTS.md`, "Player-facing changelog"). Rebalances that change what an existing unit does are disruptive: say so plainly in the changelog.
14. **Bots** (`engine/src/game/ai.ts`, `bot.ts`): optional.

# Drones

The bay is a weapon and drones are its ammunition (decided with the owner 2026-11-16, replacing "a drone is a full unit with its own program", which confused players).

**Rules**
1. A **drone is not a unit**: a docked one is a record on its carrier, one in flight an internal entity marked `Drone`. No CPU, no sensor, no program, not selectable, not in the unit cap, not in the Dev Options unit-spawn list. It can still be hit (spatial lookups, enemy flak and point defence still work); a lost drone must be rebuilt.
2. **A bay is a weapon**: the script gives it a target with `fire(h)` / `EngageEnemies`; no bay program. On a lock the bay releases a sortie that **swarms**: each drone picks its own orbit radius, phase and speed around the target and keeps moving (scatter and weave, fire while passing), never hovering in one spot. A sortie lasts `DRONE_SORTIE_TICKS` or until the drone's energy is low, then the drone flies home, docks, recharges and mends, and is available again.
3. **No target = go home**: a drone whose carrier has had no lock for `DRONE_IDLE_RECALL_TICKS` returns on its own and docks. No `recallDrones()` needed (kept as an explicit order).
4. **Bays are slots**: each `hangar.bay` module is one bay holding `DRONE_BAY_CAPACITY` drones of **one design**. Number of bays = number of drone types the unit can make; total capacity = bays x capacity. Bays are indexed 0..n-1 in module order (as weapons are).
5. **Drone designs** are small blueprints edited in the designer from a minimal part set (drone airframe, light gun or repair beam, motor/rotor, small battery); no CPU or sensor. Behaviour is built in. The Wasp is a preset drone design, the Hive the stock carrier. The designer has no per-bay picker: programs set designs with `buildDrone`.
6. **Replacement**: the bay rebuilds missing drones from the carrier's cargo (matter) and battery, as now, but cheaply per drone, in the background, only when the unit asks for a design.
7. **Script API** (`api.ts`, `members.ts`; calls live under `self.modules.hangar`): `buildDrone(bay, "Design")`: choose what bay `bay` builds (fails with 0 if the bay or design does not exist, or the design is not a valid drone); `fire(h, n)` launch at most `n` drones from the bays against `h` (omit `n` = all docked); `dronesDocked(bay?)`, `dronesOut(bay?)`, `droneCapacity(bay?)` read counts for one bay or all; `bays()` count.
8. **Cost bounds**: drone steps are O(drones) with fixed work each (no pathfinding, no all-pairs); a per-match cap on drones in flight; swarm motion is formula-based (orbit angle from tick and a per-drone seed), so no `Rng` draws that would change maps.

Open: bots do not use drones; the carrier hatch does not show how full it is; whether design edits apply to docked drones live (suggest: next rebuild); drone cost; whether bays may mix on buildings later.
