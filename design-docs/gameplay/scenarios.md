# Single Player scenarios

_Moved from `PLAN.md` on 2027-01-01._

## Single Player scenarios (started 2026-10-27)

Why: Single Player was one shape (you in a corner, one bot sending waves). A scenario changes where you start and how the opposition arrives; rules, units and designs stay the same. `Scenario` (`engine/src/game/scenario.ts`) is chosen on the Single Player form, travels as `scenario=` in the URL and socket query, and applies to `mode=solo` only. Design in `design-docs/gameplay/game.md` ("Single Player scenarios").

**Done (first cut, tests pass, not yet seen in a browser):**

- **Classic**: unchanged.
- **Horde**: no enemy base; `HordeSpawner` feeds a small group from the opposite corner every 6 s after 90 s, groups grow by one unit per 5 min, a new bot class joins the mix every 6 min, at most 120 alive. Endless: only the human can lose. Balance numbers are first guesses (`HORDE_*` in `rules.ts`).
- **Surrounded**: human base at the map centre, a bot in each corner, bots wave 1.75x slower (`SURROUNDED_BOT_PACE`); destroy all four to win. `Match.bots` now holds a list of opponents per human.

**Next, in order:**

1. **Playtest and tune** both (see `TODO.md`): is Horde survivable on Crossroads for 10+ minutes with sensible play, does it get dull, do 120 units hurt the tick (add a perf budget for a full horde), is Surrounded winnable (starting credits? slower pace? bots staggered so the four waves do not land together?).
2. **Show progress in Horde**: time survived and units destroyed on screen (the scoreboard already has tallies), a "Survived 12:30" line on the defeat screen, a best time per map in `localStorage` (client only).
3. **Options on the form** once the defaults feel right: difficulty (pace and cap multipliers), horde direction (one corner, two, or all four edges), starting matter; keep the form short.
4. **More scenarios, one at a time**, each a small setup function plus a victory rule: *Last stand* (survive N minutes, then win; shares the survive-N-minutes rule with campaign victory conditions, item 2 under Campaigns, so build that once), *Two fronts* (horde from two corners), *Boss waves* (every Nth group is one big unit; needs bots to field the new tiers, Open work 5), *Scarcity* (fewer resource fields, forces expansion), *Neutral outposts* (capturable defences).
5. **Bots and the horde field the new tiers and legs** (Open work 5) so late Horde is not only light guns.
6. **Rooms** (done 2026-10-28): Co-op Horde and Co-op Surrounded, up to four humans on maps made for them (see `design-docs/gameplay/game.md`). Open: tune the cap and pace for four players, more scenario maps, a scenario hint in the waiting room.
7. Manual page and a short in-game hint per scenario.

