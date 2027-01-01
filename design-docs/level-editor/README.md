# Level editor

## Executive summary

The level editor is a click-and-drag tool for campaign missions: terrain, units, regions, mission scripts, dialogue and cutscenes. It was built on 2026-11-16 and 2026-11-17 and appears only in developer builds. Most of it has not yet been used in a browser by a person.

**Key points**

- A level is one file that holds everything, and it builds the same world every time.
- The Test button plays unsaved work in the real game.
- Mission scripts use the same language as unit programs, but with their own events and calls. The two never mix.

**Decisions**

- **Build scripts are the source of campaign levels** (2027-01-01). The editor is for trying layouts and play-testing, and the plan to rebuild the storyline in it is dropped.
- **Cutscenes pause the game by default**; a mission can choose to let it run.
- **One player per campaign level.** Co-op campaigns are left for later.
- **Levels can limit parts and supply designs of their own.** A supplied design can have its parts, its program or both locked.
- **Enemy designs are never shown to the player.**
- **Level files are treated as untrusted**, so that players could share them one day.

**Open**

- The browser checks, and the known gaps listed in the plan.
- Releasing the editor to players is a later idea, not planned work.

## Documents

A dev-only editor built into the client (`client/src/leveleditor/`, `?editor`).

- [EDITOR_PLAN.md](EDITOR_PLAN.md): design, decisions, known gaps and open work
- [level-format.md](level-format.md): the `wst-level` file format
- [campaigns/README.md](../../campaigns/README.md): campaign folders
