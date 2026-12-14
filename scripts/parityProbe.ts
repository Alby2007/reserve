// Parity probe: prints a full-world hash at fixed checkpoints for fixed seeds.
// Run identically on main and on the branch; byte-identical output proves
// parity for runs in which no loan is ever repaid.
import { createWorld, hashWorld, step } from '@reserve/sim';
import { paceBankCommands, send } from './paceBank.ts';
import type { Command } from '@reserve/sim';

const seeds = [1, 2, 3];
const out: string[] = [];

// Scenario A: personal loans never enabled — no lending happens at all.
for (const seed of seeds) {
  const world = createWorld({ seed });
  for (const command of paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true })) {
    send(world, command);
  }
  send(world, { type: 'service.set', service: 'current', enabled: true });
  for (let index = 0; index < 960 * 56; index += 1) step(world);
  out.push(`A seed=${seed} day56 hash=${hashWorld(world)}`);
}

// Scenario B: loans enabled, hashes captured at day 30 — before the earliest
// possible repayment (visit latency plus a minimum 28-day term).
for (const seed of seeds) {
  const world = createWorld({ seed });
  for (const command of paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true })) {
    send(world, command);
  }
  const extra: Command[] = [
    { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
    { type: 'service.set', service: 'current', enabled: true },
    { type: 'service.set', service: 'personal-loans', enabled: true },
    { type: 'loans.set-strictness', strictness: 'loose' },
  ];
  for (const command of extra) send(world, command);
  for (let index = 0; index < 960 * 30; index += 1) step(world);
  const repaidCount = world.town.residents.reduce(
    (total, borrower) =>
      total + borrower.creditOutcomes.filter((entry) => entry.outcome === 'repaid').length,
    0,
  );
  out.push(`B seed=${seed} day30 hash=${hashWorld(world)} repaid=${repaidCount}`);
}

console.log(out.join('\n'));
