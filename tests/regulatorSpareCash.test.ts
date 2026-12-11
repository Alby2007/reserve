import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  createWorld,
  getActiveBranch,
  postTransaction,
  toMoney,
  type World,
} from '@reserve/sim';
import { regulatorSpareCashPence } from '../packages/game/src/regulatorSpareCash';
import { buildOperatingBranch } from './helpers/m5Branches.js';

function addVaultCash(world: World, amountPence: number): void {
  const result = postTransaction(world.ledger, world.tick, 'Test vault cash', [
    { accountId: `cash-${getActiveBranch(world).id}`, amount: toMoney(amountPence) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amountPence) },
  ]);
  expect(result.ok).toBe(true);
}

describe('regulator spare cash', () => {
  it('is vault plus drawers less the staffed drawers morning refill, just below £5,000', () => {
    const world = createWorld({ seed: 5, startingCash: 80_000_000 });
    buildOperatingBranch(world, 'branch-1');
    addVaultCash(world, 1_049_999); // £10,499.99 less the £5,500 refill target leaves £4,999.99.
    expect(regulatorSpareCashPence(world, getActiveBranch(world))).toBe(499_999);
  });

  it('is exactly £5,000 at the threshold', () => {
    const world = createWorld({ seed: 5, startingCash: 80_000_000 });
    buildOperatingBranch(world, 'branch-1');
    addVaultCash(world, 1_050_000);
    expect(regulatorSpareCashPence(world, getActiveBranch(world))).toBe(500_000);
  });
});
