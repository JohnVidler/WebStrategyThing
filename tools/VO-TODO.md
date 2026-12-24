# VO-TODO: unit voice lines

Hand-over for whoever picks up the voice work next. Written 2026-12-24 from a planning session (nothing was edited then, and
no audio was listened to). Read first: `packages/engine/src/game/voice.ts`, the 2026-12-24 entries in `PROGRESS.md`,
`tools/voice/README.md` and `tools/voice/voices.yaml`, and `SOUND_EVENTS.md`.

Format of lines below: `text` (emotion; notes). **[CB]** = Chatterbox only (needs `{groan}`, `{sigh}`, `{fear}`, `{gasp}`
and the like). Everything else can be Kokoro.

## 0. Status (2026-12-24, second pass)

- **Section 3 (generator) and section 4 (line pool) are done** in `tools/voice/` (details in `PROGRESS.md`, "Voice line pool"). Left open
  there: listening to the clips and tuning the robot settings and voices by ear, which only a person can do.
- **Section 2 is done** (see `PROGRESS.md`, "Unit voice lines in the game"): speakers, `setVoice`, `VoiceCharacter`, the 12 new lines with their events and blocks, protocol, manifest, dev tools. Not as planned: the Wasp keeps no CPU (a drone design is CPU-less by definition); the engine voices program-less drones itself. Open: listening, the manual section, "no path" order_invalid.
- Decisions taken in the generator pass: the human speakers' emotion lists are marine `neutral, eager`; veteran `neutral, bored, tired,
  annoyed, concerned`; operator `neutral`; robots `robot` only (neutral was added for the veteran so it gets the plain lines too).
  Chatterbox-only lines are limited to marine and veteran. The voices `am_onyx` (machine) and `af_sky` (drone) are untried guesses.

## 1. Decisions made

1. **A large pool of optional lines.** Lines are append-only categories (`VoiceLine`); unit scripts choose which ones to
   use. Each category holds many clips, and the game picks one at random.
2. **A fixed speaker per unit, encoded in the tag**: `voice.<speaker>.<line>` (for example `voice.marine.order.move`,
   `voice.drone.done.build`). The cue carries the speaker id, so the client never needs class knowledge, and a unit's
   voice cannot change mid-match unless its script changes it on purpose.
3. **Voice is decoupled from unit class.** The voice is chosen by the unit's **script** (the voice control being added by
   another agent; see section 2), not by the class design, so a player-defined unit can use any voice. There is no
   "has a rotor, so robot" auto rule. Built-in templates name their own voice instead (Wasp, Hawk: `drone`; Hive: `machine`).
4. **Two robot speakers**: `machine` (heavy: Hive) and `drone` (light: Wasp, Hawk and other flyers). Kokoro only.
5. **Wasps get a minimal program** (CPU part plus the voice block), so everything uses the same framework. Wasps
   currently have no CPU and an empty program (`WASP_CLASS`, `content.ts` near line 247), so they cannot speak at all.
6. **Each speaker has its own temperament** (a restricted emotion set), so a character stays consistent.
7. **Write each line once** with `tags: ["voice.order.move"]`; the generator expands it to
   `voice.<profile>.order.move` for each profile the line applies to. Robot-only wording uses the `profiles:` filter.

Facts to keep in mind:

- Hive is **not** a flyer (`chassis.heavy`, `motor.large`); Wasp and Hawk have `rotor`. Only Hawk runs a program today.
- Only units speak. Building orders and jobs a unit chose itself never do (the front order's Player flag is the check).
- Chances today: orders always (one speaker per group), done 75%, hit 5%, badly hurt 15%, death 30%
  (`VOICE_CHANCE_PERCENT`). With these odds, repeats are noticeable unless a category has many variants.
- Unit cooldowns: done 2 s, hit 8 s, badly hurt 15 s; per player: 3 lines per tick at most.

## 2. Engine, protocol and scripts (blocked on the other agent's voice control)

The other agent is adding voice control to unit scripts. At the time of writing it had **not landed** (`VOICE_SETTING` in
`flow/blocks.ts` was still an on/off toggle, and `voice.ts` and the `voice()` call had no speaker). Re-read their change
before starting any of this, and keep to their names.

- [ ] **Speaker ids**: an append-only table (like `VOICE_LINE_TAGS`) with script constants (`VOICE_MARINE`, `VOICE_VETERAN`,
  `VOICE_OPERATOR`, `VOICE_MACHINE`, `VOICE_DRONE`; `UNIT_API` and `members.ts` rules from `AGENTS.md` rule 10). An
  unknown id falls back to the default speaker (validate it: a crafted cue must not name a speaker that is not there).
- [ ] **Cue and protocol**: add `speaker` to `VoiceCue` and to `{ t: 'voice', ... }` in `net/protocol.ts`; the client
  plays `voice.<speaker>.<line>` (`client/src/main.ts`, `case 'voice'`).
- [ ] **Manifest**: `voice.<speaker>.<line>` tags with `use` falling back to the default speaker's tag, so a missing voice
  is never silent. Order lines stay `positional: false`. Decide whether the generator writes a separate manifest or
  appends a generated block (not checked whether manifests can be split).
- [ ] **Built-in scripts name their voice**: Wasp, Hawk: `drone`; Hive: `machine`; ground units: a fixed human voice per
  template, or a spread. Unset falls back to one default human speaker.
- [ ] **Wasp minimal program**: a CPU part and the `VoiceLines` block. This changes Wasp cost, mass and power draw (a
  rebalance: say so in `PROGRESS.md` and the changelog, cautious tone, see `AGENTS.md`). A Hive can field many
  Wasps, each now running a script every tick: **`engine/test/perf.test.ts` budgets must still pass**; measure before
  and after.
- [ ] **New line categories** (append only; the dev command validates 1..64, so check the cap; section 4): select,
  select_spam, spawn, flat, low_energy, revived, order_invalid, cargo_full, no_ammo, enemy_spotted, idle, kill. Add the
  matching script constants, `VoiceLines` block settings and events where one is missing.
- [ ] **Dev tools** (`AGENTS.md` rule 9): the Voice tab needs a speaker control and a button per new line; cover it in
  `server/test/dev.test.ts`.
- [ ] **Tests and fixtures**: `engine/test/voice.test.ts` for speaker ids and fallback; the fixture tests already
  failing on purpose (`flow-host-golden`, `hosts.test.ts`, `design-stores.test.ts`) need regenerating once the owner
  agrees. Do not regenerate `flow-host-golden.ts` before then.
- [ ] **Changelog** only when something is audible; **TODO.md** gets the "listen to it" checks.

## 3. Generator (`tools/voice/`)

- [x] **Tag expansion**: a line's `tags` are written once and expanded per profile to `voice.<profile>.<tag>`
  (profile name = speaker id). Keep old `tags` working for non-voice sounds (the current test lines use `order.move`,
  `combat.damage_critical` and `alert.under_attack`; retag the ones that should be voice lines).
- [x] **Per-profile emotions** (`emotions:` on a profile) so each speaker keeps one character. Suggested:
  marine: neutral, eager; veteran: bored, tired, annoyed, concerned; operator: neutral; machine and drone: `robot`.
- [x] **Per-profile wording**: robot lines use `profiles: ["machine", "drone"]`; human lines exclude them.
- [x] **New effects in the radio stage** (numpy/scipy; check `requirements.txt` first, no new dependency without a
  pinned version and a note in `PROGRESS.md`): `vocoder` (the main one: ~16 to 20 bands over a fixed-pitch saw carrier;
  it flattens the pitch, which Kokoro cannot do itself), `ring` (a sine of 60 to 150 Hz at a partial mix), `comb`
  (2 to 6 ms, feedback about 0.5), `decimate_hz` (hold samples down to 8 to 11 kHz, besides the existing `bits`).
- [x] **Robot radio events**: presets `chirp`, `servo`, `ping` in the event system (`event:`), for prefixes and suffixes.
- [x] **Starting settings** (untuned; judge by ear and adjust):

```yaml
radio:
  machine:                     # Hive, heavy carriers: lower, slower, hollow
    highpass_hz: 250
    lowpass_hz: 4500
    vocoder: { bands: 20, carrier: saw, carrier_hz: 95, mix: 0.9 }
    ring: { hz: 70, mix: 0.25 }
    comb: { ms: 4, feedback: 0.45 }
    bits: 10
    noise_db: -50
  drone:                       # Wasp, Hawk, other flyers: smaller, quicker, buzzier
    highpass_hz: 400
    lowpass_hz: 5200
    vocoder: { bands: 16, carrier: saw, carrier_hz: 165, mix: 0.95 }
    ring: { hz: 110, mix: 0.35 }
    decimate_hz: 9000
    bits: 9
profile:
  machine: { voice: <pick by listening>, radio: machine, speeds: [1.05] }
  drone:   { voice: <pick by listening>, radio: drone,   speeds: [1.15] }
emotion:
  robot: { inflect_scale: 0, replace: [["!", "."], ["?", "."]] }   # no pitch tick, no questions
```

- [x] **Robot voices**: audition the Kokoro voices (`npm run voice -- --list-voices`) for a low one (`machine`) and a
  light one (`drone`) before fixing them. Keep both **Kokoro-only**: a Chatterbox clone adds humanity and its
  groan/sigh tags break the machine character.
- [x] **Tests**: `tools/voice/test_generate.py` for tag expansion, per-profile emotions and each new effect (check
  deterministic output, the pitch on a pure tone, the level envelope).
- [ ] **Not listened to yet**: everything so far (inflection, emotion approximations, cut-off static, radio events).
  The robot settings above need the ear most.

## 4. Line pool

Target: 8 to 12 variants per category per speaker for orders, selection and done lines, 4 to 6 for hit, badly hurt and
death. Roughly 5 speakers x 30 categories x 8 clips is about 1,200 clips: measure the file size and the generation time
before committing to all of it. Keep unit lines under about 1.5 s (a unit may speak again after 2 s).
The text below is for the human voices (`marine`, `veteran`, `operator`); robot wording is in 4.4.

### 4.1 Orders (`voice.order.*`, always plays, one speaker per group)

**order.move**
- "Moving!" (neutral, eager)
- "On the way..." (tired)
- "En route." (neutral, bored)
- "Moving to target." (neutral, eager, annoyed)
- "Heading out." (neutral)
- "Understood. {roger}" (neutral)
- "{beep} Moving out. {squelch}" (neutral)
- "Are we sure about that?" (concerned, tired)
- "{sigh} Ugh. Fine." (**[CB]**)
- "Copy that." (neutral)

**order.attack**
- "Engaging!" (eager)
- "Weapons free." (neutral)
- "Target acquired." (neutral)
- "Moving to engage." (neutral)
- "Taking the shot." (neutral)
- "Let's go hunting." (eager)
- "{angry} With pleasure." (**[CB]**)
- "Locked on." (neutral)

**order.stop**
- "Holding." (neutral)
- "Standing by." (bored)
- "Halting." (neutral)
- "Holding position." (neutral)
- "Powering down... for now." (tired)
- "Waiting on you." (bored, annoyed)

**order.harvest**
- "Heading to the field." (neutral)
- "Gathering matter." (neutral)
- "Off to collect." (neutral)
- "More matter, coming up." (eager)
- "Back to the grind." (tired, bored)
- "Harvest underway." (neutral)
- "{sigh} More digging." (**[CB]**, tired)

**order.dock**
- "Returning to base." (neutral)
- "Heading to the dock." (neutral)
- "Dropping off." (neutral)
- "Bringing it home." (neutral)
- "Docking." (neutral)

**order.charge**
- "Heading to charge." (neutral)
- "Running low, going to charge." (concerned)
- "Need a recharge." (tired)
- "Charging up." (neutral, eager)
- "Off to the pad." (neutral)

**order.build**
- "On it." (neutral)
- "Construction underway." (neutral)
- "Building." (neutral)
- "Starting the site." (eager)
- "Laying foundations." (neutral)
- "I'll have it up in no time." (eager)
- "Heading to the site." (neutral)
- "{sigh} Another one?" (**[CB]**, tired)

**order.supply**
- "Supplying energy." (neutral)
- "Power's on the way." (neutral)
- "Hold on, I'm coming." (concerned)
- "Sending a charge." (neutral)
- "Sharing power." (neutral)

**order.repair**
- "On my way to patch you up." (neutral)
- "Repairing." (neutral)
- "Hold still." (neutral)
- "Coming to help." (concerned)
- "Medic on the way." (eager)
- "Let's get you fixed." (neutral)

### 4.2 Combat (positional, rare)

**hit**
- "{groan} I'm hit!" (**[CB]**)
- "{angry} Taking fire!" (**[CB]**)
- "Contact!" (neutral)
- "Ow!" (neutral)
- "Under fire!" (neutral)
- "They're shooting at me!" (annoyed)
- "{groan} That hurt." (**[CB]**)
- "Armour's holding!" (eager)

**badly_hurt** (last quarter of health)
- "I'm badly hurt!" (concerned)
- "{fear} It's gonna... it's gonna blow!" (**[CB]**)
- "Systems failing!" (concerned)
- "Need repairs, now!" (concerned)
- "Critical damage!" (neutral)
- "I can't take much more!" (concerned)
- "Medic! Medic!" (concerned)
- Cut off: "{fear} It's gonna... it's gonna bl-{static}" (**[CB]**, the `cut:` example already in `voices.yaml`)
- Cut off: "Armour's gone, I'm... {static}" (neutral, `cut:`)

**death** (last words)
- "{groan} Tell them... I tried." (**[CB]**)
- "Aah!" (panicked; "Argh" synthesises oddly, so it was replaced)
- "No... no no no!" (concerned)
- "Signal lost... {static}" (neutral, `cut:`)
- "I'm going down!" (neutral)
- "It's... been an honour." (tired, **[CB]**)
- "{gasp} Not like this!" (**[CB]**)
- A recorded scream or radio crackle through the `sample` engine also fits (see the commented `death-cry` example in `voices.yaml`).

### 4.3 Done lines (positional, 75% by default, once at the end of a queued run)

**done.move**: "Arrived." / "In position." / "At the destination." / "Made it." (tired) / "Here, boss. Now what?" (bored) / "Standing by."

**done.attack**: "Target neutralised." / "Hostile down." / "Area clear." / "Got 'em." (eager) / "That's that." (bored) / "Threat eliminated."

**done.harvest**: "Hold full." / "Cargo's loaded." / "Field's tapped out." (tired) / "That's all of it."

**done.dock**: "Cargo delivered." / "Dropped off." / "Silo's got it." / "Unloaded." (bored) / "Matter delivered."

**done.charge**: "Fully charged." (eager) / "Batteries full." / "Back to a hundred percent." (eager) / "Ready to roll."

**done.build**: "Construction complete." / "All done." / "Built. What's next?" (eager) / "It's standing." (tired) / "Site's finished."

**done.supply**: "Power transferred." / "You're back online." / "Energy delivered." / "That should hold you."

**done.repair**: "Repairs complete." / "Good as new." (eager) / "All patched up." / "Fixed. Try not to get hit again." (annoyed, bored) / "You're welcome." (annoyed)

### 4.4 Robot wording (`machine` and `drone` only; Kokoro, emotion `robot`, no sighs, groans or contractions)

- **order.move**: "Acknowledged." / "Executing." / "Vector set." / "Proceeding." / "Route accepted."
- **order.attack**: "Target locked." / "Engaging." / "Firing solution ready." / "Hostile marked." / "Weapons active."
- **order.stop**: "Halting." / "Holding position." / "Idle." / "Awaiting input."
- **order.harvest**: "Collection started." / "Proceeding to field." / "Matter acquisition active."
- **order.dock**: "Returning to dock." / "Delivery route set."
- **order.charge**: "Seeking charge." / "Power low. Recharging." / "Heading to charger."
- **order.build**: "Construction started." / "Assembling." / "Site accepted."
- **order.supply**: "Transferring energy." / "Power link established."
- **order.repair**: "Repair sequence started." / "Proceeding to damaged unit." / "Initiating repairs."
- **hit**: "Damage sustained." / "Impact detected." / "Hull breach." / "Taking fire."
- **badly_hurt**: "Hull integrity critical." / "Warning. Systems failing." / "Structural damage severe." / "Damage exceeds limits."
- **death**: "Systems failing... {static}" / "Shutting down." / "Power core... critical." / "Signal lost." (with `cut:`)
- **done.***: "Task complete." / "Cargo delivered." / "Position reached." / "Target destroyed." / "Repairs finished." / "Charge complete." / "Construction complete."
- **Drone only** (small swarm flavour): "Unit online." / "Swarm ready." / "Standing by." / "Buzzing in."
- **Hive only** (carrier flavour): "Drone bay ready." / "Launching drones." / "Recalling drones." / "Hive online."

### 4.5 Events with no `VoiceLine` yet (each is a new engine category: section 2)

| Proposed line | When | Candidate texts |
|---|---|---|
| select | the player selects a unit (very frequent: many variants, low chance) | "Yes?" / "Ready." / "Reporting." / "Awaiting orders." / "Go ahead." / "Standing by." / "What now?" (annoyed) |
| select_spam | the same unit clicked repeatedly | "Stop poking me." / "I'm busy." / "Yes, yes, I'm here." / "Do I have to?" |
| spawn | the unit leaves the factory (`unit.spawn`) | "Reporting for duty." / "Online." / "Fresh off the line." / "Systems nominal." / "Ready." |
| flat | out of energy (`unit.flat`) | "I'm out of power." / "{sigh} Running on empty." (**[CB]**) / "Lights are dimming..." / "Need a charge." / "Power's gone." |
| low_energy | before flat, if a threshold is added | "Energy low." / "Battery's getting low." / "Running thin on power." |
| revived | supplied after going flat (`unit.revived`) | "Back online!" / "Thanks, that was close." / "Systems restored." / "Power's back." |
| order_invalid | an order refused (`order.invalid`) | "Can't do that." / "No path." / "That's not possible." / "Negative." / "Not from here." |
| cargo_full | a harvester full with nowhere to go | "Hold's full." / "Nowhere to put it." / "Cargo's full, need a dock." |
| no_ammo | resupplied units (Tank, Rocket, Artillery, Mortar, Howitzer) | "Out of ammo." / "Empty!" / "Need a resupply." / "Magazine's dry." |
| enemy_spotted | first sight of an enemy | "Contact!" / "Enemy in sight." / "Hostiles ahead." / "We've got company." / "I see them." |
| idle | idle for a long time | "Anyone there?" / "Awaiting orders." / "I'm getting bored." (bored) / "Hello?" / "Is that it?" (bored) |
| kill | after a kill or a kill of something big (long cooldown) | "Got one!" / "Down you go." / "That's one." / "Next!" |

Robot versions of the above: short and flat ("Online.", "Power depleted.", "Ammunition exhausted.", "Hostile detected.",
"Awaiting orders.", "Order rejected.", "Cargo capacity reached.", "Target eliminated.").

Per-class flavour (optional, only via the script's voice choice): flak "Air contact!", smoke "Smoke out!", disruptor
"Jamming!", longbow "Charging railgun...", howitzer "Fire for effect!", medic lines for repair units.

### 4.6 Operator / announcer (profile `operator`, light `comms` link; global, not unit barks)

These belong to `alert.*`, `building.*` and `match.*` tags in `SOUND_EVENTS.md`, not to unit voice lines.

- alert.under_attack: "Our units are under attack." / "Contact on the field."
- alert.base_under_attack: "Base under attack." / "Structures taking damage."
- alert.low_power: "Power is low."; alert.power_out: "Power is down."; alert.power_restored: "Power restored."
- alert.low_credits: "Matter reserves low."; alert.unit_cap: "Unit limit reached."
- alert.unit_lost: "Unit lost."; alert.building_lost: "Structure lost."
- building.complete: "Construction complete."; building.silo_full: "Silo full."
- match.victory: "Mission accomplished." / "All objectives secured."; match.defeat: "Mission failed." / "We have lost the field."

## 5. Open questions

- What exactly is "voice control" in the other agent's work (a block setting, a call argument, or both)? Everything in
  section 2 is worded to fit it; adjust once it lands.
- One fixed human voice per built-in template, or a spread across `marine`, `veteran` and `operator`?
- Final category cap and total clip count (size on disk and generation time are unmeasured estimates).
- Which shipped (`assets/core/sound/voice/`) versus local-only clips, and the licence and credit entries per voice (the
  README's "nothing is wired in automatically" section).
