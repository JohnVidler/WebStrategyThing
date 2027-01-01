# Narrative

## Executive summary

There are two campaigns. The **Training Range** teaches the game in seven voiced missions led by Sergeant Marlow. **Digital Chaos** is the main story: the network has split into warring fragments, and the player fights across them and chooses how it ends. Both are live.

| | Training Range | Digital Chaos |
| --- | --- | --- |
| Missions | 7, in order, each can be skipped except the last | 5, with a bonus mission and two routes to the end |
| Cast | Marlow, Control, Pip, Tully, Grist, Seven | Echo, the Warden |
| Voices | Recorded | None yet |
| Tested | Played through by John, not by a newcomer | By automated tests only, never in a browser |

**Decisions**

- **The two casts stay apart.** Echo and the Warden never appear in the tutorial.
- **Each dialog interaction has its own script file** (2027-01-01). These are reading copies: the game's words come from the build scripts.
- **Build scripts are the source of every level** (2027-01-01), not the level editor.
- **The tutorial does not teach the designer or programming.** They are left for a later Advanced Tutorial.

**Open**

- Play the story in a browser, and watch a newcomer try the tutorial.
- Character portraits, and music for the story.

## Campaigns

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
