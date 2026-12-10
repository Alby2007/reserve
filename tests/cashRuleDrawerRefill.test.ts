import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  createWorld,
  getDrawerCashBalance,
  getVaultCashBalance,
  postTransaction,
  step,
  toMoney,
  vaultCashAccountId,
  type Branch,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { paceBankCommands, send } from '../scripts/paceBank.ts';

function stepToTick(world: World, tick: number): SimEvent[] {
  const events: SimEvent[] = [];
  while (world.tick < tick) events.push(...step(world));
  return events;
}

function setVaultCash(world: World, branch: Branch, targetPence: number): void {
  const accountId = vaultCashAccountId(branch);
  const difference = targetPence - getVaultCashBalance(world, branch);
  const result = postTransaction(world.ledger, world.tick, 'Test vault cash adjustment', [
    { accountId, amount: toMoney(difference) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-difference) },
  ]);
  expect(result.ok).toBe(true);
}

function buildClosedBankWithTellers(tellerCount: number): World {
  const world = createWorld({ seed: 12, startingCash: 30_000_000 });
  for (const command of paceBankCommands(true, { tellerCount })) {
    if (command.type !== 'branch.open') send(world, command);
  }
  return world;
}

describe('standing cash rule drawer refills', () => {
  it('does not empty the vault when three drawers refill after the cash rule runs', () => {
    const world = buildClosedBankWithTellers(3);
    const branch = world.branches[0];
    stepToTick(world, 1439);
    expect(getDrawerCashBalance(world, branch)).toBe(0);
    setVaultCash(world, branch, 2_950_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 800_000,
      maxVaultPence: 2_000_000,
      branchId: branch.id,
    });

    stepToTick(world, 1560);

    expect(getVaultCashBalance(world, branch)).toBe(1_300_000);
  });
});
