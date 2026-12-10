import {
  counterCashMidBand,
  formatMoney,
  getDeskCashBalance,
  getDrawerRefillPlan,
  type Branch,
  type Item,
  type Money,
  type World,
} from '@reserve/sim';

export interface DrawerCashEntry {
  counterId: string;
  label: string;
  cashPence: Money;
  refillTargetPence: number;
  refillAmountPence: number;
  refillExpected: boolean;
}

function counterSortValue(id: string): number {
  const match = /(\d+)$/u.exec(id);
  return match === null ? Number.MAX_SAFE_INTEGER : Number.parseInt(match[1] ?? '0', 10);
}

function compareCounterIds(left: string, right: string): number {
  const byNumber = counterSortValue(left) - counterSortValue(right);
  return byNumber !== 0 ? byNumber : left.localeCompare(right);
}

export function orderedTellerCounters(branch: Branch): readonly Item[] {
  return branch.items
    .filter((item) => item.type === 'teller-counter')
    .sort((a, b) => compareCounterIds(a.id, b.id));
}

export function drawerCashEntries(world: World, branch: Branch): DrawerCashEntry[] {
  const refillPlan = new Map(
    getDrawerRefillPlan(world, branch).map((entry) => [entry.counterId, entry]),
  );
  return orderedTellerCounters(branch).map((counter, index) => {
    const refill = refillPlan.get(counter.id);
    return {
      counterId: counter.id,
      label: `Counter ${index + 1}`,
      cashPence: getDeskCashBalance(world, counter.id),
      refillTargetPence: counterCashMidBand(branch, counter.id),
      refillAmountPence: refill?.amountPence ?? 0,
      refillExpected: refill !== undefined,
    };
  });
}

export function drawerRefillNeededPence(entries: readonly DrawerCashEntry[]): number {
  return entries.reduce((total, entry) => total + entry.refillAmountPence, 0);
}

export function drawersShortAtNextRefill(
  entries: readonly DrawerCashEntry[],
  vaultCashPence: number,
): boolean {
  const needed = drawerRefillNeededPence(entries);
  return needed > 0 && vaultCashPence < needed;
}

export function drawerCashTooltip(entries: readonly DrawerCashEntry[]): string {
  if (entries.length === 0) return 'No teller counters';
  return entries.map((entry) => `${entry.label}: ${formatMoney(entry.cashPence)}`).join('\n');
}

export const DRAWERS_SHORT_WARNING =
  'Drawers short: there will not be enough vault cash to top every staffed drawer back up at the next refill.';
