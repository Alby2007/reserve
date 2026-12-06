import {
  getActiveBranch,
  getReservesBalance,
  getVaultCashBalance,
  TRANSIT_FEE_PENCE,
  type World,
} from '@reserve/sim';

import { send } from './paceBank.ts';
import type { StyleConfig } from './economyShared.ts';

export function orderCashIfNeeded(world: World, style: StyleConfig): void {
  const branch = getActiveBranch(world);
  if (branch.pendingCashOrderPence > 0) return;
  const vaultCash = getVaultCashBalance(world, branch);
  const shouldOrder = style.orderOnlyWhenEmpty
    ? vaultCash === 0
    : vaultCash < style.vaultThresholdPence;
  if (!shouldOrder) return;
  const available =
    getReservesBalance(world) - style.cashOrderReserveFloorPence - TRANSIT_FEE_PENCE;
  const amount = Math.min(style.cashOrderPence, Math.max(0, available));
  if (amount > 0) send(world, { type: 'cash.order', amount, branchId: branch.id });
}
