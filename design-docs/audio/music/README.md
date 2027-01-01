# Music

## Stack

- Tracks and `music_manifest.json` live in `assets/core/music` and `assets/licensed/music`.
- The server lists them at `GET /api/v1/music` and streams them with Range support.
- Each manifest entry's `tags` pick when a track plays: `menu`, `idle`, `combat` or `credits`.

## Notes

- Manifest format and Docker mount: [deployment](../../engineering/deployment.md), "Background music"
- Mission music cues: [style guide](../../ui/STYLE.md), "Mission overlays and cues"
- Open issues: [audio issues](../issues.md)
