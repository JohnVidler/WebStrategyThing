# Audio

| Part | Playback | Files |
| --- | --- | --- |
| [Music](music/README.md) | `client/src/music.ts`, `combatMusic.ts` | `assets/<core or licensed>/music/` |
| [Sound effects](sfx/README.md) | Web Audio: `client/src/sound.ts`, `soundbank.ts`, `gameSounds.ts`, `uiSounds.ts` | `assets/<core or licensed>/sound/` |
| [Voice](voice/README.md) | Same sound manifest | `assets/core/sound/`, made by `tools/voice/` |

The server lists and streams both libraries ([server](../networking/server.md)). The `core` and `licensed` tiers and `assets.lock.json` are described in [deployment](../engineering/deployment.md). Open issues: [issues.md](issues.md).
