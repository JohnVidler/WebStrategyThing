# Client and controls

[← Back to the README](../README.md)

The browser side: PixiJS renderer, play UI, designer and docs. Simulation rules are in [game.md](game.md).

## Playing

Open the client in two browser tabs to see two players (up to four, one per corner). Each starts with a powered base (HQ, charging pads, solar array, wind turbine, energy storage, power pylon), two harvesters, two scouts and a builder. Open **Controls** in the side panel for the key bindings. A drag selects your combat units first, then your turrets, then anything else; Ctrl+1..9 saves **control groups**, 1..9 recalls them (twice to centre the view), and Shift+1..9 adds to one. Other controls: the mouse wheel zooms, middle-drag pans, the **build bar** under the map places buildings (pick a category to pop up its buildings over the map), and the **action grid** in the side panel holds the common commands (move, attack, stop, harvest, unload, recharge, demolish) plus any buttons your class scripts declare. The bar along the top of the map shows the stats of whatever is under the cursor, or of the selection (totals for several units), and the side panel lists the selection's resources with sparklines of the last 30 seconds. Faint green areas show where your units recharge, and placing a building previews its power links as dashed lines. The top of the side panel shows **resource bars** (matter in your silos, energy stored in your power networks), and a **scoreboard** at the top right of the map lists every present player (set your name in the lobby; the default is `anon` plus five random digits) with their score (silo contents plus the cost of everything they own) and units/buildings made, lost and destroyed. When only one side has anything left, a final standings screen appears. A free-for-all or co-op room opens in a **waiting room** overlay listing who has joined, with an invite link; the host (the first in) presses **Start game** once enough players are in, and everyone else waits. **Resign** (press twice) gives up your forces. When you have none left (resigned or destroyed) while the match goes on, you can **Spectate**, which lifts the fog of war entirely and hides the controls (the button then reads **Leave**), or **Leave to menu**; losers see the same choices on the final standings. The map is under **fog of war**: you only see (and the server only sends) what your units and buildings can see. Start the server with `FOG=off` to see everything.

A full-screen **Connecting…** cover (`connecting.ts`) shows while a match page loads its assets and waits for the server's welcome. It lists real steps with ticks among made-up progress lines, turns red if the server refuses the connection, and fades out once the map arrives.

## Designer and scripts

Classes are designed and programmed in the **Designer** (button or F2): an overlay over the running game with two tabs. **Design** has the class list, a live preview with stats, the installed modules (drag to reorder) and a module catalogue grouped by category. **Code** is a full-panel program editor with a class picker above it; the footer actions (create, upload, copy, retire) are on both tabs, and the chosen tab and view are remembered for the session. A program is shown as a **node graph**, as **text** (a TypeScript subset, in CodeMirror with completion, hover docs and live diagnostics) or **both side by side**, and the two always agree because they are views of one model (`flow/FlowDocument.ts`). In the graph, nodes are coloured by kind (events red, actions orange, queries blue, runtime settings teal, logic grey, variables green, flow violet) and show their cycle cost; drag from a pin to wire (execution wires are white, value wires blue), double-click a wire to cut it, type literals into the pin defaults, use the palette to add nodes (unattached pieces are drawn dashed and are kept with the class), and undo/redo with Ctrl+Z / Ctrl+Y. If the text has a syntax error the graph shows the last valid program and is read-only until it is fixed. Uploads show a diff of the printed text first, earlier versions can be reloaded from the history picker, classes can be retired, and **Test run** tries the unsaved design in a private sandbox simulation in the browser.

## Saved designs and files

Your designs and scripts are **saved in the browser** and restored whenever you rejoin. The buttons at the bottom of the side panel **download** them as a JSON file, **upload** a file (replacing your designs, or merging its classes into them), or **reset** everything to the defaults; upload and reset show what will change and ask first. If a new build changes a default class you had edited, you're asked whether to keep your version or take the new default.

## Docs

The **programming docs** open with the Docs button (or F1) as an overlay while the game keeps running, or in a new tab at `/docs.html`. They are generated from the engine's own metadata, so they always match the build.

## Sound effects

Sounds are picked by event tag from the server's sound manifest (see [SOUND_EVENTS.md](../SOUND_EVENTS.md) for every tag and the manifest format). `soundbank.ts` resolves the manifest once on load (own sounds, `use` references, parent-tag fallback) so playing is a map lookup and a random pick; `sound.ts` plays them with Web Audio (positional sounds fade with distance from the view and pan left/right, with per-tag cooldowns and voice limits, and looping ambient beds on layers). `uiSounds.ts` gives every button, select, slider, checkbox and text box on the page its sound, overridden with `data-sound="some.tag"` (`none` to play nothing). `input.ts` plays the selection, order and building sounds; `gameSounds.ts` turns server messages and each tick's world changes (shots, deaths, damage, new units, finished buildings, cargo, charge, power and credit alerts) into tags. Nothing plays before the first click or key press (a browser rule), and a tag with no sound costs a failed lookup. The speaker button mutes effects as well as music, and the music widget has a separate effects volume slider.

## Movement between ticks

The server sends ten positions a second and they arrive unevenly. `client/src/prediction.ts` decides where things are drawn (no Pixi in it, so tests replay real matches through it):

- **Clock** (`TickClock`): estimates when each tick was due from the quickest of the last 20 arrivals, so one late tick moves nothing. It follows a server that is slow for good, sets itself again when the server loses time, and stands still while the match is paused.
- **Guess** (`unitPlan`, `engine/src/game/predict.ts`): while a tick is late, a unit goes on for at most 2 ticks. Own ground units follow the waypoints the server sent (`routes`), slowing for corners by the simulation's own `throttle`; one stepping round another goes straight on. Everyone else goes straight, never into ground they cannot enter. Missiles, shells and anything else are only eased, not guessed.
- **Correction**: when the real position differs, the difference fades over about 80 ms; over 3 tiles it is not eased.

It is drawing only. `net.graph = true` shows how it is doing: the share of frames drawn on a guess, and how far off units were (tiles) when the late tick came. Dev Options, World, "Simulate network" holds messages up both ways; `scripts/match-motion.mjs` measures it in a real match.
