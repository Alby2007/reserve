import {
  getDrawerCashBalance,
  getDrawerRefillDemandPence,
  getVaultCashBalance,
  type Branch,
  type World,
} from '@reserve/sim';

/** Cash that could be collected without taking next morning's staffed-drawer refill away. */
export function regulatorSpareCashPence(world: World, branch: Branch): number {
  return Math.max(
    0,
    getVaultCashBalance(world, branch) +
      getDrawerCashBalance(world, branch) -
      getDrawerRefillDemandPence(world, branch),
  );
}
