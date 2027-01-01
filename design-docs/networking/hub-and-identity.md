# Hub next steps and player identity

_Moved from `PLAN.md` on 2027-01-01._

# Hub: next steps (first cut 2026-12-26, see `design-docs/networking/hub.md`)

1. Carry a player's name and designs to another server when they join a game there (today browser storage is per address). Syncing designs or settings needs its own opt-in, in the first-visit form (`onboarding.ts`) and on the Player screen, and new lines in the data notice (`dataNotice.ts`).
2. Player identity: **player keys, built 2026-12-26** (`design-docs/networking/hub.md`, "Player keys"; design and what comes next below).
3. Record abandoned single-player and campaign games, if wanted.
4. Keep the unsent queue on disk, and trim old match history (idea: drop matches after 90 days and keep running totals).

## Player identity (decided 2026-12-26)

Goal: the same player on any server or device, holding as little about them as possible. All game servers are run by the project owner for now; that may change.

**Now: a player key.** Opt in, a random secret in the browser, only its hash at the hub. Ruled out: browser fingerprints and addresses (unreliable, invasive), email (personal data, needs mail sending), Discord/GitHub/Steam login (a third party learns who plays). A signing key pair adds nothing yet: each game server supplies the page, so a bad one could take the private key too. More servers of our own do not outgrow this.

Built so that it can grow: the player id is separate from the credential, each server can have its own token, `identify` names its kind, and the hub (not the server itself) says which servers are ours.

Small follow-ups: replacing a leaked key without losing totals; showing a player their own totals on the Player screen. A lasting hash tied to play history is probably personal data under UK GDPR: the data notice (`dataNotice.ts`) has to stay accurate.

**Before anyone else hosts a server** (not needed until then):

1. A sign-in page on the hub's own public https address. Players enter their key there once and can add a passkey.
2. The hub issues short-lived signed passes, each valid for one server (`identify` with a new kind). Outside servers see only the pass.
3. Outside results stay off the main leaderboard or get their own: a sign-in proves who played, not that the server told the truth about the result.
4. Outside servers go on a different domain, and the hub's permanent domain is settled first: passkeys are tied to a domain and its subdomains may be able to use them.
