# Design documents

Design notes, stack descriptions, open issues and narrative scripts, by area.

## Executive summary

Digital Chaos is a real-time strategy game played in the browser. Its central idea is that **players design and program their own units**: a design is a list of parts, and a small event-driven program runs on each unit's own simulated processor. It has a tutorial, a branching story campaign, single-player scenarios, and multiplayer for up to four players.

**State on 2027-01-01**

- The tutorial (seven voiced missions) and the story campaign (five missions, two endings) are both live. The story has never been checked in a browser.
- Single player is moving to a more structured story, with a script file for each dialog interaction.
- The new match graphics, worker threads on the server, and the hub that links servers are all built.
- The level editor is built, for developers only.

**Decisions that shape everything**

| Decision | Details |
| --- | --- |
| The designer is central to the game, and parts are not unlocked during a match (2027-01-01) | [gameplay](gameplay/README.md) |
| The server runs every match and every program; the browser only draws and sends orders | [networking](networking/README.md) |
| The simulation is deterministic: the same seed and commands give the same match | [networking](networking/README.md) |
| Build scripts, not the level editor, are the source of campaign levels (2027-01-01) | [level editor](level-editor/README.md) |
| Campaign maps are for campaigns only (2027-01-01) | [single player](narrative/single-player/README.md) |
| No new single-player scenarios for now: the story comes first (2027-01-01) | [gameplay](gameplay/README.md) |
| Firefox is the main browser, Chrome second; phones, tablets and screen readers are not supported (2026-12-26) | [graphics](graphics/README.md), [interface](ui/README.md) |
| Players need no account: an optional random key links their stats (2026-12-26) | [networking](networking/README.md) |

**Biggest open questions**

- Combat balance: which damage model makes counters matter. The work on the designer waits for it.
- Playtests: the tutorial with a newcomer, the story in a browser, and whether units are now easy to tell apart.

Each section's README opens with a summary like this one. Where a summary and a detailed document disagree, the detailed document is right.

## Sections

| Area | Covers |
| --- | --- |
| [graphics](graphics/README.md) | Renderer, models, art style, the mothership |
| [audio](audio/README.md) | [Music](audio/music/README.md), [sound effects](audio/sfx/README.md), [voice](audio/voice/README.md) |
| [networking](networking/README.md) | Server, protocol, multiplayer, hub, player identity |
| [gameplay](gameplay/README.md) | Rules, engine, weapons, unit programs, scenarios, balance |
| [narrative](narrative/README.md) | [Tutorial](narrative/tutorial/README.md) and [single player](narrative/single-player/README.md), with a script per dialog interaction |
| [ui](ui/README.md) | Style guide, client, controls |
| [level-editor](level-editor/README.md) | Editor plan and level format |
| [engineering](engineering/README.md) | Code review actions, deployment |

[PLAN.md](PLAN.md) is the project-wide list of open work, in priority order.

## Kept elsewhere

| Where | What | Why it stays |
| --- | --- | --- |
| `README.md`, `AGENTS.md`, `LICENSE.md` | Introduction, working rules, licence | Expected at the root |
| `TODO.md`, `PROGRESS.md`, `MEMORY.md` | Action list, change log, old session notes | Working records, not design |
| `campaigns/README.md` | `campaign.json` and map file formats | Sits with the data it describes |
| `tools/voice/README.md`, `tools/briefing/README.md`, `scripts/v1-level-backup/README.md` | How to run those tools | Sit with the tools |
| `packages/client/src/changelog.md` | Player-facing news | The game reads it |
