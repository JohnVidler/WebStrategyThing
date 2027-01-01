# Playtest phases P1 to P4

_Moved from `PLAN.md` on 2027-01-01._

# Playtest phases P1 to P4 (decided 2026-10-26, after playtesting with other players)

Findings: (1) the in-game UI is too complex and inconsistent; (2) units are almost impossible to tell apart; (3) multiplayer performs well, but weapons and armour need balancing, because mass-producing basic units is a viable strategy; (4) new players have no reason to use the designer.

Open decisions for the project owner: keep or drop the designer (P4); which damage model (P3 step 2); whether to unlock modules by tech (P4 step 3).

## P1. Simpler in-game UI: one left pane, shown by mode (steps 1 and 3 mostly done 2026-10-26)

Done: modal Build/Orders/Selection sections, extras folded, meters in a top bar with drop-downs, hover bar removed (see `PROGRESS.md`). Still open:

1. **Factory selected**: production queue and unit buttons as a clear mode; **combat units selected**: the command grid (move, stop, attack, hold fire, charge, custom actions) with hotkeys and a compact health/energy summary; **other buildings**: compact stats and custom actions.
2. Move the design download/upload/reset buttons into the Designer (and Options); Docs and Designer from one menu button; decide whether any hover bar over the map is needed after a play-test.
3. **Consistent components**: one panel/section style, one command button size, one icon tile style; record the conventions in `STYLE.md` (modes appear/disappear, Reduce motion respected; a first draft exists).
4. Phone width and small windows: the pane may collapse to icons; keyboard shortcuts keep working in every mode.

Done when: with nothing selected the screen is the map plus a slim pane; selecting a builder shows building options, selecting a unit shows its commands, and nothing a player needs is lost.

## P2. Unit identification and silhouettes

Why: the hull outline depends only on drive and chassis tier; weapon, sensor and CPU are small marks inside a hull about 0.3 tile across, and team colour fills the whole hull. Scout, Hawk, Dart and Strider differ only by drive.

1. Role-led silhouettes (combat, worker, scout, artillery, support first; drive second).
2. Team colour as a rim or stripe, not a fill.
3. A steeper size ladder on screen (tiers 0 to 5 clearly different).
4. Barrels and launchers long enough to read at normal zoom, one shape per weapon kind.
5. Zoomed-out class icons (with a tier pip) below a zoom threshold.
6. Solar arrays visibly respond to `daylight` (glint/brightness, dark at night).
7. Selection outline and health bar sizes follow the tier. Check with several teams and 100+ units at 60 fps (textures cached per class).

## P3. Combat balance: counters and a reason to build bigger

Why: damage is flat (`Simulation.damage`), armour only adds hit points, ground shots never miss, a design carries one weapon, and the light gun does the most damage per matter with no energy or ammo. Per 1000 matter, Scouts bring about twice the damage of Tanks for the same hit points. The Lancer spends 100 energy for 8 damage and empties its batteries in about 22 shots.

1. **Armour reduces damage** per hit with a minimum per hit, so many weak shots stop working against heavy units.
2. **Damage profiles / counters**: rapid-fire (strong vs light/micro, weak vs armour), heavy single shots (strong vs armour and buildings, wasteful vs swarms), energy weapons (ignore some armour, cost power), area damage vs groups; data in `PART_TUNING` plus an armour-vs-profile table in `rules.ts`.
3. **Light gun upkeep** (small energy or matter per shot); re-balance Lancer and laser costs.
4. **Big units worth their price** (see Open work 3).
5. **Balance harness**: deterministic, fast test running equal-cost armies against each other and failing if one composition wins every matchup. Do not weaken `perf.test.ts`.
6. Update starters, bot waves (`bot.ts`), the manual and the player changelog. Damage changes are disruptive to saved designs: say so plainly in the changelog.

## P4. A purpose for the designer

Why: 34 ready-made designs exist, factories build them straight away and the stock units are already best value. Dropping the designer would remove the game's idea (programmable units), so make it part of play. Depends on P3.

1. A small starting roster (about six combat designs plus workers and buildings); the designer is where the rest comes from.
2. Designs that answer the opponent, with the matchup shown in the designer (damage vs each armour class, cost, build time).
3. Optional tech path: modules unlock by building the matching structure during the match (decide with the owner).
4. First-time guidance: a short guided design in the campaign or Single Player, and a clearer "why design" blurb in the Designer and Manual.
5. Fallback if the designer stays optional: keep it as the advanced mode and make stock units a deliberate, balanced traditional-RTS roster.

---
