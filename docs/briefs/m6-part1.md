# M6 part 1: Open for business

Goal: a new branch takes no customers until the player has built the basics and pressed "Open for business".

Branch: `m6-part1` from latest `main`. Read `AGENTS.md` first. Commit and push after each checkpoint, and open a draft PR after Checkpoint A. If context runs low, stop at a pushed checkpoint and say which.

## Status

- [x] Brief recorded on `m6-part1`.
- [x] Checkpoint A: opening checklist, branch opening state, `branch.open`, validation, replay support, and sim regression tests.
- [ ] Draft PR opened after Checkpoint A.
- [ ] Checkpoint B: opening checklist card, status messages, town panel copy, map copy, and 1280x720 layout.
- [ ] Checkpoint C: tests, stress, pace results and documentation finished.
- [ ] Final verification: `pnpm check`, `pnpm build`, default `pnpm stress`, green CI, PR ready.

## Checkpoint A: sim

Opening checklist, per branch, from one sim function used by both the command and the screen:

1. a banking hall with a working teller counter (valid room, usable counter)
2. a usable vault
3. a records office (valid office room containing a filing cabinet)
4. a hired teller

New command `branch.open`, with optional `branchId` under the same rule as building commands. It is rejected, listing every missing item, if the checklist is not met, and rejected if the branch is already open. Each branch stores whether it has opened. There is no close command: once open it stays open, even if something is later removed.

Rules:

- An unopened branch gets no visitors of any kind: joiners, leavers, routine visits or loan applicants. With several branches, visits only pick opened ones. Staff wages and everything else work as now.
- A branch is "trading" when it has opened and currently has a usable vault, a usable counter and a hired teller. The bank is trading when at least one branch is trading and account capacity is above zero.
- Joiners are created, and trust can rise, only when the bank is trading. Use the highest plot joiner factor among trading branches. Trust falling and leavers work as now.
- This fixes a current bug: with a vault, counter and teller but no filing cabinet, expectedJoiners is above zero and those joiners are counted as lost. It must be zero. Add a regression test.
- Joiners expected at midnight and trust use the same single definition of trading.
- Bump `SAVE_VERSION` to 14 and validate the new branch state. Replays must reproduce it.

## Checkpoint B: screen

- Until the branch opens, show a small "Opening checklist" card without needing to open a panel: the four items ticked or unticked, and an "Open for business" button that is disabled until all four are met. It can be minimised and must not cover the toolbar or other panels.
- After opening, remove the card and show "Open. Savers can join from tomorrow." as the status message.
- Town panel: "Not open yet" before opening. If opened but not trading, "Not trading" with what is missing.
- Map screen: capitalise the first letter of each town's description.
- Everything fits at 1280x720 without clipping.

## Checkpoint C: tests and finish

- Tests: each missing checklist item rejects with its reason; opening works once; rejected commands change nothing; a full unopened day has no visitors, no joiners and no trust rise; after opening, joiners appear at the next midnight and loan applicants can arrive; an opened branch with no filing cabinet gets no joiners or trust rise; an opened branch that loses its vault stays open and follows the existing refusal rules; an unopened second branch gets no visitors; save, reload and replay keep the state and match hashes.
- Update existing tests, helpers, pace, stress and sim-runner so their banks open where needed, without weakening what they check. List changed tests in the PR.
- Stress: some seeds should open late. Invariant: while no branch has opened there are no customers, savings accounts or joiner visits.
- `pnpm pace` opens the bank at tick 0 and should print the same account counts as main on both plots. If any differ, report why.
- Update `docs/ARCHITECTURE.md` and `docs/DESIGN.md` with the rules as built.

## Done when

`pnpm check` and `pnpm build` pass, CI is green, default `pnpm stress` passes, the PR lists pace results and interface changes, and the PR is marked ready.

## Out of scope

Current accounts, switching services on and off, closing a branch, money retune, a second branch in play, licences. Do not merge.

## Report back

PR link, head commit, pace figures per seed and plot, and anything that differs from this brief.
