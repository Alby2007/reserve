import { getAccountCapacity, hasUsableVault } from './banking.js';
import { getRooms } from './rooms.js';
import { getUsableCounters } from './workstations.js';
import {
  carriedCashAccountId,
  deskCashAccountId,
  getVaultCashBalance,
  type Branch,
  type World,
} from './world.js';

export type BranchOpeningChecklistItemId =
  'banking-hall' | 'vault' | 'records-office' | 'hired-teller' | 'order-cash' | 'services';

export interface BranchOpeningChecklistItem {
  id: BranchOpeningChecklistItemId;
  text: string;
  met: boolean;
  /**
   * Required items gate opening; suggested items never do — they exist so the
   * player learns the cash economy before the first empty-vault morning does.
   */
  required: boolean;
}

export interface BranchOpeningChecklist {
  items: BranchOpeningChecklistItem[];
  complete: boolean;
  missing: string[];
}

export interface BranchTradingStatus {
  opened: boolean;
  trading: boolean;
  missing: string[];
}

export interface BankTradingStatus {
  opened: boolean;
  trading: boolean;
  missing: string[];
}

export interface BankOpenStatus {
  open: boolean;
  missing: string[];
}

function key(position: { x: number; y: number }): string {
  return `${position.x},${position.y}`;
}

function hasHiredTeller(branch: Branch): boolean {
  return branch.staff.some((staff) => staff.role === 'teller' && !staff.fired);
}

function hasRecordsOffice(branch: Branch): boolean {
  return getRooms(branch).some((room) => {
    if (room.roomType !== 'office' || !room.valid) return false;
    const roomKeys = new Set(room.tiles.map(key));
    return branch.items.some((item) => item.type === 'filing-cabinet' && roomKeys.has(key(item)));
  });
}

function checklistItem(
  id: BranchOpeningChecklistItemId,
  text: string,
  met: boolean,
  required = true,
): BranchOpeningChecklistItem {
  return { id, text, met, required };
}

/** Cash physically anywhere in the branch — vault, desks, or tellers' hands. */
function branchCashHeld(world: World, branch: Branch): boolean {
  if (getVaultCashBalance(world, branch) > 0) return true;
  const balances = world.ledger.balances;
  for (const item of branch.items) {
    if (item.type === 'teller-counter' && (balances[deskCashAccountId(item.id)] ?? 0) > 0) {
      return true;
    }
  }
  return branch.staff.some((staff) => (balances[carriedCashAccountId(staff.id)] ?? 0) > 0);
}

/** What the player is offering when the doors open, in one line: a new game
 * starts with savings and current accounts on and personal loans off, and
 * nothing else tells them so. Information only — it never gates opening. */
function servicesChecklistText(world: World): string {
  const on: string[] = [];
  const off: string[] = [];
  (world.services.savings ? on : off).push('savings accounts');
  (world.services.current ? on : off).push('current accounts');
  (world.services['personal-loans'] ? on : off).push('personal loans');
  const list = (names: string[]): string => names.join(' and ');
  const parts: string[] = [];
  if (on.length > 0) parts.push(`${list(on)} ${on.length === 1 ? 'is' : 'are'} on`);
  if (off.length > 0) parts.push(`${list(off)} ${off.length === 1 ? 'is' : 'are'} off`);
  return `services: ${parts.join(', ')} — change them in Services`;
}

/** The per-branch requirements that must all be met before the branch can open. */
export function getBranchOpeningChecklist(world: World, branch: Branch): BranchOpeningChecklist {
  const items = [
    checklistItem(
      'banking-hall',
      'banking hall with a working teller counter',
      getUsableCounters(branch).length > 0,
    ),
    checklistItem('vault', 'usable vault', hasUsableVault(branch)),
    checklistItem('records-office', 'records office', hasRecordsOffice(branch)),
    checklistItem('hired-teller', 'hired teller', hasHiredTeller(branch)),
    checklistItem(
      'order-cash',
      'order cash for the vault',
      branchCashHeld(world, branch) || branch.pendingCashOrderPence > 0,
      false,
    ),
    checklistItem('services', servicesChecklistText(world), true, false),
  ];
  const missing = items.filter((item) => item.required && !item.met).map((item) => item.text);
  return { items, complete: missing.length === 0, missing };
}

function tradingMissing(branch: Branch): string[] {
  const missing: string[] = [];
  if (!hasUsableVault(branch)) missing.push('a usable vault');
  if (getUsableCounters(branch).length === 0) missing.push('a usable counter');
  if (!hasHiredTeller(branch)) missing.push('a hired teller');
  return missing;
}

/** Trading uses current equipment and staff, but opening itself is permanent. */
export function isBranchTrading(branch: Branch): boolean {
  return branch.opened && tradingMissing(branch).length === 0;
}

export function getBranchTradingStatus(branch: Branch): BranchTradingStatus {
  const missing = tradingMissing(branch);
  return {
    opened: branch.opened,
    trading: branch.opened && missing.length === 0,
    missing,
  };
}

/** Whether the bank can create joiners and gain trust: a trading branch plus account capacity. */
export function isBankTrading(world: World): boolean {
  return world.branches.some((branch) => isBranchTrading(branch)) && getAccountCapacity(world) > 0;
}

export function getBankTradingStatus(world: World): BankTradingStatus {
  const opened = world.branches.some((branch) => branch.opened);
  const missing: string[] = [];
  if (!opened) {
    missing.push('an opened branch');
  } else if (!world.branches.some((branch) => isBranchTrading(branch))) {
    const fewestMissing = world.branches
      .filter((branch) => branch.opened)
      .map((branch) => tradingMissing(branch))
      .reduce<string[]>(
        (best, candidate) =>
          best.length === 0 || candidate.length < best.length ? candidate : best,
        [],
      );
    missing.push(...fewestMissing);
  }
  if (getAccountCapacity(world) <= 0) missing.push('account capacity');
  return { opened, trading: isBankTrading(world), missing };
}

/** Back-compatible shape for the former bank-open query; `open` now means trading. */
export function getBankOpenStatus(world: World): BankOpenStatus {
  const status = getBankTradingStatus(world);
  return { open: status.trading, missing: status.missing };
}
