import { describe, expect, it } from 'vitest';

import { ACCOUNT_IDS, createWorld, postTransaction, step, toMoney } from '@reserve/sim';

function stepToTick(world: ReturnType<typeof createWorld>, tick: number): void {
  while (world.tick < tick) step(world);
}

describe('central-bank reserve rate guard', () => {
  it('does not make parking deposits risk-free profit or outpay the default loan rate', () => {
    const world = createWorld({ seed: 10 });
    const targetReserves = 280_000;
    const currentReserves = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    const adjustment = targetReserves - currentReserves;
    const result = postTransaction(world.ledger, world.tick, 'Test reserve adjustment', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(adjustment) },
      { accountId: ACCOUNT_IDS.shareCapital, amount: toMoney(0 - adjustment) },
    ]);
    expect(result.ok).toBe(true);

    stepToTick(world, 960);

    // £2,800 is exactly the interest denominator in pence, so the first day's
    // integer interest is numerically the annual reserve rate in basis points.
    const impliedReserveRateBps = world.customerFiguresYesterday.interestEarned;
    expect(impliedReserveRateBps).toBe(200);
    expect(impliedReserveRateBps).toBeLessThanOrEqual(world.town.rivalSavingsRateBps);
    expect(impliedReserveRateBps).toBeLessThanOrEqual(world.savingsRateBps);
    expect(impliedReserveRateBps).toBeLessThan(world.loanRatesBps.low);
  });
});
