import {
  getDrawerCashBalance,
  getDrawerRefillDemandPence,
  getVaultCashBalance,
  toMoney,
  type Branch,
  type Money,
  type World,
} from '@reserve/sim';

/** Cash that could be collected without taking next morning's staffed-drawer refill away. */
export function regulatorSpareCashPence(world: World, branch: Branch): Money {
  return toMoney(
    Math.max(
      0,
      getVaultCashBalance(world, branch) +
        getDrawerCashBalance(world, branch) -
        getDrawerRefillDemandPence(world, branch),
    ),
  );
}
