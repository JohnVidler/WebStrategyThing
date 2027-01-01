# Digital Chaos (storyline): level design notes

Live for players since 2026-11-17. Written by `scripts/build-storyline-levels.mjs` (run `npx tsx scripts/build-storyline-levels.mjs`; it keeps the original terrain, scenery, fields, wanderers and enemy bases and rewrites the rest; running it twice gives the same files). Tests: `packages/server/test/storyline.test.ts` (headless, real files). Never played in a browser: see the TODO.md item "Play the rebuilt storyline levels".

## Shape of the campaign

```
01 Landfall ──(win)────────────────────────────► 02 The Long Ridge
     └──(found the dead relay first)─► 01a The Dead Relay (bonus) ─► 02
02 The Long Ridge ──(fight on, destroy the rival)─► 03 The Citadel ──► end
                  └──(hear the Warden's terms)──► 03a The Quiet Gate ─► end
```

`maps` order is 01, 01a, 02, 03, 03a (a sensible default for a plain read-through). 01 calls `next(L_02_THE_LONG_RIDGE)` in `Start` and switches to the bonus level when the relay is found; 02 calls `next(L_03_THE_CITADEL)` in `Start` and switches to the quiet gate on the choice; 03 calls `next(END)` so the order does not walk into 03a. The `campaign.json` `epilogue` reads for both endings. `music` and `levels` fields are left unset: music files are distributed separately (`MUSIC_DIR`), so no track id can be named here, and there are no briefing images yet.

Speakers: Echo (a relay AI that guides the player), the Warden (leader of the rival fragment). Lines carry their speaker name on each string and in `[say Echo]` briefing blocks; **no portrait is set**, so the CRT static fallback shows. A level-wide speaker table (`speakers`) cannot be used without portrait files: an empty table is dropped by the parser.

## 01 Landfall (64 x 64, bot "Local Fragment")

Teaches: harvesting, building, defending the drop. The fragment's AI is off for the first four minutes (grace; the hint comes at 2.5); a scripted raid of three Fragment Raiders then arrives, and the AI wakes. Features: opening scene on `Landed` (camera, two Echo lines, POI at the dead relay), objectives (three harvesters via `Held UNITS`, defeat the fragment, optional dead relay), hint, highlight, alarm, comms, effect and sound cue when the relay is found. Win and lose by trigger (`victory: script`). Branch: a unit of the player entering the Dead_Relay region sets the successor to 01a. Winnable with the starter kit: no limits.

## 01a The Dead Relay (bonus, 48 x 48, night)

Teaches: holding a point, turrets, sensors at night (day cycle held at dusk, light capped). `survive` victory (240 s) with a `destroy-named` defeat (the Relay_Core pylon, placed for the player). Three scripted waves (3, 4, 5 static drones) against a gentle bot (skill 1, pace 2) that is held off until the first wave; `aiAttack` points them at the pylon. Arrow on the pylon and a highlight on the yard at the start; objective ticked off by trigger near the end of the survive clock. No limits. Does not feed anything into later levels (levels cannot carry state), it is story and practice.

## 02 The Long Ridge (80 x 56, bot "Rival Fragment")

Teaches: armour and the cannon. Limits: light and medium chassis, the light kit plus the large motor, cannon, armour plate and repair beam; at most two armour plates a design (a count cap). The player's ready-made class Ridge Guard (two plates on a medium hull) is offered; the raiders use the same body with one plate. Lanes: north, centre gap, south (regions, highlighted with a hint, POIs on the gap and the north lane). First time a unit of the player crosses into East_Side, the lanes objective is done and an `ask` offers the Warden's terms: **1 hear the terms** (rival AI off, objective done, closing line, `win()`, successor 03a) or **2 fight on** (the rival speeds up, the level plays on, successor stays 03; destroying the rival wins). Winning without ever answering also goes to 03.

## 03 The Citadel (96 x 80, bot "The Fragment", scripted "Citadel Guard")

The centre is the Citadel: a core (an HQ-class building named Citadel_Core for the guard faction) and eight Laser Turrets at the four gates (regions Gate_North/South/West/East, highlighted by a hint after ten seconds). Two objectives (destroy the core, destroy the fragment) tracked by trigger; entering the Court region plays a line. The fragment's AI is off for four minutes, then four raiders attack the drop. When both are gone (either order) an `ask` offers the ending (open or seal the partitions), each with its own closing line, then `win()` and `next(END)`. No limits: the final level uses the whole kit.

## 03a The Quiet Gate (64 x 48, the other road)

A stealth run for the player who took the Warden's terms. Limits: light chassis only, engines, sensors, cargo and batteries, no weapons or armour, six designs at most (so the Designer teaches speed and sensing). Two walls with single gaps, three patrolling sentries (`patrol` between markers) and two court guns. `reach-region` victory (a unit in the Court), `survive` 600 s as the time limit. Optional objective: do not destroy a single sentry; the closing line differs. The starter Scout can do it; the test checks the court is reachable over open ground and that the patrols move.

## Not checked

Nothing was played in a browser: scene pacing, the ask prompt, the comms boxes, the CRT fallback, the night look and the walk through the walls are all unseen. Difficulty is untuned (no human or AI-versus-player run); the headless tests use the director and kill the enemy by damage.
