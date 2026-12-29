# Sound event tags

Tags a sound manifest entry can attach to. Several entries on one tag: pick one at random per trigger.

A sound entry's `filename` is its path inside the sound folder, with or without a leading `sound/`. It may be flat (`sound/gun.mp3`) or in subfolders. In `assets/core/sound`:

- `voice/<line>/<delivery>/<engine or prefix>/` holds the generated unit and operator voices, and `chatter/<line>/…` the radio chatter (`tools/voice`).
- `ui/` holds the interface beeps, made by `tools/voice/ui_beeps.py` (change a beep there, run it, then `npm run assets:lock`).
- `campaign/<campaign>/<level>/` holds a level's own sounds (its mission lines); one used by several levels of a campaign sits in `campaign/<campaign>/`, and one used by several campaigns in `campaign/`.

Manifest: the existing JSON array, with two kinds of entry.

```json
[
  { "file": "ui-authorised.mp3", "name": "UI Authorised", "author": "Jurij", "License": "Pixabay License", "url": "...",
    "tags": ["ui.confirm", "match.start"], "volume": 1.0 },

  { "tag": "ui.cancel",     "use": ["ui.click"] },
  { "tag": "match.victory", "use": ["sting.victory"] },
  { "tag": "order.move",    "use": ["order.acknowledge"], "only": true }
]
```

- **Sound entry** (has `file`): plays on every tag in `tags`. One file may serve many tags; many files may share a tag.
- **Reference entry** (has `tag` and `use`): the tag also plays whatever the tags in `use` play. Pools are merged, so the random pick runs over the tag's own sounds plus the referenced ones. Add `"only": true` to ignore the tag's own sounds and use just the references.
- References chain (`a` uses `b` uses `c`) and may point at any tag, including ones with no sounds of their own. A cycle is reported when the manifest loads and the loop is cut.
- Credits keep working: only sound entries carry author/licence, so reference entries are skipped when listing them.

Naming: `group.event`. Falling back to a parent tag is automatic (see below), so references are for reuse across unrelated tags.

"Source" notes where the game already has a hook: **sim** = `SimEvent` / simulation state, **msg** = server message in `protocol.ts`, **ui** = client DOM/UI code, **new** = needs a new event emitted (not available today).

## 1. Menus and UI (out of game)

| Tag | Trigger | Source |
|---|---|---|
| `ui.click` | Any button press, generic | ui |
| `ui.confirm` | Primary/positive action (Start, Create, Save, Join) | ui |
| `ui.cancel` | Back, Close, Cancel | ui |
| `ui.hover` | Pointer enters a button (keep very quiet) | ui |
| `ui.error` | Refused action, invalid input, `error` message | msg `error` |
| `ui.notify` | An `ok` or `info` alert pops in (warnings and errors have sounds of their own) | ui |
| `ui.toggle_on` / `ui.toggle_off` | Checkbox / switch changed | ui |
| `ui.select` | List row or option picked (map, mode, room) | ui |
| `ui.tab` | Any `role="tab"` button (options, rooms, designer, level editor); uses `ui.click` until it has sounds | ui |
| `ui.panel_open` / `ui.panel_close` | The manual or the Designer opens / its ✕ (or Esc on the menu's manual) | ui |
| `ui.type` | Key typed in a text field (optional) | ui |
| `ui.slider` | Volume or similar slider tick | ui |
| `menu.enter` | Main menu shown (first load or return from a match) | ui |
| `menu.click` | Any main-menu item that opens a section (Single Player, Multiplayer, Credits and so on); the manual and Designer play `ui.panel_open` instead | ui |
| `menu.back` | Browser/on-screen Back | ui |
| `music.mute` / `music.unmute` | Music toggle | ui |

## 2. Lobby and match lifecycle

| Tag | Trigger | Source |
|---|---|---|
| `lobby.join` | You enter a room (`welcome` with `lobby`) | msg |
| `lobby.player_joined` | Another player appears in `lobby.players` | msg |
| `lobby.player_left` | A player disappears from `lobby.players` | msg |
| `lobby.host_changed` | `hostId` changes | msg |
| `lobby.invite_copied` | Invite link copied | ui |
| `lobby.ready` | Enough players, Start becomes enabled | msg |
| `match.countdown` | Pre-start countdown tick (if added) | new |
| `match.start` | `started` received | msg |
| `match.drop_fall` | The opening cargo pod appears and starts its descent (not heard when joining after the HQ is down); the descent lasts 3 s | msg |
| `match.drop_impact` | The HQ is set down and the pod's engines are at full burn as it lifts away (the pod hangs over the site for a moment first) | msg |
| `match.drop_deploy` | The hatch opens and the first units come out, about 1.2 s later | msg |
| `match.drop_ready` | Controls unlock, 3 s after landing | msg |
| `match.pause` / `match.resume` | `pause` received / cleared | msg |
| `match.player_away` | A player disconnects, reconnect timer starts | msg |
| `match.player_back` | A player reconnects | msg |
| `match.victory` | `matchOver` and you (or your side) won | msg |
| `match.defeat` | `defeated` received, or `matchOver` and you lost | msg |
| `match.draw_or_over` | `matchOver` for a spectator | msg |
| `match.forfeit` | You confirm Resign | ui |
| `match.spectate` | You switch to the spectator view | ui |
| `match.leave` | You leave to the menu | ui |
| `match.standings` | Standings screen appears | ui |

## 3. In-game interface (feedback to the player's own input)

| Tag | Trigger | Source |
|---|---|---|
| `select.unit` | Single click selects one of your units | ui |
| `select.units` | Box/band select of several | ui |
| `select.building` | Select a building | ui |
| `select.deselect` | Selection cleared | ui |
| `select.group_assign` / `select.group_recall` | Ctrl+N / N control groups | ui |
| `order.move` | Move order issued | ui |
| `order.attack` | Attack order issued | ui |
| `order.harvest` | Harvest order | ui |
| `order.repair` | Repair order | ui |
| `order.supply` | Supply energy order | ui |
| `order.charge` | Charge / dock order | ui |
| `order.stop` | Stop | ui |
| `order.queue` | Order added with the queue modifier | ui |
| `order.invalid` | Order rejected (nothing selected, wrong target) | ui |
| `order.acknowledge` | Generic fallback for any order | ui |
| `build.menu_open` / `build.menu_close` | Build bar opens/closes | ui |
| `build.choose` | Building blueprint picked from the bar | ui |
| `build.place` | Site placed (`place` sent) | ui |
| `build.place_invalid` | Placement refused for a reason not listed below (also shown as an alert) | ui |
| `build.invalid_bounds` | Placement refused: off the edge of the map (alert shown) | ui |
| `build.invalid_blocked` | Placement refused: a building or site is in the way (alert shown) | ui |
| `build.invalid_terrain` | Placement refused: rock, water, lava or a chasm (alert shown) | ui |
| `build.invalid_vision` | Placement refused: no vision there (alert shown) | ui |
| `build.invalid_limit` | Placement refused: too many construction sites (alert shown) | ui |
| `build.cancel_placement` | Placement ghost cancelled | ui |
| `build.demolish` | Demolish / cancel site confirmed | ui |
| `produce.queue` | Unit queued at a factory | ui |
| `produce.rejected` | Not enough credits / cap reached | ui |
| `module.on` / `module.off` | Module switched | ui |
| `action.hotkey` | Action grid button pressed | ui |
| `camera.pan_edge` | A pan of yours first runs into the edge of the map | ui |
| `camera.zoom` | Optional: zoom step | ui |
| `ui.minimap_click` | The minimap is pressed (once per press, not while dragging) | ui |
| `ui.power_overlay` | Energy list opened, which shows each building's power on the map | ui |
| `ui.designer_save` / `ui.designer_run` / `ui.designer_error` | Designer compile/save/test results (`programResult`) | msg |
| `ui.design_upload` / `ui.design_download` / `ui.design_reset` | Design file actions (`designsLoaded`) | msg |

## 4. World sound effects (positional, so should be attenuated by distance and only heard when visible)

### Combat (existing `SimEvent`)
| Tag | Trigger | Source |
|---|---|---|
| `combat.shot` | Fallback for every weapon kind below (nothing plays it directly) | sim |
| `combat.shot.gun` / `.cannon` / `.laser` / `.missile` / `.flak` / `.flame` / `.ion` / `.lob` | Per weapon kind (`SimEvent.Shot`; a tesla discharge uses `combat.tesla`; the missile tag plays at the launch, the burst is a normal death) | sim (kind from the shooter's class) |
| `combat.shot.rail` | A railgun fires (`SimEvent.RailShot`; a railgun sends no `Shot`) | sim |
| `combat.rail_charge` | A railgun starts to charge (`Charge` component) | sim |
| `combat.rail_spoil` | A charge is spoiled and lost (`RailSpoil`) | sim |
| `combat.tesla` | Tesla discharge (`SimEvent.Pulse`, `Lightning`) | sim |
| `combat.repair` | Repair beam running (`SimEvent.Repair`, every 2 ticks: loop or throttle) | sim |
| `combat.hit` | A unit loses hit points | state |
| `combat.hit_building` | A building loses hit points | state |
| `combat.shell_hit` | A cannon shell strikes an enemy (`ShellHit`) | sim |
| `combat.shell_burst` | A lobbed shell bursts, hit or not (`ShellHit` / `ShellLand`) | sim |
| `combat.ricochet` | A shell glances off and flies on (`ShellBounce`) | sim |
| `combat.miss` | A cannon shell lands at the end of its range (`ShellLand`) | sim |
| `combat.shield_hit` | A shield stops a hit (`ShieldHit`) | sim |
| `combat.shield_burst` | A shield empties its battery and blows up (`ShieldBurst`) | sim |
| `combat.intercept` | Point defence fires at a missile or shell (`Intercept`) | sim |
| `combat.smoke` | A smoke launcher throws a volley (`Smoke`) | sim |
| `combat.flame_land` | A fireball lands (`FlameLand`) | sim |
| `combat.ion_hit` | An ion bolt strikes, heard at the target (`IonHit`) | sim |
| `combat.module_break` | A module of a unit or building breaks (`Break`) | sim |
| `combat.damage_critical` | Your unit or building drops below ~25% | state |

### Destruction (`SimEvent.Death`)
| Tag | Trigger | Source |
|---|---|---|
| `death.unit` | Any unit destroyed | sim |
| `death.unit_small` / `death.unit_large` | By size or class | sim (size from blueprint) |
| `death.unit_air` | Flying unit crashes | sim |
| `death.building` | Building destroyed | sim |
| `death.building_large` | Big building / construction tower / silo | sim |
| `death.own` / `death.enemy` | By whose it was; played only when the death's size tag has no sound | sim |

### Units and buildings
| Tag | Trigger | Source |
|---|---|---|
| `unit.spawn` | Unit produced and leaves the factory | sim |
| `unit.move_loop.ground` / `.air` / `.heavy` | Engine loops while anything of that kind moves near the view, louder with more of them (full at 6); `unit.move_loop` is their fallback. Not positional; give them `"loop": true` | state |
| `unit.stop` | Your unit comes to rest after moving for half a second or more | state |
| `unit.harvest` | Your harvester's cargo grows | state |
| `unit.deposit` | Cargo dropped at a silo / dock | sim |
| `unit.charge` | Your unit starts drawing energy within reach of your charging pad | state |
| `unit.charged` | Fully charged | sim |
| `unit.flat` | Unit ran out of energy | sim |
| `unit.revived` | Flat unit supplied and restarts | sim |
| `unit.supply` | Your unit hands energy to another (`SimEvent.Supply`) | sim |
| `unit.drone_launch` / `unit.drone_dock` | A drone leaves or returns to its carrier (`DroneLaunch` / `DroneDock`) | sim |
| `unit.cpu_offline` | Class has no working program | sim |
| `building.construction_start` | Site begins | sim |
| `building.construction_loop` | Builders working (`SimEvent.Build`, throttled; one-shots, not a loop) | sim |
| `building.charge_pad` | A charging pad is delivering (`SimEvent.Charge`, about every 2 s) | sim |
| `building.complete` | Construction finishes | sim |
| `building.demolished` | Refund on demolish | sim |
| `building.silo_fill` / `building.silo_full` | Credits at capacity | msg `credits` |
| `building.turret_turn` | Optional | sim |
| `building.radar_ping` | Own or allied radar pulse (`radar` message) | msg |
| `building.radar_contact` | Pulse found enemy contacts | msg |
| `building.link_connected` / `building.link_broken` | Power antenna/bridge forms or drops | msg `networks` |

### Power and economy alerts (global, not positional)
| Tag | Trigger | Source |
|---|---|---|
| `alert.low_power` | Network supply below demand | msg `networks` |
| `alert.power_restored` | Back in surplus | msg `networks` |
| `alert.power_out` | Zero stored and zero supply | msg `networks` |
| `alert.low_credits` | Credits fall under a threshold | msg `credits` |
| `alert.credits_gained` | Optional harvest delivery tick | msg `credits` |

### Threat and awareness (global, rate-limited)
| Tag | Trigger | Source |
|---|---|---|
| `alert.under_attack` | Own unit/building takes damage (cooldown ~10 s) | new |
| `alert.base_under_attack` | Own building damaged | new |
| `alert.enemy_spotted` | First sight of an enemy in the fog | new |
| `alert.unit_lost` | Own unit destroyed | sim |
| `alert.building_lost` | Own building destroyed | sim |
| `alert.unit_cap` | Unit limit reached | new |
| `alert.score_change` | Your place in the standings changes (at most every 10 s) | msg `scoreboard` |

## 5. Ambience and music stings

| Tag | Trigger | Source |
|---|---|---|
| `ambient.menu` | Looping bed on the menu | ui |
| `ambient.battlefield` | Looping bed in a match | ui |
| `ambient.wind` | Loops in a match while there is wind; volume runs from `volume.min` (still) to `volume.max` (full wind). Give it `"loop": true` | sim |
| `ambient.combat` | Fades in when music context becomes `combat` | ui (`music.ts`) |
| `ambient.rain` | Loops while it rains or storms; volume runs from the entry's `volume.min` (dry) to `volume.max` (fully wet) with the weather's wetness (give it `"loop": true`) | sim |
| `ambient.thunder` | Each lightning strike (not positional) | sim |
| `sting.victory` / `sting.defeat` | Short music stings accompanying `match.victory`/`match.defeat` | msg |

Background music stays with the existing `music.ts` track list and is not part of this manifest.

## 6. Mission cues

Played by a level's script with `sound(SND_...)` (`engine/src/mission/cues.ts`, `client/src/cueEffects.ts`). Not positional, not hooked to anything else. The tags are listed empty in the core manifest; file a sound on one, or give a reference such as `"use": ["ui.notify"]`.

| Tag | Trigger | Source |
|---|---|---|
| `mission.ping` | `sound(SND_PING)`: a short ping (for example when something is marked) | msg `cue` |
| `mission.alarm` | `sound(SND_ALARM)`: something is wrong | msg `cue` |
| `mission.beacon` | `sound(SND_BEACON)`: a beacon or arrival | msg `cue` |
| `mission.rumble` | `sound(SND_RUMBLE)`: a distant rumble (pair with an explosion effect) | msg `cue` |

Music cues (`music(S_TRACK)`, text is a track id the server lists; `musicClear()` restores the level's or the usual choice) go through `MusicPlayer.prefer`, not this manifest.

### Unit voice lines (`voice.*`)

Spoken by the unit's own program (`voice(VOICE_ORDER_MOVE)`, see `engine/src/game/voice.ts`), only ever to the unit's owner, from a `voice` server message. No sounds are filed yet: the tags are listed empty in the core manifest. Order lines are non-positional (always heard); the rest are positional.

| Tag | When |
| --- | --- |
| `voice.order.move` / `.attack` / `.stop` / `.harvest` / `.dock` / `.charge` / `.build` / `.supply` / `.repair` | The player gave an order: exactly one unit of the selection (picked at random each time) answers for the whole group |
| `voice.hit` | A unit took a hit (rarely) |
| `voice.badly_hurt` | A hit left it in its last quarter of health (occasionally) |
| `voice.death` | A unit was destroyed (sometimes) |
| `voice.done.move` / `.attack` / `.harvest` / `.dock` / `.charge` / `.build` / `.supply` / `.repair` | A player's order was finished (only after the last of a queued run, and never for a job the unit picked itself) |

Chances, cooldowns and the speaker rules are in `voice.ts` (`VOICE_CHANCE_PERCENT`, `LINE_RULES`, `OWNER_COOLDOWN`): tune them there.

### Background radio chatter (`chatter.*`)

| Tag | When |
|---|---|
| `chatter.call` | Flight control or the wing leader, on the menus and during the drop-in |
| `chatter.reply` | A crew answering a call (must fit any call) |
| `chatter.aside` | Someone talking to nobody in particular, sometimes over another channel |

Clips come from `tools/voice/chatter.yaml`; timing, distance and stereo position from `client/src/radioChatter.ts`.

## Implementation notes

- **Low overhead:** all resolution happens once, when the manifest loads. Each tag is flattened into a plain array of ready sounds (own sounds + references + parent-tag fallback, de-duplicated) and stored in a `Map<string, Sound[]>` (or an object keyed by tag id). Triggering is one lookup, one `Math.random()` index and one play call, with no string splitting or manifest walking at event time. Tags with no sound at all resolve to an empty array, so an unused event costs a single failed lookup. Audio files are decoded once into `AudioBuffer`s (Web Audio) on first use or idle preload and reused, so repeated plays don't make new elements.
- **Random pick:** uniform over the flattened array. When it has more than one entry, skip the one played last for that tag.
- **Fallback chain:** `combat.shot.laser` -> `combat.shot`; `ui.confirm` -> `ui` (flattened at load by trimming trailing `.segments`). Cross-group fallbacks such as `ui.cancel` -> `ui.click` are expressed with a reference entry instead.
- **Entry fields worth supporting:** `volume` (0..1, or `{ "min": 0.6, "max": 0.9 }` to draw a random level on each play), `pitchVariance` (e.g. 0.05: playback speed and pitch vary up to that much either way on each play), `cooldownMs` (per tag, stops machine-gun spam), `maxVoices` (per tag), `loop` (for `*_loop` tags), `positional` (default true for sections 4; false for UI/alerts).
- **Sim events:** one was added for sound, `SimEvent.Supply`. Rows marked "state" are worked out client-side from component changes (hit points down = hit, position changed = moving, a new unit or construction site = spawn / start, a site marker removed = complete).
- **Checking a hook with no audio:** Dev Options > Sounds lists every tag the game has asked for, how often each played or was dropped (and why), and the world voices per group. A tag with no sound is run through the same limits as if it lasted 600 ms.

## Keeping big battles readable

- **Per tag:** `cooldownMs` and `maxVoices`. Every `combat`, `death`, `unit` and `building` tag but the engine loops has at least one (a test checks). Limits are inherited along the dots only: `death.unit_small` does not take `death.unit`'s.
- **Per group** (`client/src/soundBudget.ts`): 10 combat voices, 6 death, 6 unit and building together, 20 in all.
- **Priority:** low-priority sounds (ricochets, misses, hits, module breaks, construction, harvest and charge) are dropped once a cap is half full, normal ones at 80%, and high ones (deaths, heavy weapons, shell bursts, tesla, shield bursts, critical damage) only when it is full. Nothing already playing is cut off.
- **Spread:** these one-shots start after a random 0 to 80 ms, so a tick's sounds do not land together.
- **Exempt:** alerts, interface and order sounds, anything spoken, loops, ambience and stings.
- `combat.explosion` is carried by licensed sounds but nothing plays it.
- **Browser audio:** nothing can play before the first user gesture (`music.ts` already handles this); the sound player has its own gate, follows the music mute button and has a separate effects volume.
- **Existing sound:** `UI Authorised` fits `ui.confirm` / `match.start`.

## Status

The player, the server endpoints and the hooks below are in place; the manifest lists every tag below as an empty entry (`{ "tag": "...", "use": [] }`) so sounds can be added a tag at a time. `packages/client/test/soundmanifest.test.ts` fails if the client plays a tag the manifest does not list.

How the tags that are not obvious are triggered:

- **UI:** any button plays `ui.click` unless it has `data-sound="tag"`; hover, select/radio change, checkbox, slider and typing have their own tags (`uiSounds.ts`). Module switches use `module.on` / `module.off`.
- **Orders:** from the right-click or action grid; `order.queue` replaces the specific tag when queued. `order.invalid` is a right-click with nothing selected.
- **Credits:** `alert.credits_gained` on any increase, `building.silo_fill` when the pool first passes 75% of capacity, `building.silo_full` at capacity, `alert.low_credits` when it drops under 50.
- **Power:** `alert.low_power` when demand exceeds what was delivered, `alert.power_out` when there is no supply and no stored energy, `alert.power_restored` when either clears; `building.link_connected` / `building.link_broken` when the number of grids falls or rises without buildings being added or lost.
- **Deaths:** the most specific of `death.building_large` (footprint 3+), `death.building`, `death.unit_air`, `death.unit_large` (150+ hit points), `death.unit_small`; only if that has nothing to play, `death.own` or `death.enemy` instead. An empty specific tag falls back to its parent (`death.unit_small` to `death.unit`).
- **Unit states** (own units only): `unit.harvest` / `unit.deposit` from cargo changes, `unit.charged` at 100% energy, `unit.flat`, `unit.revived`, `unit.cpu_offline` from the processor state.
- **Constructed things:** `unit.spawn` and `building.construction_start` for own units and sites, `building.complete` when a site finishes, `building.demolished` when an own building vanishes without dying.
- **Ambient:** `ambient.menu` loops on the menu, `ambient.battlefield` in a match and `ambient.combat` on top of it while a fight is in view (give those sounds `"loop": true`).
- **Positional** tags (`combat`, `death`, `unit`, `building` groups) are heard only near the view; set `"positional": false` on a tag entry to change that.

Not hooked to anything (the entries exist but nothing plays them):

- `music.mute`: muting silences the effects at the same moment.
- `match.countdown`: there is no pre-start countdown.
- `building.turret_turn`: where a turret is aiming is not sent to clients until it fires.
- `combat.shot`, `unit.move_loop`: only fallbacks for the tags under them.
