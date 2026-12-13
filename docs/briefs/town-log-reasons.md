# Brief: the town log should not invent reasons

Start from `main` (at least `3c36afa`, which has the living rival merged). Read `AGENTS.md`, `packages/sim/src/townAppeal.ts` (`joinerDriver` and `leaverDriver`), the log wording in `packages/sim/src/rival.ts` and `packages/game/src/rivalDisplay.ts` first.

## Why

The town log blames Castlegate's rate for people who left for no particular reason.

A playtest on 12 December (seed 4234338577, Ashcombe, Edge of town, Regulated) had both banks at 2.25% with no offer running. Savers who left on days 41, 44, 45 and 46 were logged as "Castlegate's rate is better." or "Castlegate pays more.", and the season line said most leavers mentioned Castlegate's better rate. A player reading that would raise their rate for nothing.

Every account has a small nightly chance of leaving even when nothing is wrong. `leaverDriver` measures how much of that chance each push explains. When nothing is pushing, all four come out at zero, `best` starts as `'price'`, and price wins. It does the same when your rate is **better** than Castlegate's.

`joinerDriver` has the mirror fault. With no pull above parity it can say "Your rate beats theirs." when the rates are level. It can also pick a factor that is below parity, so a bank with low trust can be told "People trust the bank."

## 1. Allow "no reason"

- `leaverDriver` returns `null` when no driver has a delta above zero.
- `joinerDriver` returns `null` when no pull is above zero.
- Otherwise both behave exactly as now, including how ties between real drivers break.

Use `driver: null` in the log entry. The type and the save check already allow it for joined and left lines, so there is no new save field and no `SAVE_VERSION` bump.

## 2. Wording

Give a `null` driver its own lines, picked with the existing `variant` helper (no random draws):

- Left: "No particular reason." and "They gave no reason."
- Joined: the same two.

`joinerLogText` and `leaverLogText` currently fall back to the price lines for anything they don't recognise. A `null` driver must not reach that fallback.

## 3. Season summary line

`dominantDriver` in `rivalDisplay.ts` skips `null` entries. Left like that, one saver blaming the service and five giving no reason would read "Most who left mentioned the service."

- Name a driver only if more people gave it than gave no reason. Otherwise add no "Most who..." sentence.
- If anyone left this season, the sentence is about leavers or is absent. Don't switch to joiners.
- The joined, left and moved counts stay as they are and include everyone.

## 4. Docs

Update the short description of the town log in `docs/ARCHITECTURE.md` and `docs/DESIGN.md`.

## Tests

- Level rates, good service, trust 60 or higher, good mood: `leaverDriver` returns `null`.
- The same with your rate above Castlegate's: `null`.
- Level normal rates with an offer running: still `price`.
- `joinerDriver` returns `null` with level rates, service at or below parity and trust at or below 60.
- A `null` driver never produces a price line.
- Season line: no-reason leavers in the majority (or tied) give no "Most who..." sentence, even if there are joiners with reasons. A real driver in the majority is still named.
- A log with `null` drivers on joined and left lines survives save and load.
- The existing driver tests in `tests/livingRival.test.ts` pass unchanged.

## Out of scope

- How often anyone joins or leaves, and anything Castlegate does. Only the log and its summary line change.
- Weak but real pushes. Trust of 55 still counts as worry.
- Recording the reason on the night someone decides to leave, instead of when they close.
- The Bank panel's "Most leavers are reacting to..." line, which is worked out separately.
- The price lines saying "rate" for current accounts, where the price is a weekly fee.
- Rewriting lines already in saved logs.

## Done when

- The log only gives a reason when something actually pushed or pulled.
- Nothing else in the simulation changes. Run a fixed seed before and after and show the worlds match once `town.log` is removed. No new random draws. If a fixed-seed or replay expectation changes, it should only be because of log text or driver.
- The standing extraction rule in `AGENTS.md` is followed. Moving the log wording out of `rival.ts` into its own module is one candidate. If nothing sensible fits, say so in the PR.
- `pnpm check` (full tests) and `pnpm build` pass. Run them yourself before reporting.
- The PR is open and not merged.

## Report back

Link the PR. Include a few example log lines showing the new wording, the before and after comparison, and any changed test expectations with the reason.
