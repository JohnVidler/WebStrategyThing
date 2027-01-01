# Narrative

- [Tutorial](tutorial/README.md): the training campaign, Sergeant Marlow and the range
- [Single player](single-player/README.md): the Digital Chaos storyline

## Scripts

Each campaign has a `scripts/` folder: one folder per mission, one file per dialog interaction. An interaction is a mission briefing, or one moment of the mission script that shows text (spoken lines, cutscene lines, hints, choices). Files are numbered in the order they appear in the mission script, which is not always the order a player meets them.

Each file lists the trigger, conditions, speaker, words, and the mission code behind it.

**The game does not read these files.** They were copied from the level data on 2027-01-01, and editing them changes nothing in play:

| Campaign | The game's words come from |
| --- | --- |
| Tutorial | `scripts/tutorial/m<n>.mjs`, built into `campaigns/training/` |
| Single player | `scripts/build-storyline-levels.mjs`, built into `campaigns/storyline/` |

The campaign in `campaigns/tutorial/` is the old, archived tutorial and has no script files here.

UI rules for dialog: [style guide](../ui/STYLE.md), "Cutscenes", "Mission hints and choices" and "NPC comms and portraits".
