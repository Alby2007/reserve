// Fired-teller rerun for docs/evidence/withdrawal-notice.md: the PR #87
// scenario on the branch, where Part 1 counts unstaffed-counter withdrawal
// failures as turned away rather than refused. No response — the point is
// what the counters themselves record. Prints JSON lines.

import {
  applyCommand,
  createWorld,
  step,
  getActiveBranch,
  type Command,
  type World,
} from '@reserve/sim';
import { paceBankCommands } from './paceBank.ts';

const TICKS_PER_DAY = 1440;

function send(world: World, command: Command): void {
  applyCommand(world, command);
}

function stepDays(world: World, days: number): void {
  const target = world.tick + days * TICKS_PER_DAY;
  while (world.tick < target) step(world);
}

function buildFiredTellersCrisis(seed: number): World {
  const world = createWorld({ seed, plotId: 'edge-of-town' });
  for (const command of [
    ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
    { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
    { type: 'service.set', service: 'current', enabled: true },
    { type: 'service.set', service: 'personal-loans', enabled: true },
    { type: 'loans.set-band-rate', band: 'high', rateBps: 1000 },
    { type: 'loans.set-band-rate', band: 'medium', rateBps: 800 },
    { type: 'loans.set-band-rate', band: 'low', rateBps: 700 },
    { type: 'loans.set-strictness', strictness: 'loose' },
  ] as Command[]) {
    send(world, command);
  }
  send(world, { type: 'cash.order', amount: 500_000, branchId: 'branch-1' });
  stepDays(world, 45);
  for (const member of getActiveBranch(world).staff.filter(
    (m) => m.role === 'teller' && !m.fired,
  )) {
    send(world, { type: 'staff.fire', staffId: member.id });
  }
  for (let day = 0; day < 20; day += 1) {
    stepDays(world, 1);
    if (world.customerFiguresYesterday.withdrawalsRefused > 0) break;
  }
  return world;
}

for (const seed of [11, 23]) {
  const crisis = buildFiredTellersCrisis(seed);
  const trigger = {
    trust: crisis.town.trust,
    accounts: crisis.savingsAccounts.length,
  };
  const world = structuredClone<World>(crisis);
  const rows = [];
  for (let day = 0; day < 30; day += 1) {
    stepDays(world, 1);
    rows.push({
      day: Math.floor(world.tick / TICKS_PER_DAY) + 1,
      refused: world.customerFiguresYesterday.withdrawalsRefused,
      turnedAway: world.customerFiguresYesterday.turnedAway,
      trust: world.town.trust,
      accounts: world.savingsAccounts.length,
    });
  }
  console.log(JSON.stringify({ seed, trigger, rows }));
}
