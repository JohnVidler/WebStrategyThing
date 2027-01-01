# Voice

## Executive summary

Tutorial dialog, unit replies, match alerts and background radio chatter are all recorded ahead of time with text-to-speech tools and shipped as sound files.

**Decisions**

- **Each character has one fixed voice**, chosen by John on 2026-12-27. New takes are compared with approved ones, so the voice stays the same.
- **Spoken lines never mention keys, mouse buttons, costs or wave sizes**, because those can change after recording.
- **A unit's program chooses its voice**, not its design, so players can give any voice to their own units.
- **Only units speak**, and only to their owner. Building orders, and jobs a unit chose itself, stay silent.
- **Robots have speakers of their own**: `machine` for heavy ones, `drone` for light ones.
- **Unit lines stay under about 1.5 seconds.**

**Open**

- A few lines are not recorded: three death lines, and special lines for some unit classes.
- Listening checks, and a page on voices in the Manual.

## Stack

- Lines are recorded ahead of time by `tools/voice/` and committed as assets; nothing is generated at runtime.
- The tutorial cast, unit voices and match alerts use Qwen3-TTS (Apple Silicon). The older Kokoro and Chatterbox set can still be built.
- How to run the generator: [tools/voice/README.md](../../../tools/voice/README.md).

## Where the words live

| Lines | Source |
| --- | --- |
| Tutorial dialog | `scripts/tutorial/m<n>.mjs` ([readable scripts](../../narrative/tutorial/scripts/README.md)) |
| Tutorial cast voices | `tools/voice/tutorial.yaml` |
| Unit voices and alerts | `tools/voice/voices.yaml`, `units.yaml` |
| Background radio chatter | `tools/voice/chatter.yaml` |

## Documents

- [VO-TODO.md](VO-TODO.md): unit voice line decisions and open questions
- [Characters and voices](../../narrative/tutorial/TUTORIAL_CAMPAIGN.md), section 3
