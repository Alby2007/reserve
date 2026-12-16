/**
 * The per-product split of what unlent deposits earn or cost, for the
 * idle-deposit study documented in docs/lean-bank-findings.md. Measurement-only:
 * nothing here feeds back into the sim. The Bank panel's single figure is
 * `dailyCarryPence` in the sim; this split allocates the same pile across
 * the two deposit products in proportion to their balances, costs each
 * product's share at its own rate (current pays nothing), and earns the
 * reserve rate on each product's proportional share of the reserve-account
 * storage — exactly the allocation the brief specifies.
 *
 * Reconciliation against `dailyCarryPence` is expected to be close but not
 * exact, for two structural reasons the study reports rather than hides:
 * the panel's cost term truncates the balance-weighted average rate to
 * integer basis points before applying it, and every pence division in
 * both computations truncates independently.
 */
import {
  DAYS_PER_YEAR,
  dailyCarryPence,
  savingsBalancePence,
  totalDepositsPence,
  unlentDepositStoragePence,
  unlentDepositsPence,
  RESERVE_ANNUAL_RATE_BPS,
  type World,
} from '@reserve/sim';

export interface IdleCarrySplit {
  /** Pence of the unlent pile allocated to each product, proportional to
   *  balances. */
  savingsUnlentPence: number;
  currentUnlentPence: number;
  /** Pence of the reserve-account storage allocated to each product on the
   *  same proportions — the earning part. */
  savingsReservesPence: number;
  currentReservesPence: number;
  /** Daily cost of each product's share in pence: savings at the savings
   *  rate, current at zero. Positive means a cost. */
  savingsCostPence: number;
  currentCostPence: number;
  /** Daily reserve earnings of each product's share in pence. */
  savingsEarningsPence: number;
  currentEarningsPence: number;
  /** Daily carry per product in pence, positive meaning a cost — the
   *  figures the study reports. A negative savings carry means savings
   *  money parked in reserves earns more than it costs: the gap the brief
   *  is hunting. */
  savingsCarryPence: number;
  currentCarryPence: number;
  /** The panel figure for the same world state, the split's sum, and the
   *  difference between them. */
  panelCarryPence: number;
  splitCarrySumPence: number;
  reconciliationPence: number;
}

function truncAnnualDailyPence(amountPence: number, rateBps: number): number {
  return Math.trunc((amountPence * rateBps) / 10_000 / DAYS_PER_YEAR);
}

export function splitIdleCarryPence(
  world: World,
  reserveRateBps: number = RESERVE_ANNUAL_RATE_BPS,
): IdleCarrySplit {
  const unlent = unlentDepositsPence(world);
  const total = totalDepositsPence(world);
  const savingsBalance = savingsBalancePence(world);
  const reserves = unlentDepositStoragePence(world).reservesPence;
  // Proportional allocation in floating point, mirroring the trunc-only at
  // the final division of each term the way the panel figure does. When
  // there are no deposits at all there is nothing to allocate.
  const savingsShare = total === 0 ? 0 : savingsBalance / total;
  const savingsUnlent = unlent * savingsShare;
  const currentUnlent = unlent - savingsUnlent;
  const savingsReserves = reserves * savingsShare;
  const currentReserves = reserves - savingsReserves;
  const savingsCost = truncAnnualDailyPence(savingsUnlent, world.savingsRateBps);
  const currentCost = truncAnnualDailyPence(currentUnlent, 0);
  const savingsEarnings = truncAnnualDailyPence(savingsReserves, reserveRateBps);
  const currentEarnings = truncAnnualDailyPence(currentReserves, reserveRateBps);
  const savingsCarry = savingsCost - savingsEarnings;
  const currentCarry = currentCost - currentEarnings;
  const panelCarry = dailyCarryPence(world);
  const splitSum = savingsCarry + currentCarry;
  return {
    savingsUnlentPence: savingsUnlent,
    currentUnlentPence: currentUnlent,
    savingsReservesPence: savingsReserves,
    currentReservesPence: currentReserves,
    savingsCostPence: savingsCost,
    currentCostPence: currentCost,
    savingsEarningsPence: savingsEarnings,
    currentEarningsPence: currentEarnings,
    savingsCarryPence: savingsCarry,
    currentCarryPence: currentCarry,
    panelCarryPence: panelCarry,
    splitCarrySumPence: splitSum,
    reconciliationPence: panelCarry - splitSum,
  };
}
