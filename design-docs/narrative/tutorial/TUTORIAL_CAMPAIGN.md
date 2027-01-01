# Tutorial campaign: design

Status: **all seven missions are built, voiced and live** (`campaigns/training/`). John has played them all; a newcomer has not (`TODO.md`).

**The words and scripts are not here.** `scripts/tutorial/m<n>.mjs` is what the game plays, and [scripts/](scripts/README.md) is a readable copy. This document holds the cast, the rules and the reasons. The old tutorial is archived in `campaigns/tutorial/`.

**Who it is for:** someone who has never played. They may not have played a strategy game before. By the end they can start a Single Player match and know what to do.

**Not in it:** the Designer, programming and scripts. Those belong to a later Advanced Tutorial (see the end). No mission here asks the player to open the Designer.

Related: `design-docs/level-editor/level-format.md` (level files, script events and calls), `EDITOR_PLAN.md` "Known gaps", `STYLE.md` "Mission objectives".

## Contents

1. What the old tutorial got wrong
2. Rules for every mission
3. Characters and voices
4. Teaching the interface
5. The missions at a glance, and skipping
6. Missions 1 to 7
7. Still worth having
8. Checklist for a mission
9. Decisions
10. Left for the Advanced Tutorial

---

## 1. What the old tutorial got wrong

Do not repeat these: it never taught the controls, power or the interface; an objective completed by itself; it could not be lost, so a beaten player was stuck; it showed more than 50 classes at once; and it leaned on the Designer.

## 2. Rules for every mission

**Teaching**

- One main idea per mission, at most five objectives, and no more than two new buildings or units introduced in one step.
- Each lesson goes: say it, point at it, the player does it, the game confirms it. Then use it again later without help.
- An objective must need the player to act. If a unit does something by itself, say so and teach the decision instead (how many harvesters, and where).
- Teach each part of the screen when it is first useful (section 4).
- Say why, not only how: "Fields run low, so spread out" beats "Build a silo".
- Lines are at most two short sentences. Objective text says what to do and stays on screen, so a missed line never leaves the player lost.

**Safety**

- Missions 1 to 3 cannot be lost. From mission 4, losing the HQ loses the mission.
- No timers that punish. Attacks wait until the player has finished the lesson that prepares for them, with a long fallback so the mission cannot stall.
- If the player does nothing useful for 30 to 45 seconds, a `hint` repeats the instruction in different words.
- Every mission stands alone, because the one before it may have been skipped.
- Doing things in the wrong order must never block the mission. Check the state of the world, not only the event.

**Level settings**

- `limits.starters` lists exactly the classes the mission uses. Each mission adds a few, so the menus grow with the player.
- `limits`: `chassis: []`, `modules: []`, `designs: 0`, so no player design gets in.
- `climate`: dry sky and steady wind unless the mission is about them.
- `victory: script`, with an explicit `lose()` from mission 4 on.
- The enemy is a `scripted` faction called "Training Drones" in missions 1 to 6. Mission 7 is the first with a computer player (`bot`).
- Only the six characters in section 3 speak.

**Script habits**

- Keep progress in a `step` variable and check it in each handler.
- Mission scripts have no `+=`. The result of an action has to be bound first: `const n = spawn(...)`.
- Use `comms(..., BOTTOM)` for teaching lines (the game carries on), `CRITICAL` for the few that must finish (section 3), and keep `cutscene()` for mission 7.
- Call `clearOverlay(ANY)` when a step ends, so an old arrow never points at finished work.

## 3. Characters and voices

Six characters, the same six in every mission. Write every line for one of them. If a line could be said by anyone, rewrite it.

### The cast

**Sergeant Marlow** (she/her), range instructor. *Speaks in every mission; most of the teaching lines.*
- **Who she is:** a retired drop commander who has trained hundreds of recruits. She has seen every mistake, made most of them, and is not worried about yours.
- **How she talks:** short, dry, warm underneath. Gives the reason with the order. Praise is rare and specific: "Good spacing" rather than "Amazing!"
- **Never:** shouts, mocks, uses jargon without explaining it, or says "simply" or "just".
- **Sounds like:** "One isn't enough. It's never enough. Queue two more."

**Control** (she/her), a dispatcher in the control room of the mothership. *Alarms, waves, weather, nightfall, mission results.*
- **Who she is:** she watches the whole range from orbit and passes what she sees down to the commander. Calm, professional, and always on several channels at once.
- **How she talks:** like a dispatcher: says who she is calling, then what she sees, in short whole sentences. No opinions, no jokes, though her timing is sometimes suspicious. When it is urgent she skips the greeting.
- **Never:** teaches, or tells the player what to do about it.
- **Sounds like:** "Commander, this is Control. We're tracking contacts to the south east, moving fast."

**Pip** (she/her), Scout pilot. *Missions 1, 3, 5 and 7.*
- **Who she is:** the first unit the player ever commands. Quick, curious, and convinced she is the best pilot on the range. She may be right.
- **How she talks:** fast and bright, in fragments. Reports what she sees before being asked. Goes quiet when it gets serious.
- **Never:** complains about an order, or explains rules.
- **Sounds like:** "Ooh, what's that? Can I go and look? I'm going to go and look."

**Tully** (he/him), Builder. *Missions 2, 3, 4 and 6.*
- **Who he is:** a careful engineer who likes things level, linked and labelled. Fond of his buildings.
- **How he talks:** unhurried and practical. Mild, wounded sighs when something he built gets shot.
- **Never:** panics, or talks about fighting.
- **Sounds like:** "The lights are back on. Best sound in the world, that electrical hum."

**Grist** (he/him), Tank commander. *Missions 4, 6 and 7.*
- **Who he is:** an old hand who has known Marlow for twenty years. Tired, loyal, very good at this.
- **How he talks:** low and slow, few words. Grumbles about everything except the job.
- **Never:** rushes, or sounds impressed (once, at the end of mission 7).
- **Sounds like:** "They've got turrets. Course they do."

**Seven** (it), the range computer, which runs the Training Drones. *Missions 1, 4, 5 and 6, and the last word in 7.*
- **What it is:** the opponent. A machine that takes losing politely and keeps careful records.
- **How it talks:** flat, complete, over-precise sentences, with no contractions. The comedy comes from it being sincere.
- **Never:** threatens, insults or gloats.
- **Sounds like:** "Target destroyed. The target has been informed."

Echo and the Warden belong to the Digital Chaos story. Keep them out of the tutorial, and do not give them any of the voices below.

### Writing rules

- At most two characters in one step (three in an ending). Marlow teaches, someone else reacts.
- **Never speak a key, a mouse button, a cost or a wave size.** Players can change their controls and we will change the balance, but a recorded line stays as it is. (Counts the objective asks for, such as "six Scouts", are fine.) The voice says "tell them to attack-move"; the text on screen adds the key.
- The words on screen match the words spoken, apart from that added key or button.
- Under 15 words where possible, and never more than 20. It has to make sense with the sound off.
- A character in a unit can be destroyed from mission 4 on. Check `alive(U_PIP)` before Pip speaks, and have a Marlow line ready instead.
- **People use contractions, machines do not.** Marlow, Control, Pip, Tully and Grist say "don't" and "that's". Seven says "do not" and "that is", always.
- Briefings are in Marlow's voice, so they use contractions too. Objectives, hints and buttons are the game talking: plain and neutral.
- Lines are drafts until John has heard them.

### One voice per character

Every voice is made by Qwen3-TTS from a description in plain words (`tools/voice/tutorial.yaml`). John chose them on 2026-12-27 from samples, in place of the first Kokoro voices, which could not act.

| Character | Voice | Radio effect |
|---|---|---|
| Marlow | American woman in her early fifties, warm, a little weathered, dry | `briefing`: light, with a little static before and after |
| Control | American woman in her thirties, soft, cool, professional | `comms`, opened by a rising two-note chime, as she calls from space |
| Pip | Southern English woman in her late twenties, slightly husky, quick and mischievous | `field` |
| Tully | American man in his forties, gentle and warm | `field` |
| Grist | British man in his late fifties, deep and gravelly | `battered` |
| Seven | Calm, flat, deep computer voice | `machine` |

In matches the same cast speaks, also through Qwen3-TTS (`tools/voice/units.yaml`): Scouts sound like Pip, Builders and most units like Tully, Tanks like Grist, machines and small flyers like Seven, and the match alerts are Control's.

**Marlow's static.** She is on the radio too, so each of her clips opens and closes with a short burst: about 150 ms before and 200 ms after, well under the level of her voice (start at -18 dB). The tool's standard `{static}` is 400 ms at -9 dB, too long and loud to hear on every line. Add the two bursts once, to her profile, so nobody has to type them into each line; that is a small change to `generate.py`. The other characters already open and close with a radio click or a burst.

**To keep a voice the same in every line and every later re-recording:**

- **Compare every take with approved ones.** Qwen3-TTS makes a slightly different speaker each time, so `pick_takes.py` makes several takes of a line and keeps the one closest to the takes John approved. The number of the take is stored, so the same clip can be made again.
- Keep the cast in one file, `tools/voice/tutorial.yaml`. A line names its character and never a voice or engine; `line_mood` there directs a single line, and `line_say` respells a word the voice gets wrong.
- One take per line: `inflections: ["flat"]`, and the mood its delivery hint gives. The unit lines are made in several versions and picked at random, which is wrong for dialogue.
- Set `pitchVariance: 0` and a fixed volume for these clips. Unit clips shift pitch a little on every play.
- Emotion comes from the words and the delivery hints, never from changing the voice.
- Changing a character's voice means re-recording all of that character's lines, in one go.
- Add a check that fails if a line has no clip, if its text has changed since the clip was made, or if two characters share a voice.

### Who talks when

**One rule: the newest line wins.** When a new line starts, whoever is speaking is cut off and the new line plays at once. The player's next action always gets its answer straight away, and nothing has to be heard before the mission can move on. The words that were cut off are never lost: they stay in the Comms panel (below).

A few lines matter too much to cut. The level script marks those as critical, and later lines wait for them.

```js
comms(S_SQUAD, BOTTOM);         // normal: the next line may cut it off
comms(S_WAVE_ONE, CRITICAL);    // same box, but it always plays to the end
```

| Playing now | New line | What happens |
|---|---|---|
| Normal | Normal or critical | The old line stops, the new one plays |
| Critical | Critical | The new one waits its turn. Critical lines play in order and are never skipped |
| Critical | Normal | The new one waits. If several are waiting, only the newest is spoken, and the rest go straight to the panel as text |
| Anything | A line from the same handler | It waits, so a conversation plays in order |

**Conversations.** Lines sent by one run of a handler belong together, so "Pip, then Marlow" plays as written. If another handler interrupts, the rest of that conversation is not spoken and goes to the panel as text. Without this, the old conversation would come back and cut off the new line. Three habits follow:

- A reaction that ends a step and the first line of the next step go in the **same** handler, reaction first.
- A line meant for later goes in its own `Timer` handler, not after a wait in the old one.
- A bit of colour that should not cut anybody off asks first: `if (speaking() === 0)`.

**When to use critical.** Only for alarms the player must act on, something that is about to be lost, and the last words before a win or a defeat. If everything is critical, we are back to a queue. An instruction is not critical: the player can cut it off by getting on with it, and the objective stays on screen.

**How a cut sounds.** The voice fades out over about 80 ms, and the new clip's opening static or click covers the join, like somebody else keying the radio. Closing a line by hand also stops its sound, critical or not.

**Where it is decided.** On the server, in the mission runtime, as the queue is today. It uses the clip length stored in the level file, never a report from the player's browser, so replays stay exact. A `commsWait` returns at once if its line is cut off.

**Pacing.** The words appear, half a second passes, the voice speaks, another half a second passes, and the next line may start. The game runs on meanwhile. The music is turned down from when the words appear until a second after the last voice. Every mission waits for the player to press Start before anything happens, as a browser plays no sound before a click.

### The Comms panel

Messages arrive as small toasts at the bottom of the screen: a portrait, a name and the words. They stack, newest at the bottom, and fade away. Touching one (hovering or clicking) opens the full panel, laid out like a chat window with every message so far. It replaces the old bottom message box, which showed one message and then forgot it. It is only for reading: there is no box to type in, and it never pauses or blocks the game.

```
   +------+ PIP                                       |   earlier: smaller, dimmed
   | face | There! Did you time that? Tell me you...  |

   +------+ SERGEANT MARLOW                           |   speaking now
   | face | One Scout's a rumour. Four's a patrol.    |
   +------+ Bring them all to the next pad.           |
            > Drag a box round them, then right-click |   on-screen help
                       [ Comms ]
```

| State | When | What it shows |
|---|---|---|
| **Quiet** | Nothing on show | A small "Comms" tab on the bottom edge, with a count of lines not yet seen |
| **Toasts** | A line arrives | Up to three small messages above the tab. Each fades 6 seconds after its line ends or is cut off |
| **Full panel** | The player hovers over or clicks a toast, clicks the tab or presses the key | Half the height of the map, scrolling through every message, with Skip, play-again and close buttons. Opened by hovering, it goes back when the pointer leaves; clicking in it keeps it open |

- **What is kept:** every line, spoken or not, with its speaker, mission time and on-screen help. Hints are kept too, marked "Hint", because their banner disappears. Modal messages and cutscene lines are kept as well.
- **Lines cut off or never spoken** show their full text at once, with a small mark. The player never sees half a sentence.
- **Listen again:** a small play button on each voiced line. It plays on that player's machine only and stops when a new line starts.
- **New lines while reading history** do not move the page. A "New message" button jumps to the latest.
- **After the mission** the history can still be opened from the end screen.
- **Speakers** each have a name colour as well as a portrait, and the name is always written out, so colour is never the only clue.
- **Key:** a new control the player can rebind. The panel takes no other keys, and clicks outside it go to the game.
- **Reduce motion:** no slide, typing or moving static. Voices still play.
- **Screen readers:** only the newest line is announced. The history is marked as a log.
- **Reconnecting:** the server sends the last 50 messages again.
- **Leave alone:** the `MODAL` box and cutscenes keep their own look.

**Dev controls:** Dev Options > Mission > Comms gets a Critical choice beside Bottom and Modal, and a "Send four" button (normal, normal, critical, normal) that shows an interruption, a wait and the history in one press.

---

## 4. Teaching the interface

The interface is taught along with the thing it is for: the Energy tile in the power mission, the minimap in the scouting mission. No mission opens with a tour of the screen. At most two new parts per mission step, and each one is **used**, not only pointed at.

| Part of the screen | What the player should learn | Taught | Used again |
|---|---|---|---|
| **Objectives** (top left of the map) | What to do next. Click the header to fold it | 1 | all |
| **Arrows at the screen edge** | They point to a marked spot that is off screen | 1 | all |
| **Comms panel** (bottom) | Who is talking. Open it to read or hear anything again | 1 | all |
| **Name at the top of the left pane** | Says what is selected or under the pointer | 1 | all |
| **Orders** (left pane) | Everything the selection can do, with its key on the button | 1 | all |
| **Units tile** (top bar) | Units owned out of the limit. Hover for a list by class; **click a class to select all of it**, Shift-click to add another | 1, one class | 4, mixed army |
| **Matter tile** (top bar) | Total, room left and change per tick. Hover to see each silo. **Red means it is falling** | 2 | 4, 7 |
| **Build Units and the queue** (left pane) | Click to queue, click a queued unit to cancel it for a refund | 2 | 3, 4 |
| **Build tabs** (left pane, Builder selected) | Categories open a panel beside the pane. Green ghost fits, red does not | 2 | 3 to 7 |
| **Selection bars** (left pane) | The selected units' own energy and cargo | 2, cargo; 3, energy | 4 |
| **Energy tile** (top bar) | Stored energy and change per tick for the whole base. **Hover for the full picture**: each grid, its storage and its generators | 3 | 5, 6 |
| **Gaps in the Energy bar** | Each piece is a separate grid. A gap means something is not connected | 3 | 6 |
| **World section** of the Energy list | Time of day, sun, wind and weather: what the generators will do next | 3 | 5 |
| **Control group buttons** (left pane) | Click to select a group, click again to jump to it | 4 | 5 to 7 |
| **Minimap** | The whole map as known. Click or drag to move the view | 5 | 6, 7 |
| **Sight and Radar buttons** (under the minimap) | Show what is in view now, and where radar has swept | 5 | 7 |
| **Alerts** (right side) | What just happened, such as an attack | 6 | 7 |
| **Modules button** (left pane) | Shows when a unit has broken parts that need repair | 6 | 7 |
| **Players table** (top right) | Score, units made and lost, kills | 7 | |
| **Docs button** | The Manual, any time | 7 | |

Left out on purpose: the Designer, the console, sliders a program adds, and the file buttons.

A lesson points at the screen with `point(UI_ENERGY)` and the like.

---

## 5. The missions at a glance

| # | File | Name | The one idea | Classes added to the menus | Map |
|---|---|---|---|---|---|
| 1 | `01-first-orders` | First Orders | Look, select, move, attack | none (four Scouts are given) | 40x40 |
| 2 | `02-groundwork` | Groundwork | Matter pays for everything | HQ, Harvester, Builder, Resource Silo | 48x48 |
| 3 | `03-power-up` | Power Up | Nothing works without energy | Power Pylon, Wind Turbine, Solar Array, Steam Plant, Small Energy Storage, Charging Pad, Light Factory, Scout | 48x48 |
| 4 | `04-call-to-arms` | Call to Arms | Build a force and win a fight | Vehicle Factory, Tank | 56x56 |
| 5 | `05-eyes-open` | Eyes Open | You cannot fight what you cannot see | Pathfinder, Radar Tower, Spotlight Tower, Mortar Truck | 64x64 |
| 6 | `06-hold-the-line` | Hold the Line | Defend a place | Laser Turret, Flak Turret, Repair Drone, Construction Tower | 48x48 |
| 7 | `07-full-drop` | The Full Drop | A real match, start to finish | everything above, plus Light and Medium extras | 56x56 |

Aim for 5 to 10 minutes each and 15 to 20 for mission 7. These are targets to check in playtests, not measurements.

**Where each skill is taught (T) and used again (u)**

| Skill | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| Camera, select, move | T | u | u | u | u | u | u |
| Attack and attack-move | T | | | u | u | u | u |
| Minimap | | | | | T | u | u |
| Harvesting, more harvesters | | T | | u | u | u | u |
| Placing buildings, building within sight | | T | u | u | u | u | u |
| Queueing units | | T | u | u | u | u | u |
| Power links and pylons | | | T | u | u | u | u |
| Night, storage, steam | | | T | | u | | u |
| Charging pads, flat units | | | T | u | | u | u |
| Rally points, control groups | | | | T | u | u | u |
| Fog, scouting, radar, spotters | | | | | T | | u |
| Turrets, repair, anti-missile | | | | | | T | u |

### Skipping a mission

Missions still open one at a time, but the player can skip the one they are on to reach a later stage.

- **Where:** a "Skip this mission" button on the mission's briefing, beside it in the campaign list, and on the defeat screen.
- **What it does:** opens the next mission and marks this one **Skipped**, not Completed. It can be played at any time. Skipping several means pressing it several times.
- **What it says first:** one line on what will be missed, for example "This one teaches power: linking buildings, night and charging."
- **Continue** goes to the next mission not yet played or skipped. The end screen counts only missions actually won.
- **Mission 7 has no skip.** There is nothing after it.
- Only campaigns that ask for it (`"skippable": true` in `campaign.json`), so the story campaign is unchanged.

What it means for the missions: **each one must stand alone.** Everything it needs is on the map, and earlier lessons it depends on get a one-line reminder from Marlow ("Remember: buildings need a link to have power").

### Numbers used below

Read from the engine on 2026-12-27. Check them again before building, as balance changes will move them.

| Class | Matter | Useful to know |
|---|---|---|
| Harvester | 90 | carries 40, 4.0 tiles/s |
| Builder | 160 | carries 40, 5.4 tiles/s |
| Scout | 80 | 4.7 tiles/s, sensor 6 tiles, gun range 4 |
| Pathfinder | 90 | 10 tiles/s, sensor 14, unarmed |
| Tank | 190 | cannon range 21 but sensor only 6; shells use matter |
| Mortar Truck | 220 | range 32, needs someone else to see the target |
| Repair Drone | 150 | repairs by itself when idle |
| Power Pylon | 140 | links up to 12 tiles; other buildings link at 1 tile |
| Wind Turbine / Solar Array / Steam Plant | 180 / 360 / 150 | solar gives nothing at night; steam needs a vent |
| Small Energy Storage / Charging Pad | 250 / 150 | |
| Light Factory / Vehicle Factory | 230 / 330 | |
| Resource Silo | 420 | holds 6000; the HQ holds 2000 |
| Laser Turret / Flak Turret | 240 / 230 | laser range 7; flak range 10, hits only missiles and aircraft |
| Radar / Spotlight / Construction Tower | 230 / 240 / 220 | |

A day lasts 120 seconds: dusk at 84, then night until 120. A unit with no energy breaks down after 60 seconds.

---

## 6. The missions

**Delivery hints.** Each line in `m<n>.mjs` has one, such as `warm` or `dry`. It picks how the line is said (`mood` in `tools/voice/tutorial.yaml`, set for each character). Pace is asked for in words too: there is no speed setting. Excited lines ask for a low, understated voice, or they come out high and over-eager.

**A line needs time before the mission ends.** Every ending line is critical. Use `commsWait` for the last one, then `win()` or `lose()`.

The maps and script notes below were written before building; "Changed while building it" has the last word.

### Mission 1: First Orders

**Goal:** the player can move the view, select one unit or several, move them and attack. There is no base, matter or power.

**Briefing:** "Four Scouts, one training range, nothing that can hurt you. Learn to give an order and see it carried out."

**Map (40x40, dry, midday, fog on)**

- Open ground, with a rock wall down column 26 and one gap at rows 17 to 22. East of the gap is the "canyon".
- Player: Scouts `Pip` (6,20), `Scout_Two` (5,18), `Scout_Three` (5,20), `Scout_Four` (5,22). `start: none`.
- Drones: six unarmed `Range Target` units (level class: light chassis, basic CPU, small motor, no program). Three on the range at (22,8), (24,8), (23,10); three in the canyon at (29,19), (32,21), (36,19).
- Regions: `Pad_One` (11,18, 4x4), `Pad_Two` (17,17, 6x6), `Range` (20,5, 6x8). Markers: `Range` (23,8), `Canyon_End` (36,20).
- Decorate the pads with scenery so they look like places, not only outlines.

**Cannot be lost:** the player's side is immune and the targets are unarmed. The script keeps the Scouts charged, since energy comes in mission 3.

**Built** on 2026-12-27: `scripts/tutorial/m1.mjs` holds the map, the lines and the script, and is the pattern for the other missions. Tests are in `packages/server/test/training01.test.ts` and `training.test.ts`. It has been won headless (in order, out of order and at full speed) and in Chrome with real clicks. No new player has tried it yet.

**Learned while building it**

- Keep marked places out of the bottom of the player's first view: the Comms panel covers about the lowest quarter of the map, in the middle. The second pad had to move for this.
- When one event can finish several steps at once, check for the ending first, or the lines of the skipped steps are all sent.

---

### Mission 2: Groundwork

**Goal:** the player understands matter: where it comes from, what it buys, and that more harvesters closer to a silo means more of it.

**Briefing:** "Everything you'll ever build is made of matter. Get some flowing."

**Map (48x48, dry, midday with the day cycle stopped, no enemies)**

- HQ in the north west, a small field beside it, and a much richer field to the east behind a low ridge with a wide pass.
- Player: `HQ` (6,6), a linked Solar Array, one Harvester `Harvester_One`, one Builder `Tully`. 700 matter, enough for two Harvesters and a Resource Silo (600).
- A ready-made pylon line reaches the rich field, so the silo site is linked and draws matter from the HQ. Without it the Builder would carry the 420 matter 40 at a time.
- Fields: home (14,7) and nearby, 2 fields of 1500; east (30,12) and nearby, 6 fields of 3000.
- Region: `East_Field` (25,7, 12x11). Marker: `East_Field` (30,12).
- Starters: HQ, Harvester, Builder, Resource Silo. Placed buildings (the array, the pylons) stay even though they are not listed.

**Script notes**

- Nothing can be lost, but matter can be wasted. If the silo is not built and `pool(F_YOU)` stays under 420 for a minute, `give(F_YOU, 200)` with a line from Marlow. This also covers a silo paid for but not finished, where the extra does no harm.
- `HARVESTED` counts matter taken from fields, so spending never lowers it. Use it, not `MATTER`, for totals.
- For the same reason its event fires only once. The total may pass 1500 before the last step, so the handler must record it in a variable, and the mission is won when both that and the Reassign step are done.
- The HQ can make another Builder if the player loses Tully, so also accept `count(F_YOU, C_BUILDER, R_EAST_FIELD) > 0`.
- To check: that three Harvesters reach 1500 in two to three minutes. If not, lower the target.

**Changed while building it**

- The base starts with its own silo and a Charging Pad. Without the silo, Harvesters went east by themselves and did the player's work; without the pad they ran flat after 200 seconds.
- Four small home fields instead of two, two pylons, and a slightly smaller building area, so any silo inside it is linked.

---

### Mission 3: Power Up

**Goal:** the player can read the power display, join buildings together, get through a night and keep units charged. This is the least familiar part of the game, so it gets a whole mission.

**Briefing:** "An outpost has gone dark. Nothing's broken. It isn't connected, that's all."

**Map (48x48, dry, wind held at 40 to 60, no enemies)**

- HQ (6,6) with a Solar Array (9,6), and an unlinked Light Factory `Outpost_Factory` at (19,7) with `energy: 0`.
- A steam vent about 5 tiles from the factory, and a second one further out.
- Player also has a Builder `Tully`, three Harvesters on a home field, and two Scouts at `energy: 20` parked near the outpost.
- Regions: `Outpost` (15,3, 12x12), `Vent` (5x5 round the first vent). Markers: `Outpost`, `Vent`.
- 1300 matter.
- Starters: mission 2's, plus those listed in section 5.

**Script notes**

- Tested headless with this HQ, array and factory layout: the factory builds nothing while unlinked. With a pylon at (13,8), the queued Scout is out about 7 seconds after the pylon is placed.
- A script cannot set the time of day, so time the Night step to the cycle: with `startTime: 0`, it is night when `time() % 1200 >= 840`. Start the step at the next dusk after Steam is done, and at once if it is already night.
- The HQ can also build Scouts, so `Produced` alone does not prove the outpost has power. Complete "Proof" when `count(F_YOU, C_SCOUT, R_OUTPOST)` goes above the number already there.
- Do not wait for the player to queue the Scout in "Try it". If they skip it, "Proof" still teaches the point.
- The stranded Scout: a third Scout waits just outside the outpost, and `setEnergy(U_STRANDED, 0)` empties it. It is rescued when it moves into `R_OUTPOST`. It breaks down after 60 seconds without energy, so mark the objective FAILED if that happens and carry on.
- To check: that a steam vent inside the outpost region cannot be blocked by another building.

**Changed while building it**

- A Steam Plant can be placed anywhere, but only makes power on a vent. The step needs one on the vent itself, and the hint says so.
- The night step starts at dusk or after 5 seconds, whichever comes first, so there is always something to do next.
- The stranded Scout appears 15 seconds into the charging step. The win waits until it is rescued or lost.

---

### Mission 4: Call to Arms

**Goal:** the player turns an economy into a force, gathers it, keeps it together and wins a fight with it.

**Briefing:** "The drones have a small outpost to the south east. It won't stay small."

**Map (56x56, dry, day cycle on)**

- Player base in the north west: HQ, two Solar Arrays, Wind Turbine, Small Energy Storage, Charging Pad, Resource Silo, three Harvesters, a Builder `Tully`, all linked. 800 matter.
- A muster ground outside the base, then a road south east with a wide choke half way.
- Drone outpost near (44,44): two Laser Turrets, four `Training Drone` units, one Charging Pad and a Wind Turbine `Outpost_Turbine`.
- Regions: `Muster` (18,16, 8x8), `Choke`, `Drone_Outpost` (38,38, 13x13). Markers: `Muster`, `Choke`, `Drone_Outpost`, `Home`.
- Starters: mission 3's, plus Vehicle Factory and Tank.

**Lose:** `Destroyed { unit: U_HQ }`.

**Script notes**

- The skirmish is `spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_CHOKE, 2, 1)` then `orderGroup(1, ATTACK, MK_HOME)`, sent when Muster is done, or after 5 minutes.
- Do not lock the assault behind the Tanks. In headless tests three Scouts beat one Laser Turret (two survived) and five lost only one, so a player who attacks early with a big group should be allowed to win.
- Tanks fire shells made of matter and refill at a silo by themselves. Add a `hint` the first time a Tank is built.
- To check: that two Tanks and six Scouts beat the whole outpost comfortably. Aim for a win with half the force left.

**Changed while building it**

- The outpost's turrets are at 60% health. Two Tanks and six Scouts win from every approach tried, losing about half.
- Only the turrets and drones must be destroyed. Tanks built at the HQ count too.

---

### Mission 5: Eyes Open

**Goal:** the player scouts before attacking, uses the minimap, and learns that long-range weapons need a spotter.

**Briefing:** "No sunrise today, three lost beacons, and something dug in behind the ridge. Find it before it finds you."

**Map (64x64, dry, wind 50 to 70)**

- Held in the dark: `dayCycle: false`, `startTime: 100`. Sight is shorter and solar gives nothing, so the base runs on Wind Turbines, a Steam Plant and storage.
- Pip starts here in a Scout, named `Pip`. Pathfinders currently use the same voice as Tully, so she stays in a Scout unless that is changed (section 7, item 12).
- Base in the south west with a Light Factory, a Vehicle Factory and four Harvesters. 1000 matter.
- Rock ridges split the map into lanes. Three ruined relays mark the beacon sites, well apart.
- Drone camp in the north east behind a ridge: three Laser Turrets, six Training Drones. Two single drones patrol the lanes with `patrol()`.
- Markers: `Beacon_One`, `Beacon_Two`, `Beacon_Three`, `Ridge`, `Camp`. Regions: `Ridge` (the overlook), `Camp`.
- Starters: mission 4's, plus Pathfinder, Radar Tower, Spotlight Tower and Mortar Truck.

**Lose:** `Destroyed { unit: U_HQ }`.

**Script notes**

- Give each beacon its own `Seen` handler, using the id its `poi()` call returned, so the count is right in any order.
- `Seen` is never raised with the fog switched off. The dev tools can turn fog off, so test with it on.
- Mortar Trucks are slow (1.4 tiles/s). Keep the firing position within about 20 tiles of the Vehicle Factory.
- To check first, before building the map: that a mortar order on a spotted turret feels good to play. If not, drop the Artillery and Spotter steps and finish with a normal assault. The mission still works on scouting alone.

**Changed while building it**

- **The mortar and spotter steps are in** (2026-12-27, after being left out until artillery could fire at what an ally sees). The line `assault`, which stood in for them, is gone.
- **The spotter is a Pathfinder.** A Scout sees too little in the dark to watch a turret from outside its reach, so Pip does not count and `pip_sees` is not used. The overlook (`Ridge`) is a marker south west of the pass.
- The camp objective appears once the Pathfinder is on the overlook, or as soon as a turret is destroyed.
- The eastern patrol's lane is further south east, so it cannot find a Pathfinder on the overlook.
- The camp's turrets are weakened (60% health, little energy). Nothing attacks the player's base.

---

### Mission 6: Hold the Line

**Goal:** the player defends a place: powered turrets at a choke, repair, and the right answer to missiles.

**Briefing:** "The ridge beacon guides every pod on this range. The drones want it gone."

**Map (48x48):** reuse The Gauntlet's hand-drawn terrain, a rock wall across the middle with three narrow gaps.

- Close two of the gaps with rock, so there is one clear place to defend. The third wave opens a second gap with `terrain()`.
- Player base in the north west, already linked, with four Harvesters, a Builder `Tully`, a Tank `Grist` and a Light Factory. 1200 matter.
- `Ridge_Beacon` (a Power Pylon) at (24,14), linked to the base through a second pylon so turrets near it have power.
- No drone base. Waves spawn at the `Drone_Gate` marker (36,33).
- Regions: `Mid_Gap`, `East_Gap`, `Beacon_Hill`.
- Starters: mission 5's, plus Laser Turret, Flak Turret, Repair Drone and Construction Tower.

**Lose:** `Destroyed { unit: U_RIDGE_BEACON }` or `Destroyed { unit: U_HQ }`, each playing its lines and then calling `lose()`. The preset `destroy-named` defeat ends the mission at once, with no time for a line.

**Waves (first guess, tune by playing)**

| Wave | Units | Sent |
|---|---|---|
| 1 | 4 Training Drones | 20 seconds after the turrets are up, or after 4 minutes |
| 2 | 8 Training Drones | 20 seconds after the Repair Drone, or 2 minutes after wave 1 ends |
| 3 | 6 Training Drones and 3 Rocket Trucks | 30 seconds after the Flak Turret, or 3 minutes after wave 2 ends |

**Script notes**

- `spawn(..., group)` with `orderGroup(group, ATTACK, MK_BEACON)` works for a `scripted` faction, including starter classes such as the Rocket Truck, and the wave destroys the beacon. Tested headless with the preset defeat, not yet with the scripted one.
- Check waves with `groupSize(n) === 0` from an `Every { ticks: 10 }` handler, and only once that wave has been sent.
- Turrets may be placed just outside the region. Make `Mid_Gap` generous on the player's side.

**Changed while building it**

- Waves are 4 drones, then 7, then 4 with 2 Rocket Trucks: smaller than planned.
- The Flak Turret must stand in the gap. It can be lost without a Repair Drone.

---

### Mission 7: The Full Drop

**Goal:** the player plays a complete match on their own. It starts as real matches do: a pod lands, and the Builder raises the starting base.

**Briefing:** "No more range walls. You drop, you build, you win. I will only speak up if you need me."

**Map (56x56):** reuse Making a Stand's terrain, with player and enemy in opposite corners and shared fields in the centre. Normal day cycle, mild weather allowed (dry and clear, with some rain).

- Player: `start: drop` at (6,6).
- Enemy: `bot` faction with a base at (47,47), the easiest skill (0), and `aiNoAttack(F_X, 3000)` so the first five minutes are quiet.
- Starters: everything from missions 1 to 6, plus Heavy Factory, Energy Storage, Lancer, Rocket Truck, Flak Truck, Hawk and Shield Tower to discover. Leave out the rest.

**The starter list must include everything the pod's Builder raises:** Solar Array, Wind Turbine, Charging Pad and Power Pylon, as well as HQ, Small Energy Storage, Harvester, Scout and Builder. A class left out is skipped without a message, and the player lands with half a base (tested).

**Objectives**

| Objective | Done when |
|---|---|
| Destroy the drone base | No enemy units or buildings left: win |
| Keep your headquarters standing | FAILED and `lose()` on `Destroyed { unit: U_HQ }` |
| Optional: have six Harvesters | `Held { what: UNITS, class: C_HARVESTER, atLeast: 6 }` |
| Optional: claim the centre with a silo | `Built { class: C_RESOURCE_SILO, region: R_CENTRE }` |

**Script notes:** a class count needs one `count()` call per class, so "fighters" is a short sum. `Damaged { unit: U_HQ }` gives the first hit. For "never seen", put a `poi` on the enemy base at the start and ask `poiShown(id)`.

**Changed while building it**

- The opening scene lets the game run, so the pod lands while the lines play. It uses `comms`, because `say` cannot carry a voice.
- 8 Tanks won in about 8 minutes, 12 in about 10 (scripted player). A player who does nothing is safe for 10 minutes and loses at about 11.

---

## 7. Still worth having

Not rechecked against the code on 2027-01-01.

| # | Change | Why | Until then |
|---|---|---|---|
| 8 | **Hide the Designer and the "Your designs" choice** in a level with `designs: 0` | Both are distractions here | The parts lists should be empty (not checked in a browser), but the buttons are still there |
| 9 | **Warn in the editor** when `starters` leaves out a class the drop pod needs, and when `victory: script` has no `lose()` | Both mistakes are silent today | Checklist in section 8 |
| 10 | **Read a unit's or network's energy** from a script | Mission 3 can only check that things were built, not that they are powered | A finished Scout stands in as proof of power |
| 11 | **Portraits** for the six characters | A face makes a voice easier to follow | The static screen |
| 12 | **Give the Pathfinder the scout voice** | It is a scouting unit but speaks with the Builder's voice, so Pip cannot drive one | Pip stays in a Scout |

Item 12 changes a starter unit, so check whether players with saved designs would be asked to merge it.

## 8. Checklist for a mission

- [ ] Headless test: it can be won by doing the steps in order.
- [ ] Headless test: with no input, no objective completes and the mission is not won (fallback timers may still send a wave).
- [ ] Headless test: doing the steps out of order does not block it.
- [ ] Headless test, missions 4 to 7: losing the HQ ends it.
- [ ] No script problems, and one trigger entry per handler.
- [ ] Every line belongs to one of the six characters, says no key or changeable number, and has a clip in that character's voice.
- [ ] Each interface part listed for the mission in section 4 is pointed at and used.
- [ ] Makes sense to someone who skipped the mission before it.
- [ ] Starter list checked against the steps, and against the drop pod for mission 7.
- [ ] Played in Firefox and Chrome by a person, and once with Reduce motion on.
- [ ] Watched a new player try it without help. Note where they stop.

**If the archived tutorial is ever deleted**, move the coverage of these tests first: `firstSteps`, `makingAStand`, `relayRun`, `theGauntlet`, `campaign`, `mission` and `missionGaps` in `packages/server/test/`, with `tutorialHarness.ts`. Its build scripts are `scripts/build-first-steps.mjs` and `scripts/build-tutorial-levels.mjs`.

## 9. Decisions

**Decided by John, 2026-12-27**

- The new missions fully replace the current tutorial.
- Seven missions is right. Players can stop and come back.
- Missions are not all open from the start. Instead the player can skip one at a time (section 5).
- The interface is taught along the way (section 4).
- Characters have written descriptions and one fixed voice each (section 3).
- The six characters are approved as written, including Seven as a comic opponent.
- Old maps, Relay Run included, are archived instead of deleted, so tests can still use them (`"archived": true` in `campaign.json`).
- Human characters use contractions. Seven, being a machine, never does.
- A new line cuts off the one playing, unless the script marks that one as critical. Every message stays readable in a chat-style panel at the bottom of the screen (section 3).

## 10. Left for the Advanced Tutorial

The Designer (chassis, modules, cost and mass), the library and deck, programs in the graph and text views, orders and events, and radio links. Also the units and buildings that need more background: shields and the Dome Projector, railguns, ion guns, drone carriers, flamethrowers, smoke, legs, water and lava drives, and the Titan Works.
