# Pausing single-player games, and closing matches nobody is playing

Status: **built** (2026-12-27); browser checks still open are in `TODO.md`. Written as the plan for one Sonnet worker. Read `AGENTS.md` and `STYLE.md` first. Code is named by function, because line numbers will move.

Decided by John (2026-12-27): 30 minutes for a pause, 10 for a lost connection while paused, and the match closes at the limit rather than resuming. A match also closes 5 minutes after it is won or lost, or after its last human is out, whatever anyone does in that time. A defeated player is offered Spectate only while two or more other humans are still playing.

## What the player gets

**Pause** (Single Player and campaign only; co-op and free for all have none)
- `P` (rebindable) or a Pause button stops the game. The same again, or Resume on the notice, carries on.
- The map stays usable: they can look round, select, and give orders that start when the game resumes.
- If the connection drops while paused, the game is kept for up to 10 minutes instead of 60 seconds.

**Closing**: a match closes and frees its room when its count runs out.

| Situation | Count | Restarted by a click or key? |
|---|---|---|
| **Ended**: the match is decided (won or lost), or every human is defeated while computer players fight on. Any mode | 5 min | No |
| **Held**: paused by the player, or the Designer is open in a single-player match | 30 min | Yes |

Ended wins when both apply.

**After a defeat**: Spectate is offered only while two or more other humans are still playing (there is still a game to watch), and never once the match is decided. Someone already watching carries on; spectators never keep a match open.

## Why this shape

- **Most of the pause exists.** `Match.tick` already skips the simulation when `pauseReasons` is not empty, or while the Designer is open (`designPaused`). Commands still apply while stopped, and the client has a notice (`Ui.showPause`) and sounds.
- **A paused match is cheap to run.** Measured 2026-12-27 on great-plains (desktop, one run): 0.39 ms a tick running with 248 units, 0.015 to 0.022 ms paused, 8 bytes a tick sent. Do not optimise paused ticks. What a pause really holds is memory and one of the 20 rooms (`MAX_ROOMS`).
- **A finished match is not.** Today it goes on simulating, at full cost, for as long as one tab stays on the end screen.
- **The ended count is fixed**, so nobody can keep a decided match alive by clicking. "Keep playing" on the end screen lasts until it runs out.
- **Not covered:** an undecided match with nobody at the keyboard.

## Server and protocol

### `engine/src/net/protocol.ts`

- `ClientMessage`: `{ t: 'pause'; on: boolean }`, parsed like `designing`, and `{ t: 'here' }` (someone is at the keyboard).
- `ServerMessage` `pause`: add `byPlayer?: boolean`.
- `ServerMessage`: `{ t: 'closing'; inMs: number | null; why?: 'paused' | 'ended' }` (null: no count is running) and `{ t: 'closed'; why: 'paused' | 'ended' }`.

### `server/src/match.ts`

Constants: `HOLD_LIMIT_MS` (30 min), `ENDED_LIMIT_MS` (5 min), `HELD_AWAY_MS` (10 min).
State: `pausedByPlayer`, `countSince`, `countWhy` (`'paused'`, `'ended'` or none) and `closed`.

1. **`receive`** handles both new messages, so they take effect at once and never wait in `pending`.
   - `pause` with `on: true` needs `this.single`, a started match that is not over, a player who is not defeated or spectating, and no drop (`dropOf`) or mission scene in progress. Otherwise ignore it: the client runs the drop and scenes on its own clock.
   - `here` sets `countSince = Date.now()` if the running count is `paused`, and does nothing else.
2. **`pauseReasons`**: add `'You paused the game'` when `pausedByPlayer`. The Designer still adds no reason. Fill in `byPlayer`, and add it to the `reportPause` key.
3. **`closingReason()`**: the table above as one function. `ended` when `over`, or when there are humans and all of them are `defeated` (an undefeated `away` player counts as still playing). Else `paused` when `pausedByPlayer` or `designPaused`. Else none.
4. **At the start of `tick`**, once the match has started:
   - When the reason changes, restart `countSince`; when there is none, clear it. (All humans falling and the match then being decided are both `ended`, so the count is not restarted. The dev `reopen` clears it by itself.)
   - When the deadline (`countSince` plus the limit for the reason) changes, send `closing`. Compare the *deadline*, not the time left, or a message goes out every tick. `sendWelcome` sends the current one too.
   - Past the deadline: set `closed`, call `stop()`, send `closed` with the reason to each player, close their sockets with `1013` (the client does not retry that code), and return.
5. **`start()`'s loop** sets a new timer after `tick()` returns, which would undo `stop()`. Return from the loop when `closed`, as the crash path does.
6. **`empty`** is true when `closed`, and `join` refuses with 1013, both as for `crashed`. The sweep in `server.ts` then removes the room, so `server.ts` needs no change.
7. **Disconnecting**: give each `away` entry an `until` time and use it in `expireAway` and `pauseMessage` in place of `since + RECONNECT_GRACE_MS`.
   - Normally `until = now + RECONNECT_GRACE_MS`.
   - If the pause or the Designer holds the game: `max(now + RECONNECT_GRACE_MS, min(deadline, now + HELD_AWAY_MS))`. Work this out in `leave` **before** it clears `designing`.
   - `pausedByPlayer` survives a reconnect. The client already sends `designing` again when it reconnects.
8. **`forfeit`** ends the player's pause. Otherwise the result may not arrive: scores are only checked on every fifth tick number, and that number is standing still.

Stats: a match that closes before it is decided (humans out, bots still fighting) is not reported to the hub, just as when everyone leaves today.

### Dev control

A `DevCommand` `{ kind: 'closeSoon' }` (`engine/src/net/dev.ts`, handled in `Match.dev`) leaves 10 seconds on the running count, or answers with a note when there is none. Button "Close in 10 s" beside the pause buttons on the World tab of `devTools.ts`. With the existing "Knocked out" and match ending buttons it shows every case. Seeing Spectate offered needs a second human (a second tab) in a multiplayer match.

## Client

1. **`controls.ts`**: action `pause`, label "Pause / resume", section `general`, input `key`, default `key:KeyP` (no order or build key uses P).
2. **`input.ts`**: add `pause` at the **end** of `KEY_ACTIONS`, so a player's own use of P wins, and call a new `onPause` callback. Ignore `ev.repeat`, or holding the key flickers the pause.
3. **`index.html`, `main.ts`**: a Pause button inside the "Designs and match" fold (`STYLE.md`: no new permanent buttons in the pane). Show it only for `solo` and `campaign`. Its label follows the server's `byPlayer`, not the click.
4. **Activity**, in `main.ts`: capture-phase `pointerdown` and `keydown` listeners on `window` send `here` while a `paused` count is running, at most once every 20 seconds.
5. **Pause notice**, `Ui.showPause`: for a player's pause, add a Resume button and "Closes in 29:59 if you are away. Any click or key restarts the count."
   - `render` rebuilds `innerHTML` each second, which would swallow clicks on the button. Update only the countdown's text each second.
   - No timer may run while nothing shows the countdown.
6. **Other countdowns**
   - End screen (`showStandings`, `showDefeat`): "This match closes in 4:59", shown all the time. If the player has closed the end screen or is spectating, show it in the pause notice's place for the last minute, without the "Game paused" heading.
   - `showStandings`: no Spectate button (the match is decided). `showDefeat`: remove Spectate, and the text about the match going on, when a `closing` with `ended` is in force or arrives. The server says whether it is offered with `spectateOffer`.
   - Designer, which covers the notice: in the last 5 minutes, add the countdown to its "game is paused" label (`setGamePaused`).
7. **`closed`**: do not leave the page by itself.
   - `paused`: "This game was paused for too long and has closed", with a Main menu button. An unsaved design can still be copied; if the Designer is open, show the message there too.
   - `ended`: leave the end screen up (or bring it back) with "This match has closed". Remove Keep playing. Retry mission still works, since it opens a new room. Leave must go straight to the menu, as there is no server left to answer.
   - The `close` handler must not then replace either with "Server refused the connection".
   - Show the matching text when a reconnect is refused while a count was running: the computer slept past the limit.

## Tests

Server, in a new `server/test/pause.test.ts`. Copy the fake socket from `designing.test.ts`; fake `Date` as `match.test.ts` does.

Pause:
- The parser accepts booleans only.
- Solo: time stops and resumes; an order given while paused is carried out afterwards.
- Ignored in co-op and versus, during the drop, during a mission scene, and after the match is over.
- Disconnected while paused: still there after 9 minutes and still paused on return; gone after 10. Unpaused is still 60 seconds.
- Forfeiting while paused still brings `matchOver`.

Closing:
- Paused, and with the Designer open: open just under 30 minutes, closed after. Closed means `closed` is sent, the socket closes with 1013, `empty` is true and `join` is refused.
- Decided: closed 5 minutes after a win and after a loss, `here` or not. Cover solo, a versus match with two humans, and a mission's `lose()` with forces left.
- Every human defeated while computer players fight on: closed after 5 minutes, and the match being decided meanwhile does not restart the count.
- Three humans, one defeated: they can spectate. Two humans, one defeated: they cannot, and no count runs until the second falls.
- `here` restarts a paused count, and never pauses or resumes anything. No repeated `closing` messages while nothing changes.
- Through the real `start()` loop: no tick runs after closing.

`dev.test.ts`: `closeSoon`. `controls.test.ts`: the default key clashes with nothing.

## Records

- `STYLE.md`: the pause notice, the countdowns, the button's place, and when Spectate is offered. `design-docs/networking/server.md`: the limits. `manual.ts`: `P`, and the limits.
- `changelog.md`: pausing in Single Player as the good news, and in plain, careful words that a finished match now closes after 5 minutes, and that Spectate is only offered while other people are playing. Do not mention campaigns (dev builds only) or dev tools.
- `PROGRESS.md`, and browser checks in `TODO.md`, all in Firefox first: pause by key and button, order while paused, reload while paused; then "Close in 10 s" while paused, with the Designer open, on the defeat and end screens, and while spectating; then two tabs in one multiplayer match, for Spectate being offered and going away.
- `TODO_WORKERS.md`: closing is one more way a match ends itself; the worker version must report it as it does a crash.

## Done when

`npm test` and `npm run typecheck` pass, and the records say what was not seen in a browser.

## Working beside others

`match.ts`, `protocol.ts` and `net/dev.ts` are also claimed by the level editor work (`AGENTS.md`, Active work). Check it is not mid-change there, claim this work, and keep the edits small. A new worktree starts from the last commit, so commit this file first or paste it into the worker's prompt.

## Left out on purpose

- **Saving a game to resume another day.** It would remove the pause limit altogether, but the whole simulation would need saving and loading. A project of its own.
- **Closing the longest-paused game when the server is full.** Worth adding only if the 20 rooms do fill up.
- **Pausing when the tab is hidden.** Some players will want the game to run on.
