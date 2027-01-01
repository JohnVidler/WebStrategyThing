# Sound effects

## Stack

- The client plays sounds by event tag, chosen from the server's sound manifest.
- `soundbank.ts` resolves the manifest once; `sound.ts` plays with Web Audio (distance fade, panning, per-tag limits).
- Interface beeps are synthesised by `tools/voice/ui_beeps.py`.

## Documents

- [SOUND_EVENTS.md](SOUND_EVENTS.md): every tag, the manifest format, limits in big battles
- [Client](../../ui/client.md), "Sound effects": how the client raises them
- [Deployment](../../engineering/deployment.md), "Sound effects": files and licensing
