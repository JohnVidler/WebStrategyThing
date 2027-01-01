# Playtest phases P1 to P4

_Moved from `PLAN.md` on 2027-01-01._

# Playtest phases P1 to P4 (decided 2026-10-26, after playtesting with other players)

Findings: (1) the in-game UI is too complex and inconsistent; (2) units are almost impossible to tell apart; (3) multiplayer performs well, but weapons and armour need balancing, because mass-producing basic units is a viable strategy; (4) new players have no reason to use the designer.

Decided by John, 2027-01-01: the designer stays central, and parts are not unlocked by tech during a match (P4). Open decision: which damage model (P3 step 2).

## P1. Simpler in-game UI: one left pane, shown by mode (steps 1 and 3 mostly done 2026-10-26)

Done: modal Build/Orders/Selection sections, extras folded, meters in a top bar with drop-downs, hover bar removed (see `PROGRESS.md`). Still open:

1. **Factory selected**: production queue and unit buttons as a clear mode; **combat units selected**: the command grid (move, stop, attack, hold fire, charge, custom actions) with hotkeys and a compact health/energy summary; **other buildings**: compact stats and custom actions.
2. Move the design download/upload/reset buttons into the Designer (and Options); Docs and Designer from one menu button; decide whether any hover bar over the map is needed after a play-test.
3. **Consistent components**: one panel/section style, one command button size, one icon tile style; record the conventions in `STYLE.md` (modes appear/disappear, Reduce motion respected; a first draft exists).
4. Small desktop windows: keyboard shortcuts keep working in every mode. (Phones and tablets are not supported, by decision, 2026-12-26.)

Done when: with nothing selected the screen is the map plus a slim pane; selecting a builder shows building options, selecting a unit shows its commands, and nothing a player needs is lost.

## P2. Unit identification and silhouettes

The 2026-10-26 playtest found units almost impossible to tell apart. The new match graphics (2026-12-26, [GRAPHICS_PLAN.md](../graphics/GRAPHICS_PLAN.md)) replaced the drawings that finding was about: models built from parts, owner colour on panels, and simpler models, then icons, as you zoom out.

1. **Playtest again** before doing more: can people tell a combat unit, a worker, a scout and artillery apart at normal zoom, and the size tiers from each other?
2. Fix only what that shows.
3. Not confirmed as covered: solar arrays that visibly respond to `daylight`, and selection outlines and health bars that follow the size tier.

## P3. Combat balance: counters and a reason to build bigger

Why: damage is flat (`Simulation.damage`), armour only adds hit points, ground shots never miss, a design carries one weapon, and the light gun does the most damage per matter with no energy or ammo. Per 1000 matter, Scouts bring about twice the damage of Tanks for the same hit points. The Lancer spends 100 energy for 8 damage and empties its batteries in about 22 shots.

1. **Armour reduces damage** per hit with a minimum per hit, so many weak shots stop working against heavy units.
2. **Damage profiles / counters**: rapid-fire (strong vs light/micro, weak vs armour), heavy single shots (strong vs armour and buildings, wasteful vs swarms), energy weapons (ignore some armour, cost power), area damage vs groups; data in `PART_TUNING` plus an armour-vs-profile table in `rules.ts`.
3. **Light gun upkeep** (small energy or matter per shot); re-balance Lancer and laser costs.
4. **Big units worth their price** (see Open work 3).
5. **Balance harness**: deterministic, fast test running equal-cost armies against each other and failing if one composition wins every matchup. Do not weaken `perf.test.ts`.
6. Update starters, bot waves (`bot.ts`), the manual and the player changelog. Damage changes are disruptive to saved designs: say so plainly in the changelog.

## P4. A purpose for the designer

Why: 34 ready-made designs exist, factories build them straight away and the stock units are already best value. Programmable units are the game's idea, so the designer is central (decided 2027-01-01) and has to be part of play. Depends on P3.

1. A small starting roster (about six combat designs plus workers and buildings); the designer is where the rest comes from.
2. Designs that answer the opponent, with the matchup shown in the designer (damage vs each armour class, cost, build time).
3. First-time guidance: a short guided design in the campaign or Single Player, and a clearer "why design" blurb in the Designer and Manual.

Dropped: unlocking modules by building structures during a match. Every match would need balancing around the unlock order, and campaign levels already control parts through their own limits.

---
