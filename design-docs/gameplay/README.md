# Gameplay

## Executive summary

Players harvest matter, generate energy, build a base, and fight with units they can design and program themselves. Everything runs on those two resources plus computing power: a unit with a weak processor runs the same program, only more slowly.

**Key points**

- **Designs** are built from parts on a chassis, in six size tiers from micro to colossus. Each tier needs its own kind of factory.
- **Programs** react to events such as "enemy detected" or "order received". They can be edited as a node graph or as text, and both show the same program.
- **Energy** is stored in every unit and building. Buildings link into power networks, and a unit without energy for 60 seconds breaks down into matter.
- **Terrain** includes rock, water, lava and void. Hover and amphibious units can cross what others cannot.
- **Computer players** follow the same rules as people and do not cheat.
- **Single player** has Classic, Horde and Surrounded, and the last two also work as co-op.

**Decisions**

- **The designer stays central, and parts are not unlocked during a match** (2027-01-01). Campaign levels limit parts in their own way.
- **Horde and Surrounded stay, and no new scenarios are planned** (2027-01-01).
- **Drones are ammunition, not units** (2026-11-16): a drone has no program and does not count towards the unit limit.
- **Weapons never pick their own targets.** The program does, and how many weapons a design may carry depends on its size.
- **Player programs are metered**, so none can stall a match.
- **Lava and void are never shallow** (2026-10-30), which keeps height and depth on one simple scale.

**Open**

- **Combat balance comes before the designer work.** Cheap units in large numbers still win, and very large units are poor value. The damage model is undecided.
- **The designer needs a purpose**: a smaller starting roster, matchups shown in the designer, and a guided first design.
- Computer players do not use many of the newer parts.
- Horde and Surrounded need playtesting and tuning.

## Stack

- **`@wst/engine`** (`packages/engine/`): a deterministic, headless simulation with a struct-of-arrays ECS, shared by server and client.
- Rules and tuning: `engine/src/game/rules.ts`, `parts.ts`, `content.ts`.
- Unit programs: `engine/src/flow/`.

## Documents

- [game.md](game.md): engine and game rules, language reference
- [combat.md](combat.md): weapons, modules and drones
- [liquids.md](liquids.md): water, lava and void
- [scripting.md](scripting.md): how unit programs work
- [unit-tiers.md](unit-tiers.md): size tiers
- [scenarios.md](scenarios.md): single player scenarios
- [playtest-phases.md](playtest-phases.md): UI, identification, balance and the designer's purpose
- [Issues](issues.md)
