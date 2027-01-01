# Unit voice lines

Decisions and open questions. The lines are in `tools/voice/voices.yaml`, the cast that speaks them in `tools/voice/units.yaml` (Qwen3-TTS since 2026-12-28), and the engine side in `packages/engine/src/game/voice.ts`.

## Decisions

1. **A large pool of optional lines.** Categories (`VoiceLine`) are append-only, unit programs choose which to use, and the game picks a clip at random.
2. **The speaker is in the tag**: `voice.<speaker>.<line>`, for example `voice.marine.order.move`. The client needs no class knowledge.
3. **The voice is chosen by the unit's program**, not by its class design, so a player's own unit can use any voice. Built-in programs name theirs.
4. **Robots have their own speakers**: `machine` (heavy) and `drone` (light).
5. **Each speaker has its own temperament**, so a character stays consistent.
6. **Only units speak.** Building orders and jobs a unit chose itself never do.
7. Keep a line under about 1.5 s: a unit may speak again after 2 s.

Dropped: giving the Wasp a small program so it can speak. A drone has no CPU, so the engine voices it.

## Lines not recorded

- Death: "It's... been an honour." (tired)
- Robot death: "Shutting down." / "Power core... critical."
- Per class, only through the program's voice choice: flak "Air contact!", smoke "Smoke out!", disruptor "Jamming!", longbow "Charging railgun...", howitzer "Fire for effect!", medic lines for repair units.

## Open

- Listening checks, and a manual section on voice lines: `TODO.md`.
- An order with no path did not play `order_invalid` on 2026-12-24 (not rechecked).
