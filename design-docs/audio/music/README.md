# Music

## Executive summary

Background tracks are streamed from the server and chosen at random from those tagged for the moment: menu, quiet play, combat or credits.

**Decisions**

- **Combat music does not start on the first hit.** The current track fades out, and combat music takes over only if the fighting continues. It lasts until 15 seconds pass with no damage.
- **Only music we may redistribute ships with the game.** The Kevin MacLeod and Scott Buckley tracks (CC BY 4.0) are in `core`. The Pixabay tracks were removed on 2026-12-24 over their licence.
- **Credits music is kept for the credits screen.**

**Open**

- No storyline level has music of its own yet, although missions can already ask for a track.

## Stack

- Tracks and `music_manifest.json` live in `assets/core/music` and `assets/licensed/music`.
- The server lists them at `GET /api/v1/music` and streams them with Range support.
- Each manifest entry's `tags` pick when a track plays: `menu`, `idle`, `combat` or `credits`.

## Notes

- Manifest format and Docker mount: [deployment](../../engineering/deployment.md), "Background music"
- Mission music cues: [style guide](../../ui/STYLE.md), "Mission overlays and cues"
- Open issues: [audio issues](../issues.md)
