import {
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
      refillTargetPence: refill?.refillTargetPence ?? 0,
      refillExpected: refill !== undefined,
    };
  });
}

export function drawersShortAtNextRefill(
  entries: readonly DrawerCashEntry[],
  vaultCashPence: number,
): boolean {
  const staffed = entries.filter((entry) => entry.refillExpected);
  const target = staffed.reduce((total, entry) => total + entry.refillTargetPence, 0);
  const drawerCash = staffed.reduce((total, entry) => total + entry.cashPence, 0);
  return target > 0 && vaultCashPence + drawerCash < target;
}

export function drawerCashTooltip(entries: readonly DrawerCashEntry[]): string {
  if (entries.length === 0) return 'No teller counters';
  return entries.map((entry) => `${entry.label}: ${formatMoney(entry.cashPence)}`).join('\n');
}

export const DRAWERS_SHORT_WARNING =
  "Drawers short: even after tonight's drawer cash returns to the vault, there will not be enough cash to fill every staffed drawer tomorrow.";
