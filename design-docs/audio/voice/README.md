# Voice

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

- [VO-TODO.md](VO-TODO.md): unit voice line design and line pool
- [Characters and voices](../../narrative/tutorial/TUTORIAL_CAMPAIGN.md), section 3
