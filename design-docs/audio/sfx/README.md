# Sound effects

## Executive summary

Every sound is tied to an event tag such as `combat.shot.laser`. If a tag has no sound of its own, it uses its parent's. The player, the server side and the hooks in the game are all in place, so adding a sound is a change to the manifest.

**Decisions**

- **At most 20 world sounds play at once**: 10 for combat, 6 for deaths, and 6 for units and buildings together. Minor sounds are dropped first, and nothing already playing is cut off.
- **Alerts, interface sounds and speech are exempt** from those limits.
- **World sounds are heard only near the view**, fading with distance and panning left and right.
- **Interface sounds are short, quiet beeps** that we generate ourselves.
- **Unneeded tags were removed on 2026-12-29**, including all camera, selection, production and lobby sounds.

**Open**

- Silent tags that still need audio, and a sound for the missile burst.

## Stack

- The client plays sounds by event tag, chosen from the server's sound manifest.
- `soundbank.ts` resolves the manifest once; `sound.ts` plays with Web Audio (distance fade, panning, per-tag limits).
- Interface beeps are synthesised by `tools/voice/ui_beeps.py`.

## Documents

- [SOUND_EVENTS.md](SOUND_EVENTS.md): every tag, the manifest format, limits in big battles
- [Client](../../ui/client.md), "Sound effects": how the client raises them
- [Deployment](../../engineering/deployment.md), "Sound effects": files and licensing
