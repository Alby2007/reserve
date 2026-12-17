import { describe, expect, it } from 'vitest';

import {
  createWorld,
  getActiveBranch,
  suggestedNoticeThresholdPence,
  toMoney,
  type World,
} from '@reserve/sim';

import { maintainCarefulCash } from '../scripts/carefulCash.ts';
import { buildPaceBank, send } from '../scripts/paceBank.ts';

function bankWorld(): World {
  const world = createWorld({ seed: 4, startingCash: 500_000_000 });
  buildPaceBank(world, true, { completeLoanDesk: true, tellerCount: 2 });
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: 300_000,
    maxVaultPence: 600_000,
  });
  return world;
}

function atDay(world: World, day: number): void {
  world.tick = (day - 1) * 1440 + 8 * 60;
}

describe('the careful-cash measurement player', () => {
  it('takes the notice threshold manual at the figure the Bank panel suggests', () => {
    const world = bankWorld();
    const branch = getActiveBranch(world);
    // New games start with notices enabled in auto; the careful player is the
    // manual-management control, so what its first maintenance does is take
    // the threshold over — same suggested figure, no longer auto.
    expect(branch.noticeThreshold.enabled).toBe(true);
    expect(branch.noticeThreshold.auto).toBe(true);
    atDay(world, 1);
    maintainCarefulCash(world);
    expect(branch.noticeThreshold.enabled).toBe(true);
    expect(branch.noticeThreshold.auto).toBe(false);
    expect(branch.noticeThreshold.thresholdPence).toBe(suggestedNoticeThresholdPence(world));
  });

  it('keeps the original band while the branch has no withdrawal history', () => {
    const world = bankWorld();
    atDay(world, 1);
    maintainCarefulCash(world);
    const policy = getActiveBranch(world).cashPolicy;
    expect(policy.enabled).toBe(true);
    expect(policy.minVaultPence).toBe(300_000);
    expect(policy.maxVaultPence).toBe(600_000);
  });

  it('moves its cash band up as the withdrawals grow, once a week, within what the vault holds', () => {
    const world = bankWorld();
    const branch = getActiveBranch(world);
    atDay(world, 1);
    maintainCarefulCash(world);
    // A heavier week: the busiest of the last seven days was £8,120.
    branch.withdrawnHistoryPence = [100_000, 300_000, 812_000, 200_000].map((pence) =>
      toMoney(pence),
    );
    // Mid-week it leaves the band alone.
    atDay(world, 4);
    maintainCarefulCash(world);
    expect(branch.cashPolicy.minVaultPence).toBe(300_000);
    atDay(world, 8);
    maintainCarefulCash(world);
    expect(branch.cashPolicy.minVaultPence).toBe(850_000);
    expect(branch.cashPolicy.maxVaultPence).toBe(1_700_000);
    // The bank grows again: the band follows, capped at the vault's capacity.
    branch.withdrawnHistoryPence = [toMoney(9_000_000), toMoney(100_000)];
    atDay(world, 15);
    maintainCarefulCash(world);
    expect(branch.cashPolicy.minVaultPence).toBe(5_000_000);
    expect(branch.cashPolicy.maxVaultPence).toBe(10_000_000);
  });
});
