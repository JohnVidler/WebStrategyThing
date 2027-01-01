# Gameplay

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
