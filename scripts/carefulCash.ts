import {
  autoCashBandPence,
  getActiveBranch,
  suggestedNoticeThresholdPence,
  worldTimeAtTick,
  type World,
} from '@reserve/sim';

import { send } from './paceBank.ts';

/** What a sensible human does about big withdrawals with the tools the game
 * already has. Notices go on at the threshold the Bank panel suggests (the
 * 90th-percentile balance, rounded to £500 and at least £2,000), re-read
 * weekly as balances grow. The standing cash rule's band is set from the
 * busy-day figure the Bank panel shows — through autoCashBandPence, the same
 * exported formula the game's own auto mode uses, so the careful row stays a
 * honest reference for a human applying the formula by hand every week and
 * the two can never drift apart. */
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
  const band = autoCashBandPence(branch);
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: band.minVaultPence,
    maxVaultPence: band.maxVaultPence,
    branchId: branch.id,
  });
}
