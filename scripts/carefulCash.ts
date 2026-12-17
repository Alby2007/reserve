import {
  busyDayWithdrawalsPence,
  getActiveBranch,
  getVaultCashCapacity,
  suggestedNoticeThresholdPence,
  worldTimeAtTick,
  type World,
} from '@reserve/sim';

import { send } from './paceBank.ts';

const CASH_BAND_STEP_PENCE = 50_000;
const CASH_BAND_FLOOR_PENCE = 300_000;

/** What a sensible human does about big withdrawals with the tools the game
 * already has. Notices go on at the threshold the Bank panel suggests (the
 * 90th-percentile balance, rounded to £500 and at least £2,000), re-read
 * weekly as balances grow. The standing cash rule's band is set from the
 * busy-day figure the Bank panel shows — the largest of the last seven days'
 * counter withdrawals: minimum one busy day, maximum twice that, in £500
 * steps, never below the original £3,000-£6,000 and never above what the
 * vault holds. */
export function maintainCarefulCash(world: World): void {
  const day = worldTimeAtTick(world.tick).day;
  if (day % 7 !== 1) return;
  const branch = getActiveBranch(world);
  send(world, {
    type: 'cash.set-notice-threshold',
    enabled: true,
    thresholdPence: suggestedNoticeThresholdPence(world),
    branchId: branch.id,
  });
  const capacity = getVaultCashCapacity(world);
  const busy = busyDayWithdrawalsPence(branch);
  const minimum = Math.min(
    capacity / 2,
    Math.max(CASH_BAND_FLOOR_PENCE, Math.ceil(busy / CASH_BAND_STEP_PENCE) * CASH_BAND_STEP_PENCE),
  );
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: minimum,
    maxVaultPence: Math.min(capacity, minimum * 2),
    branchId: branch.id,
  });
}
