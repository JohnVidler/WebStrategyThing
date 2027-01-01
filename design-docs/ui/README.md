# Interface

## Executive summary

The interface should feel like a dark, calm command console over a living map, where only what the player must notice is bright. It covers the menus, the controls during a match, and the Designer, where units are built and programmed. The style guide keeps screens made by different people consistent.

**Key points**

- During a match, one pane on the left changes with what is selected, and a top bar shows matter, energy and units.
- The Designer shows a program as a node graph, as text, or both side by side.
- Designs are saved in the browser as a **library**. The **deck** is the part of it taken into a match, and each campaign keeps its own designs.
- The programming docs are generated from the game's code, so they match the build.

**Decisions**

- **Phones, tablets and screen readers are not supported** (2026-12-26). Keyboard use is.
- **Reduce motion is a hard rule**: it switches off every transition and the moving menu background. Flashing effects have a setting of their own.
- **Players can rebind every control**, so no key is ever fixed in code.
- **Browser pop-ups are never used**, because they freeze the tab and the match connection with it.
- **Nothing is loaded from other sites**, fonts included, to protect players' addresses.
- **Unfinished features stay hidden** from players and out of the changelog.

**Open**

- Simplify the in-game pane, the first step from the October playtest.
- The renderer does not fully follow Reduce motion yet.
- The side panel is redrawn every tick, which costs time in big fights.

## Stack

- DOM play UI and overlays over the PixiJS canvas (`packages/client/src/`, `style.css`).
- Designer: CodeMirror 6 (text) and Rete.js with Lit (node graph).

## Documents

- [STYLE.md](STYLE.md): the style guide; read before adding or changing a screen
- [client.md](client.md): playing, the designer, saved designs, docs overlay
- [Issues](issues.md)
