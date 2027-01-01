# Design documents

Design notes, stack descriptions, open issues and narrative scripts, by area.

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
