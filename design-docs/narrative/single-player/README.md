# Single player narrative

## Executive summary

In Digital Chaos the network has broken into fragments, each with its own idea of who should be in charge. The player commands the first unit to land, guided by Echo, a relay that stayed awake, and opposed by the Warden, who leads a rival fragment. The campaign has been live since 2026-11-17.

| Mission | What it teaches | Leads to |
| --- | --- | --- |
| 01 Landfall | Harvesting, building, defending the landing | 02, or 01a if the dead relay is found |
| 01a The Dead Relay (bonus) | Holding a point at night | 02 |
| 02 The Long Ridge | Armour and the cannon | 03 to fight on, 03a to hear the Warden's terms |
| 03 The Citadel | The full kit, in a final assault | The end, with a choice of two closings |
| 03a The Quiet Gate | Speed and stealth, without weapons | The end |

**Decisions**

- **The player's choices change the route**, but nothing else carries over between missions: levels cannot pass on units, matter or designs.
- **Two missions limit parts on purpose.** 02 and 03a teach designing within limits.
- **Build scripts are the source of the levels** (2027-01-01). Running one overwrites changes made in the level editor.
- **Campaign maps are for campaigns only** (2027-01-01). A popular layout can be copied to a multiplayer map of its own.

**Open**

- The levels have been tested only automatically: pacing, difficulty and looks are unchecked.
- "Show alpha maps" still offers campaign maps in multiplayer, and is to be removed.
- There are no voices, portraits or music yet, and progress is saved only in the player's browser.

## Documents

- [Scripts](scripts/README.md): one file per dialog interaction
- [NOTES.md](NOTES.md): shape of the Digital Chaos campaign and level design
- [campaigns.md](campaigns.md): campaign framework and what is next

## Open issues

- **The Warden's opening speech is never shown.** `02-the-long-ridge` has the string `parley` ("This is the Warden of the Rival Fragment. You have broken my ridge. Stand down, and I will open a back way to the Citadel for you. Press on, and you will have to take every gate."), but no trigger uses it. The player only gets Echo's `prompt` announcing the offer.
- Nothing in the storyline has been played in a browser: [NOTES.md](NOTES.md), "Not checked".
- No portraits or per-level music yet: [NOTES.md](NOTES.md).
