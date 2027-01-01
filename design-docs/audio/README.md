# Audio

## Executive summary

Audio has three parts: music, sound effects and recorded voices. All are files listed in a manifest and served by the game server. The game asks for a sound by the name of an event (a tag), so sounds can be added or swapped without touching code.

**Key points**

- Music follows what is happening: menu, quiet play, combat or credits.
- Sound effects are limited in number and by priority, so big battles stay readable.
- Voices are recorded ahead of time. Nothing is generated while the game runs.

**Decisions**

- **Files are split by licence.** `core` holds sounds we may redistribute (CC0 or CC BY 4.0) and is in the repository. `licensed` holds the rest, and only its manifest is committed.
- **The voices use Qwen3-TTS** (since 2026-12-28 for units), in place of the earlier Kokoro voices, which could not act.
- **The same cast speaks in the tutorial and in matches**: Scouts sound like Pip, Tanks like Grist, alerts like Control.
- **Missing sounds are harmless**: a tag with no sound simply plays nothing.

**Open**

- Some tags are still silent, and listening checks remain.

## Parts

| Part | Playback | Files |
| --- | --- | --- |
| [Music](music/README.md) | `client/src/music.ts`, `combatMusic.ts` | `assets/<core or licensed>/music/` |
| [Sound effects](sfx/README.md) | Web Audio: `client/src/sound.ts`, `soundbank.ts`, `gameSounds.ts`, `uiSounds.ts` | `assets/<core or licensed>/sound/` |
| [Voice](voice/README.md) | Same sound manifest | `assets/core/sound/`, made by `tools/voice/` |

The server lists and streams both libraries ([server](../networking/server.md)). The `core` and `licensed` tiers and `assets.lock.json` are described in [deployment](../engineering/deployment.md). Open issues: [issues.md](issues.md).
