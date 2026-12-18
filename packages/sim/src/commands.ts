import {
  RUSH_DELIVERY_FEE_PENCE,
  RUSH_DELIVERY_MINUTES,
  LOAN_RATE_STEP_BPS,
  MAX_LOAN_RATE_BPS,
  MIN_LOAN_RATE_BPS,
  CHAIR_COST_PENCE,
  LOAN_AMOUNT_STEP_PENCE,
  LOAN_MAX_AMOUNT_PENCE,
  LOAN_MIN_AMOUNT_PENCE,
  COUNTER_CASH_CAPACITY_STEP_PENCE,
  COUNTER_CASH_FLOAT_STEP_PENCE,
  CURRENT_ACCOUNT_FEE_STEP_PENCE,
  DESK_COST_PENCE,
  DOOR_COST_PREMIUM_PENCE,
  FILING_CABINET_COST_PENCE,
  FLOOR_COST_PENCE,
  FOUNDATION_COST_PREMIUM_PENCE,
  SAFE_COST_PENCE,
  MAX_COUNTER_CASH_CAPACITY_PENCE,
  MAX_CURRENT_ACCOUNT_FEE_PENCE,
  MIN_COUNTER_CASH_CAPACITY_PENCE,
  MAX_SAVINGS_RATE_BPS,
  SAVINGS_RATE_STEP_BPS,
  TELLER_COUNTER_COST_PENCE,
  VAULT_CAPACITY_PER_SAFE_PENCE,
  VAULT_DOOR_COST_PREMIUM_PENCE,
  WALL_COST_PENCE,
} from './constants.js';
import { structureRemovalValue } from './tileComponents.js';
import {
  autoCashBandPence,
  enforceVaultCapacity,
  getBranchVaultCashCapacity,
  paymentEntries,
  paymentEntriesAcrossBranches,
  suggestedNoticeThresholdPence,
} from './banking.js';
import {
  cashCollectionRejection,
  cashOrderRejection,
  cashRushOrderRejection,
} from './cashShipments.js';
import { dailyLimitTrustCost, localEconomyEmergencyStigmaTrustCost } from './localEconomy.js';
import { emergencyBorrowRejection, emergencyRepayRejection } from './emergencyBorrowing.js';
import { noteEmergencyDraw, noteEmergencyRepayment } from './emergencyLender.js';
import { reconcileCustomersAfterLayoutChange } from './customers.js';
import type { CommandRejectedEvent, SimEvent } from './events.js';
import { getEnclosedAreas, isInBounds, tileIndex, type TilePosition } from './grid.js';
import { ACCOUNT_IDS, postTransaction, type LedgerEntry } from './ledger.js';
import { formatMoney, isMoneyValue, toMoney, type Money } from './money.js';
import { getBranchOpeningChecklist } from './opening.js';
import { createStaffMember, payHiredStaffIfNeeded, reconcileStaffCounters } from './staff.js';
import { validateStaffProfile, type StaffProfile } from './staffProfile.js';
import { candidateExpired, findStaffCandidate, vacateStaffCandidate } from './staffPool.js';
import { worldTimeAtTick } from './time.js';
import {
  ensureAssetAccount,
  rushTransitAccountId,
  deskCashAccountId,
  getBranchCashBalance,
  getCashBalance,
  itemTiles,
  vaultCashAccountId,
  type DoorOrientation,
  type FloorKind,
  type Item,
  type ItemFacing,
  type ItemType,
  type RoomType,
  type ServiceId,
  type StructureKind,
  type LoanRatesBps,
  type LoanRisk,
  type World,
  type Branch,
  type CashPolicy,
  getDeskCashBalance,
  getEmergencyBorrowingOwed,
} from './world.js';

export interface DebugSpendCommand {
  type: 'debug.spend';
  amount: number;
}

export interface DebugSetTrustCommand {
  type: 'debug.set-trust';
  trust: number;
}

export interface BuildFoundationCommand {
  type: 'build.foundation';
  x: number;
  y: number;
  width: number;
  height: number;
  branchId?: string;
}

export interface BuildFloorCommand {
  type: 'build.floor';
  x: number;
  y: number;
  width: number;
  height: number;
  branchId?: string;
}

export interface BuildWallCommand {
  type: 'build.wall';
  from: TilePosition;
  to: TilePosition;
  branchId?: string;
}

export interface BuildDoorCommand {
  type: 'build.door';
  x: number;
  y: number;
  orientation?: DoorOrientation;
  branchId?: string;
}

export interface BuildDemolishCommand {
  type: 'build.demolish';
  x: number;
  y: number;
  width: number;
  height: number;
  branchId?: string;
}

export interface BuildBulldozeCommand {
  type: 'build.bulldoze';
  x: number;
  y: number;
  width: number;
  height: number;
  branchId?: string;
}

export interface BuildVaultDoorCommand {
  type: 'build.vault-door';
  x: number;
  y: number;
  orientation?: DoorOrientation;
  branchId?: string;
}

export interface ItemPlaceCommand {
  type: 'item.place';
  itemType: ItemType;
  x: number;
  y: number;
  facing: ItemFacing;
  branchId?: string;
}

export interface AssetSellCommand {
  type: 'asset.sell';
  x: number;
  y: number;
  branchId?: string;
}

export interface RoomAssignCommand {
  type: 'room.assign';
  x: number;
  y: number;
  roomType: RoomType;
  branchId?: string;
}

export interface RoomClearCommand {
  type: 'room.clear';
  x: number;
  y: number;
  branchId?: string;
}

export interface CashOrderCommand {
  type: 'cash.order';
  amount: number;
  branchId?: string;
}

export interface CashRushOrderCommand {
  type: 'cash.rush-order';
  amountPence: number;
  branchId?: string;
}

export interface CashSetNoticeThresholdCommand {
  type: 'cash.set-notice-threshold';
  enabled: boolean;
  thresholdPence: number;
  branchId?: string;
}

export interface CashSetDailyLimitCommand {
  type: 'cash.set-daily-limit';
  enabled: boolean;
  limitPence: number;
}

export interface CashCollectCommand {
  type: 'cash.collect';
  amount: number;
  branchId?: string;
}

export interface CashSetPolicyCommand {
  type: 'cash.set-policy';
  enabled: boolean;
  minVaultPence: number;
  maxVaultPence: number;
  branchId?: string;
}

export interface CashUseAutoCommand {
  type: 'cash.use-auto';
  /** Which setting hands itself back to auto: the standing cash rule's band
   * or the notice threshold, independently. Recomputes straight away. */
  setting: 'cash-policy' | 'notice-threshold';
  branchId?: string;
}

export interface ReservesBorrowCommand {
  type: 'reserves.borrow';
  amountPence: number;
}

export interface ReservesRepayCommand {
  type: 'reserves.repay';
  amountPence: number;
}

export interface BranchOpenCommand {
  type: 'branch.open';
  branchId?: string;
}

export interface SavingsSetRateCommand {
  type: 'savings.set-rate';
  rateBps: number;
}

export interface SavingsSetAccountLimitCommand {
  type: 'savings.set-account-limit';
  limit: number | null;
}

export interface ServiceSetCommand {
  type: 'service.set';
  service: ServiceId;
  enabled: boolean;
}

export interface CurrentSetFeeCommand {
  type: 'current.set-fee';
  feePence: number;
}

export interface LoansSetRateCommand {
  type: 'loans.set-rate';
  rateBps: number;
}

export interface LoansSetBandRateCommand {
  type: 'loans.set-band-rate';
  band: LoanRisk;
  rateBps: number;
}

export interface LoansSetBandCapCommand {
  type: 'loans.set-band-cap';
  band: LoanRisk;
  capPence: number;
}

export interface LoansSetStrictnessCommand {
  type: 'loans.set-strictness';
  strictness: 'strict' | 'normal' | 'loose';
}

export interface LoansSetMinimumReserveCommand {
  type: 'loans.set-minimum-reserve';
  amount: number;
}

export interface StaffHireCommand {
  type: 'staff.hire';
  role: 'teller' | 'loan-officer';
  /** Candidate-pool hire used by the player-facing HUD. */
  candidateId?: string;
  /** DEV/HARNESS SEAM: explicit quality profile. Omitting both candidateId and profile is the
   * role-only dev/harness hire: baseline Common 50/50. The HUD uses neither seam. */
  profile?: StaffProfile;
  branchId?: string;
}

export interface StaffPassCommand {
  type: 'staff.pass';
  candidateId: string;
}

export interface StaffFireCommand {
  type: 'staff.fire';
  staffId: string;
  branchId?: string;
}

export interface CounterSetCashBandCommand {
  type: 'counter.set-cash-band';
  counterId: string;
  capacityPence: number;
  floatPence: number;
  branchId?: string;
}

export type Command =
  | DebugSpendCommand
  | DebugSetTrustCommand
  | BuildFoundationCommand
  | BuildFloorCommand
  | BuildWallCommand
  | BuildDoorCommand
  | BuildVaultDoorCommand
  | BuildDemolishCommand
  | BuildBulldozeCommand
  | ItemPlaceCommand
  | AssetSellCommand
  | RoomAssignCommand
  | RoomClearCommand
  | CashOrderCommand
  | CashRushOrderCommand
  | CashSetDailyLimitCommand
  | CashSetNoticeThresholdCommand
  | CashCollectCommand
  | CashSetPolicyCommand
  | CashUseAutoCommand
  | BranchOpenCommand
  | SavingsSetRateCommand
  | SavingsSetAccountLimitCommand
  | ServiceSetCommand
  | CurrentSetFeeCommand
  | LoansSetRateCommand
  | LoansSetBandRateCommand
  | LoansSetBandCapCommand
  | LoansSetStrictnessCommand
  | LoansSetMinimumReserveCommand
  | StaffHireCommand
  | StaffPassCommand
  | StaffFireCommand
  | CounterSetCashBandCommand
  | ReservesBorrowCommand
  | ReservesRepayCommand;

export type CommandQuote =
  | {
      ok: true;
      cost: Money;
      refund: Money;
      writeOff: Money;
      removedItemCount: number;
      affectedTiles: TilePosition[];
    }
  | { ok: false; reason: string };

interface TileMutation extends TilePosition {
  floor: FloorKind;
  foundation: boolean;
  structure: StructureKind;
  bookValue: Money;
  zone: RoomType | null;
  doorOrientation?: DoorOrientation;
}

export type CommandPlan =
  | {
      ok: true;
      commandType: string;
      description: string;
      cost: Money;
      refund: Money;
      affectedTiles: TilePosition[];
      mutations: TileMutation[];
      itemPlacements: Item[];
      itemRemovalIds: string[];
      entries: LedgerEntry[];
      writeOff?: Money;
      removedItemCount?: number;
      staffHire?: boolean;
      staffPassCandidateId?: string;
      staffFireId?: string;
      cashOrderPence?: Money;
      rushOrderPence?: Money;
      cashCollectionPence?: Money;
      cashPolicy?: CashPolicy;
      noticeThreshold?: { enabled: boolean; auto: boolean; thresholdPence: Money };
      dailyCashLimit?: { enabled: boolean; limitPence: Money };
      dailyLimitTrustCostApplied?: boolean;
      savingsRateBps?: number;
      savingsAccountLimit?: number | null;
      serviceId?: ServiceId;
      serviceEnabled?: boolean;
      currentAccountFeePence?: Money;
      loanRatesBps?: LoanRatesBps;
      loanBandCapsPence?: Record<LoanRisk, Money>;
      loanStrictness?: 'strict' | 'normal' | 'loose';
      debugSetTrust?: number;
      loanMinimumReservePence?: Money;
      branchOpen?: boolean;
      reservesBorrowPence?: Money;
      reservesRepayPence?: Money;
      counterCashBand?: { counterId: string; capacityPence: number; floatPence: number };
      branch?: Branch;
    }
  | { ok: false; commandType: string; reason: string };

function rejection(world: World, commandType: string, reason: string): CommandRejectedEvent {
  return { type: 'command.rejected', tick: world.tick, commandType, reason };
}

function commandTypeOf(command: unknown): string {
  if (typeof command !== 'object' || command === null || !('type' in command)) {
    return 'unknown';
  }

  const type = command.type;
  return typeof type === 'string' ? type : 'unknown';
}

const BRANCH_COMMAND_TYPES = new Set([
  'build.foundation',
  'build.floor',
  'build.wall',
  'build.door',
  'build.vault-door',
  'build.demolish',
  'build.bulldoze',
  'item.place',
  'asset.sell',
  'room.assign',
  'room.clear',
  'staff.hire',
  'staff.fire',
  'cash.order',
  'cash.rush-order',
  'cash.set-notice-threshold',
  'cash.set-daily-limit',
  'cash.collect',
  'cash.set-policy',
  'cash.use-auto',
  'branch.open',
  'counter.set-cash-band',
]);

function resolveCommandBranch(
  world: World,
  command: unknown,
): { ok: true; branch: Branch } | { ok: false; reason: string } {
  const branchId = isRecord(command) ? command['branchId'] : undefined;
  if (branchId === undefined) {
    if (world.branches.length === 1) return { ok: true, branch: world.branches[0] };
    return { ok: false, reason: 'branchId is required when the bank has more than one branch' };
  }
  if (typeof branchId !== 'string' || branchId.length === 0) {
    return { ok: false, reason: 'branchId must be a non-empty string' };
  }
  const branch = world.branches.find((candidate) => candidate.id === branchId);
  if (branch === undefined) return { ok: false, reason: `unknown branch: ${branchId}` };
  return { ok: true, branch };
}

function isNonNegativeSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
}

function isPositiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function validPosition(position: TilePosition): boolean {
  return isNonNegativeSafeInteger(position.x) && isNonNegativeSafeInteger(position.y);
}

function rectangleIsInBounds(
  branch: Branch,
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  return (
    isNonNegativeSafeInteger(x) &&
    isNonNegativeSafeInteger(y) &&
    isPositiveSafeInteger(width) &&
    isPositiveSafeInteger(height) &&
    x + width <= branch.grid.width &&
    y + height <= branch.grid.height
  );
}

function mutationAt(
  branch: Branch,
  mutations: Map<string, TileMutation>,
  x: number,
  y: number,
): {
  tileFloor: FloorKind;
  tileFoundation: boolean;
  tileStructure: StructureKind;
  bookValue: Money;
  zone: RoomType | null;
} {
  const key = `${x},${y}`;
  const existing = mutations.get(key);
  if (existing !== undefined) {
    return {
      tileFloor: existing.floor,
      tileFoundation: existing.foundation,
      tileStructure: existing.structure,
      bookValue: existing.bookValue,
      zone: existing.zone,
    };
  }

  const tile = branch.grid.tiles[tileIndex(branch.grid, x, y)];
  return {
    tileFloor: tile?.floor ?? 'ground',
    tileFoundation: tile?.foundation ?? false,
    tileStructure: tile?.structure ?? 'none',
    bookValue: tile?.bookValue ?? toMoney(0),
    zone: tile?.zone ?? null,
  };
}

function recordMutation(
  branch: Branch,
  mutations: Map<string, TileMutation>,
  x: number,
  y: number,
  floor: FloorKind,
  foundation: boolean,
  structure: StructureKind,
  addedBookValue: number,
  zone?: RoomType | null,
): void {
  const current = mutationAt(branch, mutations, x, y);
  mutations.set(`${x},${y}`, {
    x,
    y,
    floor,
    foundation,
    structure,
    bookValue: toMoney(current.bookValue + addedBookValue),
    zone: zone === undefined ? current.zone : zone,
  });
}

function finishConstructionPlan(
  world: World,
  branch: Branch,
  commandType: string,
  description: string,
  costValue: number,
  mutations: Map<string, TileMutation>,
  noOpReason: string,
): CommandPlan {
  const changed = [...mutations.values()].sort(
    (first, second) => first.y - second.y || first.x - second.x,
  );
  if (changed.length === 0) {
    return { ok: false, commandType, reason: noOpReason };
  }

  if (!Number.isSafeInteger(costValue) || costValue <= 0) {
    return { ok: false, commandType, reason: 'construction cost must be a positive safe integer' };
  }

  const cash = getBranchCashBalance(world, branch);
  if (costValue > cash) {
    return {
      ok: false,
      commandType,
      reason: `insufficient cash: cost is ${formatMoney(toMoney(costValue))} but only ${formatMoney(toMoney(cash))} is available`,
    };
  }

  const cost = toMoney(costValue);
  return {
    ok: true,
    commandType,
    description,
    cost,
    refund: toMoney(0),
    affectedTiles: changed.map(({ x, y }) => ({ x, y })),
    mutations: changed,
    itemPlacements: [],
    itemRemovalIds: [],
    entries: paymentEntries(world, branch, ACCOUNT_IDS.premises, cost),
  };
}

const ITEM_COSTS: Record<ItemType, number> = {
  'teller-counter': TELLER_COUNTER_COST_PENCE,
  chair: CHAIR_COST_PENCE,
  desk: DESK_COST_PENCE,
  'filing-cabinet': FILING_CABINET_COST_PENCE,
  safe: SAFE_COST_PENCE,
};

const ITEM_TYPES = new Set<ItemType>(['teller-counter', 'chair', 'desk', 'filing-cabinet', 'safe']);
const FACINGS = new Set<ItemFacing>(['north', 'east', 'south', 'west']);
const ROOM_TYPES = new Set<RoomType>(['banking-hall', 'vault', 'office']);

function itemAt(branch: Branch, x: number, y: number): Item | undefined {
  return branch.items.find((item) => itemTiles(item).some((tile) => tile.x === x && tile.y === y));
}

function itemNear(branch: Branch, x: number, y: number): boolean {
  return branch.items.some((item) =>
    itemTiles(item).some((tile) => Math.abs(tile.x - x) + Math.abs(tile.y - y) === 1),
  );
}

function itemInRectangle(item: Item, x: number, y: number, width: number, height: number): boolean {
  return itemTiles(item).some(
    (tile) => tile.x >= x && tile.y >= y && tile.x < x + width && tile.y < y + height,
  );
}

function isDoorLike(structure: StructureKind): boolean {
  return structure === 'door' || structure === 'vault-door';
}

function planDebugSpend(world: World, command: DebugSpendCommand): CommandPlan {
  const commandType = command.type;
  if (!isMoneyValue(command.amount) || command.amount <= 0) {
    return {
      ok: false,
      commandType,
      reason: 'spend amount must be a positive integer number of pence',
    };
  }

  const cash = getCashBalance(world);
  if (command.amount > cash) {
    return {
      ok: false,
      commandType,
      reason: `insufficient cash: cost is ${formatMoney(toMoney(command.amount))} but only ${formatMoney(toMoney(cash))} is available`,
    };
  }

  const amount = toMoney(command.amount);
  return {
    ok: true,
    commandType,
    description: 'Debug spend',
    cost: amount,
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: paymentEntriesAcrossBranches(world, ACCOUNT_IDS.miscellaneousExpense, amount),
  };
}

function planDebugSetTrust(command: DebugSetTrustCommand): CommandPlan {
  const commandType = command.type;
  if (!Number.isSafeInteger(command.trust) || command.trust < 0 || command.trust > 100) {
    return {
      ok: false,
      commandType,
      reason: 'trust must be a whole number from 0 to 100',
    };
  }
  return {
    ok: true,
    commandType,
    description: 'Debug set trust',
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    debugSetTrust: command.trust,
  };
}

function planFoundation(
  world: World,
  branch: Branch,
  command: BuildFoundationCommand,
): CommandPlan {
  const commandType = command.type;
  if (!isPositiveSafeInteger(command.width) || !isPositiveSafeInteger(command.height)) {
    return { ok: false, commandType, reason: 'foundation dimensions must be positive integers' };
  }
  if (command.width < 3 || command.height < 3) {
    return { ok: false, commandType, reason: 'foundation must be at least 3 x 3' };
  }
  if (!rectangleIsInBounds(branch, command.x, command.y, command.width, command.height)) {
    return { ok: false, commandType, reason: 'foundation rectangle is out of bounds' };
  }
  if (
    branch.items.some((item) =>
      itemInRectangle(item, command.x, command.y, command.width, command.height),
    )
  ) {
    return { ok: false, commandType, reason: 'foundation rectangle contains an item' };
  }

  const mutations = new Map<string, TileMutation>();
  let cost = 0;

  for (let y = command.y; y < command.y + command.height; y += 1) {
    for (let x = command.x; x < command.x + command.width; x += 1) {
      const tile = branch.grid.tiles[tileIndex(branch.grid, x, y)];
      if (tile === undefined) {
        return { ok: false, commandType, reason: 'foundation rectangle is out of bounds' };
      }

      const perimeter =
        x === command.x ||
        y === command.y ||
        x === command.x + command.width - 1 ||
        y === command.y + command.height - 1;

      const floorComponent = tile.floor === 'ground' ? FLOOR_COST_PENCE : 0;
      const foundationComponent = tile.foundation ? 0 : FOUNDATION_COST_PREMIUM_PENCE;
      const wallComponent = perimeter && tile.structure === 'none' ? WALL_COST_PENCE : 0;
      const tileCost = floorComponent + foundationComponent + wallComponent;
      if (tileCost > 0) {
        recordMutation(
          branch,
          mutations,
          x,
          y,
          floorComponent > 0 ? 'indoor' : tile.floor,
          foundationComponent > 0 ? true : tile.foundation,
          wallComponent > 0 ? 'wall' : tile.structure,
          tileCost,
          wallComponent > 0 ? null : undefined,
        );
        cost += tileCost;
      }
    }
  }

  return finishConstructionPlan(
    world,
    branch,
    commandType,
    'Build foundation',
    cost,
    mutations,
    'foundation would not change any tiles',
  );
}

function planFloor(world: World, branch: Branch, command: BuildFloorCommand): CommandPlan {
  const commandType = command.type;
  if (!isPositiveSafeInteger(command.width) || !isPositiveSafeInteger(command.height)) {
    return { ok: false, commandType, reason: 'floor dimensions must be positive integers' };
  }
  if (!rectangleIsInBounds(branch, command.x, command.y, command.width, command.height)) {
    return { ok: false, commandType, reason: 'floor rectangle is out of bounds' };
  }

  const mutations = new Map<string, TileMutation>();
  let cost = 0;

  for (let y = command.y; y < command.y + command.height; y += 1) {
    for (let x = command.x; x < command.x + command.width; x += 1) {
      const tile = branch.grid.tiles[tileIndex(branch.grid, x, y)];
      if (tile === undefined) {
        return { ok: false, commandType, reason: 'floor rectangle is out of bounds' };
      }

      if (tile.floor === 'ground' && tile.structure === 'none') {
        recordMutation(
          branch,
          mutations,
          x,
          y,
          'indoor',
          tile.foundation,
          'none',
          FLOOR_COST_PENCE,
        );
        cost += FLOOR_COST_PENCE;
      }
    }
  }

  return finishConstructionPlan(
    world,
    branch,
    commandType,
    'Build floor',
    cost,
    mutations,
    'floor rectangle would not change any tiles',
  );
}

function planWall(world: World, branch: Branch, command: BuildWallCommand): CommandPlan {
  const commandType = command.type;
  if (!validPosition(command.from) || !validPosition(command.to)) {
    return { ok: false, commandType, reason: 'wall endpoints must be non-negative integer tiles' };
  }
  if (
    !isInBounds(branch.grid, command.from.x, command.from.y) ||
    !isInBounds(branch.grid, command.to.x, command.to.y)
  ) {
    return { ok: false, commandType, reason: 'wall line is out of bounds' };
  }

  const horizontal = command.from.y === command.to.y;
  const vertical = command.from.x === command.to.x;
  if (!horizontal && !vertical) {
    return { ok: false, commandType, reason: 'wall line must be horizontal or vertical' };
  }

  const mutations = new Map<string, TileMutation>();
  let cost = 0;
  const positions: TilePosition[] = [];

  if (horizontal) {
    const y = command.from.y;
    const start = Math.min(command.from.x, command.to.x);
    const end = Math.max(command.from.x, command.to.x);
    for (let x = start; x <= end; x += 1) {
      positions.push({ x, y });
    }
  } else {
    const x = command.from.x;
    const start = Math.min(command.from.y, command.to.y);
    const end = Math.max(command.from.y, command.to.y);
    for (let y = start; y <= end; y += 1) {
      positions.push({ x, y });
    }
  }

  if (positions.some((position) => itemAt(branch, position.x, position.y) !== undefined)) {
    return { ok: false, commandType, reason: 'wall line contains an item' };
  }

  for (const position of positions) {
    const tile = branch.grid.tiles[tileIndex(branch.grid, position.x, position.y)];
    if (tile?.structure === 'none') {
      recordMutation(
        branch,
        mutations,
        position.x,
        position.y,
        tile.floor,
        tile.foundation,
        'wall',
        WALL_COST_PENCE,
        null,
      );
      cost += WALL_COST_PENCE;
    }
  }

  return finishConstructionPlan(
    world,
    branch,
    commandType,
    'Build wall',
    cost,
    mutations,
    'wall line would not change any tiles',
  );
}

function structureAt(branch: Branch, x: number, y: number): StructureKind {
  if (!isInBounds(branch.grid, x, y)) {
    return 'none';
  }

  return branch.grid.tiles[tileIndex(branch.grid, x, y)]?.structure ?? 'none';
}

function isSupportStructure(structure: StructureKind): boolean {
  return structure === 'wall' || isDoorLike(structure);
}

function planDoorLike(
  world: World,
  branch: Branch,
  command: BuildDoorCommand | BuildVaultDoorCommand,
): CommandPlan {
  const commandType = command.type;
  const vault = command.type === 'build.vault-door';
  const label = vault ? 'vault door' : 'door';
  const structure: StructureKind = vault ? 'vault-door' : 'door';
  const premium = vault ? VAULT_DOOR_COST_PREMIUM_PENCE : DOOR_COST_PREMIUM_PENCE;

  if (!isNonNegativeSafeInteger(command.x) || !isNonNegativeSafeInteger(command.y)) {
    return {
      ok: false,
      commandType,
      reason: `${label} position must be a non-negative integer tile`,
    };
  }
  if (!isInBounds(branch.grid, command.x, command.y)) {
    return { ok: false, commandType, reason: `${label} position is out of bounds` };
  }
  const orientation = command.orientation;
  if (orientation !== undefined && orientation !== 'horizontal' && orientation !== 'vertical') {
    return { ok: false, commandType, reason: `${label} orientation is unknown` };
  }

  const tile = branch.grid.tiles[tileIndex(branch.grid, command.x, command.y)];
  if (tile?.structure === structure) {
    return { ok: false, commandType, reason: `tile already holds a ${label}` };
  }
  if (isDoorLike(tile?.structure ?? 'none')) {
    return { ok: false, commandType, reason: 'tile already holds a door' };
  }
  if (tile?.structure !== 'wall') {
    return { ok: false, commandType, reason: `${label}s can only be placed on wall tiles` };
  }
  if (itemNear(branch, command.x, command.y)) {
    return { ok: false, commandType, reason: `${label}s cannot be placed next to an item` };
  }

  const north = structureAt(branch, command.x, command.y - 1);
  const south = structureAt(branch, command.x, command.y + 1);
  const east = structureAt(branch, command.x + 1, command.y);
  const west = structureAt(branch, command.x - 1, command.y);
  let supported: boolean;
  if (orientation === 'horizontal') {
    // Explicit player intent: the door must be embedded in the chosen wall
    // line, but perpendicular neighbours no longer disqualify — that is the
    // corner/T-junction case rotation exists for.
    supported = isSupportStructure(east) && isSupportStructure(west);
  } else if (orientation === 'vertical') {
    supported = isSupportStructure(north) && isSupportStructure(south);
  } else {
    const verticalSupport =
      isSupportStructure(north) &&
      isSupportStructure(south) &&
      !isSupportStructure(east) &&
      !isSupportStructure(west);
    const horizontalSupport =
      isSupportStructure(east) &&
      isSupportStructure(west) &&
      !isSupportStructure(north) &&
      !isSupportStructure(south);
    supported = verticalSupport || horizontalSupport;
  }

  if (!supported) {
    return {
      ok: false,
      commandType,
      reason:
        orientation === undefined
          ? `${label} requires wall or door neighbours on two opposite sides only`
          : `${label} requires wall or door neighbours on both sides of the chosen wall line`,
    };
  }

  const mutations = new Map<string, TileMutation>();
  recordMutation(
    branch,
    mutations,
    command.x,
    command.y,
    tile.floor,
    tile.foundation,
    structure,
    premium,
    null,
  );
  if (orientation !== undefined) {
    const placed = mutations.get(`${command.x},${command.y}`);
    if (placed !== undefined) {
      placed.doorOrientation = orientation;
    }
  }

  return finishConstructionPlan(
    world,
    branch,
    commandType,
    vault ? 'Build vault door' : 'Build door',
    premium,
    mutations,
    `${label} would not change any tiles`,
  );
}

function validateRectangle(
  commandType: string,
  noun: string,
  branch: Branch,
  command: { x: number; y: number; width: number; height: number },
): string | null {
  if (!isPositiveSafeInteger(command.width) || !isPositiveSafeInteger(command.height)) {
    return `${noun} dimensions must be positive integers`;
  }
  if (!rectangleIsInBounds(branch, command.x, command.y, command.width, command.height)) {
    return `${noun} rectangle is out of bounds`;
  }
  return null;
}

function sortedMutations(mutations: Map<string, TileMutation>): TileMutation[] {
  return [...mutations.values()].sort((first, second) => first.y - second.y || first.x - second.x);
}

function planBulldoze(world: World, branch: Branch, command: BuildBulldozeCommand): CommandPlan {
  const commandType = command.type;
  const invalid = validateRectangle(commandType, 'bulldoze', branch, command);
  if (invalid !== null) {
    return { ok: false, commandType, reason: invalid };
  }

  const mutations = new Map<string, TileMutation>();
  const removedItems = branch.items.filter((item) =>
    itemInRectangle(item, command.x, command.y, command.width, command.height),
  );
  let removedTileBookValue = 0;
  let removedItemBookValue = 0;

  for (let y = command.y; y < command.y + command.height; y += 1) {
    for (let x = command.x; x < command.x + command.width; x += 1) {
      const tile = branch.grid.tiles[tileIndex(branch.grid, x, y)];
      if (tile === undefined) {
        return { ok: false, commandType, reason: 'bulldoze rectangle is out of bounds' };
      }

      if (
        tile.floor !== 'ground' ||
        tile.foundation ||
        tile.structure !== 'none' ||
        tile.bookValue !== 0 ||
        tile.zone !== null
      ) {
        removedTileBookValue += tile.bookValue;
        mutations.set(`${x},${y}`, {
          x,
          y,
          floor: 'ground',
          foundation: false,
          structure: 'none',
          bookValue: toMoney(0),
          zone: null,
        });
      }
    }
  }

  for (const item of removedItems) {
    removedItemBookValue += item.bookValue;
  }

  const changed = sortedMutations(mutations);
  if (changed.length === 0 && removedItems.length === 0) {
    return { ok: false, commandType, reason: 'bulldoze would not change any tiles' };
  }
  const removedBookValue = removedTileBookValue + removedItemBookValue;
  if (!Number.isSafeInteger(removedBookValue) || removedBookValue < 0) {
    return { ok: false, commandType, reason: 'removed book value must be a safe integer' };
  }

  const writeOff = toMoney(removedBookValue);
  const affected = new Map<string, TilePosition>();
  for (const mutation of changed) {
    affected.set(`${mutation.x},${mutation.y}`, { x: mutation.x, y: mutation.y });
  }
  for (const item of removedItems) {
    for (const position of itemTiles(item)) {
      affected.set(`${position.x},${position.y}`, { x: position.x, y: position.y });
    }
  }
  const affectedTiles = [...affected.values()].sort(
    (first, second) => first.y - second.y || first.x - second.x,
  );

  return {
    ok: true,
    commandType,
    description: 'Bulldoze construction',
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles,
    mutations: changed,
    itemPlacements: [],
    itemRemovalIds: removedItems.map((item) => item.id),
    writeOff,
    removedItemCount: removedItems.length,
    entries: [
      { accountId: ACCOUNT_IDS.premises, amount: toMoney(0 - toMoney(removedTileBookValue)) },
      { accountId: ACCOUNT_IDS.equipment, amount: toMoney(0 - toMoney(removedItemBookValue)) },
      { accountId: ACCOUNT_IDS.writeOffs, amount: writeOff },
    ],
  };
}

function planDemolish(world: World, branch: Branch, command: BuildDemolishCommand): CommandPlan {
  const commandType = command.type;
  const invalid = validateRectangle(commandType, 'demolition', branch, command);
  if (invalid !== null) {
    return { ok: false, commandType, reason: invalid };
  }

  const mutations = new Map<string, TileMutation>();
  let removedBookValue = 0;

  for (let y = command.y; y < command.y + command.height; y += 1) {
    for (let x = command.x; x < command.x + command.width; x += 1) {
      const tile = branch.grid.tiles[tileIndex(branch.grid, x, y)];
      if (tile === undefined) {
        return { ok: false, commandType, reason: 'demolition rectangle is out of bounds' };
      }
      if (tile.structure === 'none') {
        continue;
      }

      const removalValue = structureRemovalValue(tile.structure);
      removedBookValue += removalValue;
      mutations.set(`${x},${y}`, {
        x,
        y,
        floor: tile.floor,
        foundation: tile.foundation,
        structure: 'none',
        bookValue: toMoney(tile.bookValue - removalValue),
        zone: tile.zone,
      });
    }
  }

  const changed = sortedMutations(mutations);
  if (changed.length === 0) {
    return { ok: false, commandType, reason: 'demolition would not change any structures' };
  }
  if (!Number.isSafeInteger(removedBookValue) || removedBookValue < 0) {
    return { ok: false, commandType, reason: 'removed book value must be a safe integer' };
  }

  const writeOff = toMoney(removedBookValue);
  return {
    ok: true,
    commandType,
    description: 'Demolish structures',
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: changed.map(({ x, y }) => ({ x, y })),
    mutations: changed,
    itemPlacements: [],
    itemRemovalIds: [],
    writeOff,
    removedItemCount: 0,
    entries: [
      { accountId: ACCOUNT_IDS.premises, amount: toMoney(0 - toMoney(removedBookValue)) },
      { accountId: ACCOUNT_IDS.writeOffs, amount: writeOff },
    ],
  };
}

function planItemPlace(world: World, branch: Branch, command: ItemPlaceCommand): CommandPlan {
  const commandType = command.type;
  if (!ITEM_TYPES.has(command.itemType) || !FACINGS.has(command.facing)) {
    return { ok: false, commandType, reason: 'unknown item type or facing' };
  }
  if (!isNonNegativeSafeInteger(command.x) || !isNonNegativeSafeInteger(command.y)) {
    return { ok: false, commandType, reason: 'item position must be a non-negative integer tile' };
  }
  if (!isInBounds(branch.grid, command.x, command.y)) {
    return { ok: false, commandType, reason: 'item position is out of bounds' };
  }

  const footprint = itemTiles({
    type: command.itemType,
    x: command.x,
    y: command.y,
    facing: command.facing,
  });
  for (const position of footprint) {
    if (!isInBounds(branch.grid, position.x, position.y)) {
      return { ok: false, commandType, reason: `${command.itemType} does not fit on the plot` };
    }
    const tile = branch.grid.tiles[tileIndex(branch.grid, position.x, position.y)];
    if (tile?.floor !== 'indoor' || tile.structure !== 'none') {
      return { ok: false, commandType, reason: 'items can only be placed on open indoor floor' };
    }
    if (!tile.foundation) {
      return {
        ok: false,
        commandType,
        reason: 'items can only be placed inside a building foundation',
      };
    }
    if (itemAt(branch, position.x, position.y) !== undefined) {
      return { ok: false, commandType, reason: 'tile already holds an item' };
    }
    if (
      [
        { x: position.x, y: position.y - 1 },
        { x: position.x + 1, y: position.y },
        { x: position.x, y: position.y + 1 },
        { x: position.x - 1, y: position.y },
      ].some((neighbour) => isDoorLike(structureAt(branch, neighbour.x, neighbour.y)))
    ) {
      return { ok: false, commandType, reason: 'items cannot be placed next to a door' };
    }
  }

  const costValue = ITEM_COSTS[command.itemType];
  const cash = getBranchCashBalance(world, branch);
  if (costValue > cash) {
    return {
      ok: false,
      commandType,
      reason: `insufficient cash: cost is ${formatMoney(toMoney(costValue))} but only ${formatMoney(toMoney(cash))} is available`,
    };
  }

  const cost = toMoney(costValue);
  const item: Item = {
    id: `item-${world.nextItemNumber}`,
    type: command.itemType,
    x: command.x,
    y: command.y,
    facing: command.facing,
    bookValue: cost,
  };

  return {
    ok: true,
    commandType,
    description: `Place ${command.itemType}`,
    cost,
    refund: toMoney(0),
    affectedTiles: footprint,
    mutations: [],
    itemPlacements: [item],
    itemRemovalIds: [],
    entries: [...paymentEntries(world, branch, ACCOUNT_IDS.equipment, cost)],
  };
}

function planAssetSell(world: World, branch: Branch, command: AssetSellCommand): CommandPlan {
  const commandType = command.type;
  if (!isNonNegativeSafeInteger(command.x) || !isNonNegativeSafeInteger(command.y)) {
    return { ok: false, commandType, reason: 'sale position must be a non-negative integer tile' };
  }
  if (!isInBounds(branch.grid, command.x, command.y)) {
    return { ok: false, commandType, reason: 'sale position is out of bounds' };
  }

  const item = itemAt(branch, command.x, command.y);
  if (item !== undefined) {
    const refund = toMoney(Math.floor(item.bookValue / 2));
    const writeOff = toMoney(item.bookValue - refund);
    return {
      ok: true,
      commandType,
      description: `Sell ${item.type}`,
      cost: toMoney(0),
      refund,
      affectedTiles: itemTiles(item),
      mutations: [],
      itemPlacements: [],
      itemRemovalIds: [item.id],
      writeOff,
      removedItemCount: 1,
      entries: [
        { accountId: ACCOUNT_IDS.reserves, amount: refund },
        { accountId: ACCOUNT_IDS.equipment, amount: toMoney(0 - item.bookValue) },
        { accountId: ACCOUNT_IDS.writeOffs, amount: writeOff },
      ],
    };
  }

  const tile = branch.grid.tiles[tileIndex(branch.grid, command.x, command.y)];
  if (tile === undefined) {
    return { ok: false, commandType, reason: 'sale position is out of bounds' };
  }

  if (tile.structure !== 'none') {
    const sellsDoorPremium = tile.structure === 'door' || tile.structure === 'vault-door';
    const removedValue = sellsDoorPremium
      ? tile.structure === 'door'
        ? DOOR_COST_PREMIUM_PENCE
        : VAULT_DOOR_COST_PREMIUM_PENCE
      : WALL_COST_PENCE;
    const label =
      tile.structure === 'door' ? 'door' : tile.structure === 'vault-door' ? 'vault door' : 'wall';
    const refund = toMoney(Math.floor(removedValue / 2));
    const writeOff = toMoney(removedValue - refund);
    return {
      ok: true,
      commandType,
      description: `Sell ${label}`,
      cost: toMoney(0),
      refund,
      affectedTiles: [{ x: command.x, y: command.y }],
      mutations: [
        {
          x: command.x,
          y: command.y,
          floor: tile.floor,
          foundation: tile.foundation,
          structure: sellsDoorPremium ? 'wall' : 'none',
          bookValue: toMoney(tile.bookValue - removedValue),
          zone: tile.zone,
        },
      ],
      itemPlacements: [],
      itemRemovalIds: [],
      writeOff,
      removedItemCount: 0,
      entries: [
        { accountId: ACCOUNT_IDS.reserves, amount: refund },
        { accountId: ACCOUNT_IDS.premises, amount: toMoney(0 - removedValue) },
        { accountId: ACCOUNT_IDS.writeOffs, amount: writeOff },
      ],
    };
  }

  if (tile.floor === 'indoor' || tile.foundation) {
    return { ok: false, commandType, reason: 'floor and foundation cannot be sold' };
  }
  return { ok: false, commandType, reason: 'tile has nothing sellable' };
}

function tileZoneMutation(
  branch: Branch,
  position: TilePosition,
  zone: RoomType | null,
): TileMutation | null {
  const tile = branch.grid.tiles[tileIndex(branch.grid, position.x, position.y)];
  if (tile === undefined || tile.zone === zone) {
    return null;
  }
  return {
    x: position.x,
    y: position.y,
    floor: tile.floor,
    foundation: tile.foundation,
    structure: tile.structure,
    bookValue: tile.bookValue,
    zone,
  };
}

function freeRoomPlan(
  commandType: string,
  description: string,
  mutations: TileMutation[],
): CommandPlan {
  return {
    ok: true,
    commandType,
    description,
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: mutations.map(({ x, y }) => ({ x, y })),
    mutations,
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
  };
}

function planRoomAssign(world: World, branch: Branch, command: RoomAssignCommand): CommandPlan {
  const commandType = command.type;
  if (!ROOM_TYPES.has(command.roomType)) {
    return { ok: false, commandType, reason: 'unknown room type' };
  }
  if (!isNonNegativeSafeInteger(command.x) || !isNonNegativeSafeInteger(command.y)) {
    return { ok: false, commandType, reason: 'room position must be a non-negative integer tile' };
  }
  if (!isInBounds(branch.grid, command.x, command.y)) {
    return { ok: false, commandType, reason: 'room position is out of bounds' };
  }

  const area = getEnclosedAreas(branch).find((candidate) =>
    candidate.tiles.some((position) => position.x === command.x && position.y === command.y),
  );
  if (area === undefined) {
    return { ok: false, commandType, reason: 'tile is not inside an enclosed area' };
  }

  const mutations = area.tiles
    .map((position) => tileZoneMutation(branch, position, command.roomType))
    .filter((mutation): mutation is TileMutation => mutation !== null);
  return freeRoomPlan(commandType, `Assign ${command.roomType}`, mutations);
}

function planRoomClear(world: World, branch: Branch, command: RoomClearCommand): CommandPlan {
  const commandType = command.type;
  if (!isNonNegativeSafeInteger(command.x) || !isNonNegativeSafeInteger(command.y)) {
    return { ok: false, commandType, reason: 'room position must be a non-negative integer tile' };
  }
  if (!isInBounds(branch.grid, command.x, command.y)) {
    return { ok: false, commandType, reason: 'room position is out of bounds' };
  }

  const start = branch.grid.tiles[tileIndex(branch.grid, command.x, command.y)];
  const roomType = start?.zone;
  if (roomType === null || roomType === undefined) {
    return { ok: false, commandType, reason: 'tile is not assigned to a room' };
  }

  const tiles: TilePosition[] = [];
  const visited = new Set<string>([`${command.x},${command.y}`]);
  const queue = [{ x: command.x, y: command.y }];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const position = queue[cursor];
    if (position === undefined) {
      continue;
    }
    tiles.push(position);
    for (const neighbour of [
      { x: position.x, y: position.y - 1 },
      { x: position.x + 1, y: position.y },
      { x: position.x, y: position.y + 1 },
      { x: position.x - 1, y: position.y },
    ]) {
      if (!isInBounds(branch.grid, neighbour.x, neighbour.y)) {
        continue;
      }
      const neighbourKey = `${neighbour.x},${neighbour.y}`;
      if (
        !visited.has(neighbourKey) &&
        branch.grid.tiles[tileIndex(branch.grid, neighbour.x, neighbour.y)]?.zone === roomType
      ) {
        visited.add(neighbourKey);
        queue.push(neighbour);
      }
    }
  }

  const mutations = tiles
    .map((position) => tileZoneMutation(branch, position, null))
    .filter((mutation): mutation is TileMutation => mutation !== null);
  return freeRoomPlan(commandType, 'Clear room', mutations);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function malformed(commandType: string): CommandPlan {
  return { ok: false, commandType, reason: `malformed command: ${commandType}` };
}

function hasRectangleShape(command: Record<string, unknown>): boolean {
  return 'x' in command && 'y' in command && 'width' in command && 'height' in command;
}

function hasPositionShape(value: unknown): boolean {
  return isRecord(value) && 'x' in value && 'y' in value;
}

function freeBankingPlan(
  commandType: string,
  extra: {
    savingsRateBps?: number;
    savingsAccountLimit?: number | null;
    serviceId?: ServiceId;
    serviceEnabled?: boolean;
    currentAccountFeePence?: Money;
    loanRatesBps?: LoanRatesBps;
    loanBandCapsPence?: Record<LoanRisk, Money>;
    loanStrictness?: 'strict' | 'normal' | 'loose';
    loanMinimumReservePence?: Money;
    reservesBorrowPence?: Money;
    reservesRepayPence?: Money;
  },
): CommandPlan {
  return {
    ok: true,
    commandType,
    description: commandType,
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    ...extra,
  };
}

function planCounterSetCashBand(branch: Branch, command: CounterSetCashBandCommand): CommandPlan {
  const commandType = command.type;
  if (
    !Number.isSafeInteger(command.capacityPence) ||
    command.capacityPence < MIN_COUNTER_CASH_CAPACITY_PENCE ||
    command.capacityPence > MAX_COUNTER_CASH_CAPACITY_PENCE ||
    command.capacityPence % COUNTER_CASH_CAPACITY_STEP_PENCE !== 0
  ) {
    return {
      ok: false,
      commandType,
      reason: `counter cash capacity must be a multiple of ${COUNTER_CASH_CAPACITY_STEP_PENCE} pence between ${MIN_COUNTER_CASH_CAPACITY_PENCE} and ${MAX_COUNTER_CASH_CAPACITY_PENCE}`,
    };
  }
  if (
    !Number.isSafeInteger(command.floatPence) ||
    command.floatPence < 0 ||
    command.floatPence % COUNTER_CASH_FLOAT_STEP_PENCE !== 0
  ) {
    return {
      ok: false,
      commandType,
      reason: `counter cash float must be a non-negative multiple of ${COUNTER_CASH_FLOAT_STEP_PENCE} pence`,
    };
  }
  if (command.floatPence >= command.capacityPence) {
    return {
      ok: false,
      commandType,
      reason: 'counter cash float must be below capacity — the band must have positive width',
    };
  }
  if (typeof command.counterId !== 'string') {
    return { ok: false, commandType, reason: 'counterId must be a string' };
  }
  const counter = branch.items.find(
    (item) => item.id === command.counterId && item.type === 'teller-counter',
  );
  if (counter === undefined) {
    return { ok: false, commandType, reason: 'no teller counter with that id in this branch' };
  }
  return {
    ok: true,
    commandType,
    description: commandType,
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    counterCashBand: {
      counterId: command.counterId,
      capacityPence: command.capacityPence,
      floatPence: command.floatPence,
    },
  };
}

function planReservesBorrow(world: World, command: ReservesBorrowCommand): CommandPlan {
  const reason = emergencyBorrowRejection(world, command.amountPence);
  if (reason !== null) return { ok: false, commandType: command.type, reason };
  return freeBankingPlan(command.type, { reservesBorrowPence: toMoney(command.amountPence) });
}

function planReservesRepay(world: World, command: ReservesRepayCommand): CommandPlan {
  const reason = emergencyRepayRejection(world, command.amountPence);
  if (reason !== null) return { ok: false, commandType: command.type, reason };
  return freeBankingPlan(command.type, { reservesRepayPence: toMoney(command.amountPence) });
}

function planSavingsSetRate(command: SavingsSetRateCommand): CommandPlan {
  if (
    !Number.isSafeInteger(command.rateBps) ||
    command.rateBps < 0 ||
    command.rateBps > MAX_SAVINGS_RATE_BPS ||
    command.rateBps % SAVINGS_RATE_STEP_BPS !== 0
  ) {
    return {
      ok: false,
      commandType: command.type,
      reason: `savings rate must be a multiple of ${SAVINGS_RATE_STEP_BPS} basis points between 0 and ${MAX_SAVINGS_RATE_BPS}`,
    };
  }
  return freeBankingPlan(command.type, { savingsRateBps: command.rateBps });
}

function planServiceSet(command: ServiceSetCommand): CommandPlan {
  if (
    command.service !== 'savings' &&
    command.service !== 'current' &&
    command.service !== 'personal-loans'
  ) {
    return {
      ok: false,
      commandType: command.type,
      reason: 'service must be savings, current or personal-loans',
    };
  }
  if (typeof command.enabled !== 'boolean') {
    return { ok: false, commandType: command.type, reason: 'enabled must be a boolean' };
  }
  return freeBankingPlan(command.type, {
    serviceId: command.service,
    serviceEnabled: command.enabled,
  });
}

function planCurrentSetFee(command: CurrentSetFeeCommand): CommandPlan {
  if (
    !Number.isSafeInteger(command.feePence) ||
    command.feePence < 0 ||
    command.feePence > MAX_CURRENT_ACCOUNT_FEE_PENCE ||
    command.feePence % CURRENT_ACCOUNT_FEE_STEP_PENCE !== 0
  ) {
    return {
      ok: false,
      commandType: command.type,
      reason: `current account fee must be a multiple of ${CURRENT_ACCOUNT_FEE_STEP_PENCE} pence between 0 and ${MAX_CURRENT_ACCOUNT_FEE_PENCE}`,
    };
  }
  return freeBankingPlan(command.type, { currentAccountFeePence: toMoney(command.feePence) });
}

function validLoanRateBps(rateBps: number): boolean {
  return (
    Number.isSafeInteger(rateBps) &&
    rateBps >= MIN_LOAN_RATE_BPS &&
    rateBps <= MAX_LOAN_RATE_BPS &&
    rateBps % LOAN_RATE_STEP_BPS === 0
  );
}

function loanRateValidationReason(): string {
  return `loan rate must be a multiple of ${LOAN_RATE_STEP_BPS} basis points between ${MIN_LOAN_RATE_BPS} and ${MAX_LOAN_RATE_BPS}`;
}

function planLoansSetRate(command: LoansSetRateCommand): CommandPlan {
  if (!validLoanRateBps(command.rateBps)) {
    return {
      ok: false,
      commandType: command.type,
      reason: loanRateValidationReason(),
    };
  }
  return freeBankingPlan(command.type, {
    loanRatesBps: { low: command.rateBps, medium: command.rateBps, high: command.rateBps },
  });
}

function planLoansSetBandRate(world: World, command: LoansSetBandRateCommand): CommandPlan {
  if (command.band !== 'low' && command.band !== 'medium' && command.band !== 'high') {
    return {
      ok: false,
      commandType: command.type,
      reason: 'loan rate band must be low, medium or high',
    };
  }
  if (!validLoanRateBps(command.rateBps)) {
    return {
      ok: false,
      commandType: command.type,
      reason: loanRateValidationReason(),
    };
  }
  const next: LoanRatesBps = { ...world.loanRatesBps, [command.band]: command.rateBps };
  if (!(next.low <= next.medium && next.medium <= next.high)) {
    return {
      ok: false,
      commandType: command.type,
      reason: `loan rates must stay ordered low <= medium <= high; ${command.band} at ${command.rateBps}bps would give low ${next.low}bps, medium ${next.medium}bps, high ${next.high}bps`,
    };
  }
  return freeBankingPlan(command.type, { loanRatesBps: next });
}

function planLoansSetBandCap(world: World, command: LoansSetBandCapCommand): CommandPlan {
  if (command.band !== 'low' && command.band !== 'medium' && command.band !== 'high') {
    return {
      ok: false,
      commandType: command.type,
      reason: 'loan cap band must be low, medium or high',
    };
  }
  if (!Number.isSafeInteger(command.capPence) || Object.is(command.capPence, -0)) {
    return {
      ok: false,
      commandType: command.type,
      reason: 'loan band cap must be an integer number of pence',
    };
  }
  if (command.capPence % LOAN_AMOUNT_STEP_PENCE !== 0) {
    return {
      ok: false,
      commandType: command.type,
      reason: 'loan band cap must be a multiple of £100',
    };
  }
  if (command.capPence < LOAN_MIN_AMOUNT_PENCE || command.capPence > LOAN_MAX_AMOUNT_PENCE) {
    return {
      ok: false,
      commandType: command.type,
      reason: `loan band cap must be between ${formatMoney(toMoney(LOAN_MIN_AMOUNT_PENCE))} and ${formatMoney(toMoney(LOAN_MAX_AMOUNT_PENCE))}`,
    };
  }
  return freeBankingPlan(command.type, {
    loanBandCapsPence: { ...world.loanBandCapsPence, [command.band]: toMoney(command.capPence) },
  });
}

function planLoansSetStrictness(command: LoansSetStrictnessCommand): CommandPlan {
  if (
    command.strictness !== 'strict' &&
    command.strictness !== 'normal' &&
    command.strictness !== 'loose'
  ) {
    return {
      ok: false,
      commandType: command.type,
      reason: 'loan strictness must be strict, normal or loose',
    };
  }
  return freeBankingPlan(command.type, { loanStrictness: command.strictness });
}

function planLoansSetMinimumReserve(command: LoansSetMinimumReserveCommand): CommandPlan {
  if (
    !Number.isSafeInteger(command.amount) ||
    command.amount < 0 ||
    Object.is(command.amount, -0) ||
    command.amount % 100 !== 0
  ) {
    return {
      ok: false,
      commandType: command.type,
      reason: 'minimum reserve must be a non-negative integer number of whole pounds',
    };
  }
  return freeBankingPlan(command.type, { loanMinimumReservePence: toMoney(command.amount) });
}

function planSavingsSetAccountLimit(command: SavingsSetAccountLimitCommand): CommandPlan {
  if (
    command.limit !== null &&
    (!Number.isSafeInteger(command.limit) || command.limit < 0 || Object.is(command.limit, -0))
  ) {
    return {
      ok: false,
      commandType: command.type,
      reason: 'savings account limit must be null or a non-negative integer',
    };
  }
  return freeBankingPlan(command.type, { savingsAccountLimit: command.limit });
}

function planCashOrder(world: World, branch: Branch, command: CashOrderCommand): CommandPlan {
  const reason = cashOrderRejection(world, command.amount);
  if (reason !== null) {
    return {
      ok: false,
      commandType: command.type,
      reason,
    };
  }
  return {
    ok: true,
    commandType: command.type,
    description: 'Order cash',
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    cashOrderPence: toMoney(command.amount),
  };
}

function planCashRushOrder(
  world: World,
  branch: Branch,
  command: CashRushOrderCommand,
): CommandPlan {
  const reason = cashRushOrderRejection(world, branch, command.amountPence);
  if (reason !== null) {
    return {
      ok: false,
      commandType: command.type,
      reason,
    };
  }
  return {
    ok: true,
    commandType: command.type,
    description: 'Rush cash delivery',
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    rushOrderPence: toMoney(command.amountPence),
  };
}

function planCashCollect(world: World, branch: Branch, command: CashCollectCommand): CommandPlan {
  const reason = cashCollectionRejection(world, branch, command.amount);
  if (reason !== null) {
    return {
      ok: false,
      commandType: command.type,
      reason,
    };
  }
  return {
    ok: true,
    commandType: command.type,
    description: 'Collect cash',
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    cashCollectionPence: toMoney(command.amount),
  };
}

function planCashSetNoticeThreshold(
  world: World,
  branch: Branch,
  command: CashSetNoticeThresholdCommand,
): CommandPlan {
  const commandType = command.type;
  void world;
  void branch;
  if (typeof command.enabled !== 'boolean') {
    return { ok: false, commandType, reason: 'notice threshold enabled must be true or false' };
  }
  if (!Number.isSafeInteger(command.thresholdPence) || command.thresholdPence < 0) {
    return {
      ok: false,
      commandType,
      reason: 'notice threshold must be a non-negative integer number of pence',
    };
  }
  if (command.thresholdPence % 50_000 !== 0) {
    return { ok: false, commandType, reason: 'notice threshold must be a multiple of £500' };
  }
  if (command.thresholdPence < 200_000) {
    return { ok: false, commandType, reason: 'notice threshold must be at least £2,000' };
  }
  if (command.thresholdPence > 100_000_000) {
    return { ok: false, commandType, reason: 'notice threshold must be at most £1,000,000' };
  }
  return {
    ok: true,
    commandType,
    description: commandType,
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    // As with the band: any typed threshold is manual until handed back.
    noticeThreshold: {
      enabled: command.enabled,
      auto: false,
      thresholdPence: toMoney(command.thresholdPence),
    },
  };
}

function planCashSetDailyLimit(world: World, command: CashSetDailyLimitCommand): CommandPlan {
  const commandType = command.type;
  if (typeof command.enabled !== 'boolean') {
    return { ok: false, commandType, reason: 'daily limit enabled must be true or false' };
  }
  if (!Number.isSafeInteger(command.limitPence) || command.limitPence < 0) {
    return {
      ok: false,
      commandType,
      reason: 'daily limit must be a non-negative integer number of pence',
    };
  }
  if (command.limitPence % 10_000 !== 0) {
    return { ok: false, commandType, reason: 'daily limit must be a multiple of £100' };
  }
  if (command.limitPence < 10_000) {
    return { ok: false, commandType, reason: 'daily limit must be at least £100' };
  }
  if (command.limitPence > 1_000_000) {
    return { ok: false, commandType, reason: 'daily limit must be at most £10,000' };
  }
  return {
    ok: true,
    commandType,
    description: commandType,
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    dailyCashLimit: {
      enabled: command.enabled,
      limitPence: toMoney(command.limitPence),
    },
    // Turning the limit ON from off is the public announcement that costs
    // trust; changing the amount while it is already on, and turning it off,
    // cost nothing.
    dailyLimitTrustCostApplied: command.enabled && !world.dailyCashLimit.enabled,
  };
}

function planCashSetPolicy(
  world: World,
  branch: Branch,
  command: CashSetPolicyCommand,
): CommandPlan {
  const commandType = command.type;
  if (typeof command.enabled !== 'boolean') {
    return {
      ok: false,
      commandType,
      reason: 'cash policy enabled must be true or false',
    };
  }
  if (!isMoneyValue(command.minVaultPence) || command.minVaultPence < 0) {
    return {
      ok: false,
      commandType,
      reason: 'cash policy minimum must be a non-negative integer number of pence',
    };
  }
  if (!isMoneyValue(command.maxVaultPence) || command.maxVaultPence < 0) {
    return {
      ok: false,
      commandType,
      reason: 'cash policy maximum must be a non-negative integer number of pence',
    };
  }
  if (command.minVaultPence > command.maxVaultPence) {
    return {
      ok: false,
      commandType,
      reason: `cash policy minimum ${formatMoney(toMoney(command.minVaultPence))} is above the maximum ${formatMoney(toMoney(command.maxVaultPence))}`,
    };
  }
  // Capacity is only a constraint while the rule is on: a bank that shrank its
  // vault after setting a band must still be able to switch the rule off.
  if (command.enabled) {
    const capacity = getBranchVaultCashCapacity(branch);
    if (command.maxVaultPence > capacity) {
      const safes = capacity / VAULT_CAPACITY_PER_SAFE_PENCE;
      return {
        ok: false,
        commandType,
        reason: `cash policy maximum ${formatMoney(toMoney(command.maxVaultPence))} exceeds vault capacity ${formatMoney(capacity)} (${safes} safe(s) at ${formatMoney(toMoney(VAULT_CAPACITY_PER_SAFE_PENCE))} each)`,
      };
    }
  }
  return {
    ok: true,
    commandType,
    description: commandType,
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    // Any typed band is a manual band: the auto flag clears here and stays
    // clear until the player hands the rule back with cash.use-auto.
    cashPolicy: {
      enabled: command.enabled,
      auto: false,
      minVaultPence: toMoney(command.minVaultPence),
      maxVaultPence: toMoney(command.maxVaultPence),
    },
  };
}

/** Hand one cash setting back to auto. The recompute is immediate rather
 * than waiting for the weekly check: the band reads the branch's busy-day
 * withdrawals through the shared formula (skipped only while the vault has
 * no capacity, exactly as the weekly check skips it), the threshold reads
 * the 90th-percentile balance. Both switch their setting on - auto is a
 * starting state the player can return to, never a lock. */
function planCashUseAuto(world: World, branch: Branch, command: CashUseAutoCommand): CommandPlan {
  const commandType = command.type;
  if (command.setting !== 'cash-policy' && command.setting !== 'notice-threshold') {
    return {
      ok: false,
      commandType,
      reason: 'use-auto setting must be cash-policy or notice-threshold',
    };
  }
  if (command.setting === 'cash-policy') {
    const recomputed = getBranchVaultCashCapacity(branch) > 0;
    const band = recomputed
      ? autoCashBandPence(branch)
      : {
          minVaultPence: branch.cashPolicy.minVaultPence,
          maxVaultPence: branch.cashPolicy.maxVaultPence,
        };
    return {
      ok: true,
      commandType,
      description: commandType,
      cost: toMoney(0),
      refund: toMoney(0),
      affectedTiles: [],
      mutations: [],
      itemPlacements: [],
      itemRemovalIds: [],
      entries: [],
      cashPolicy: {
        enabled: true,
        auto: true,
        minVaultPence: band.minVaultPence,
        maxVaultPence: band.maxVaultPence,
      },
    };
  }
  return {
    ok: true,
    commandType,
    description: commandType,
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    noticeThreshold: {
      enabled: true,
      auto: true,
      thresholdPence: suggestedNoticeThresholdPence(world),
    },
  };
}

function planBranchOpen(world: World, branch: Branch, command: BranchOpenCommand): CommandPlan {
  if (branch.opened) {
    return { ok: false, commandType: command.type, reason: 'branch is already open' };
  }
  const checklist = getBranchOpeningChecklist(world, branch);
  if (!checklist.complete) {
    return {
      ok: false,
      commandType: command.type,
      reason: `branch is not ready to open; missing: ${checklist.missing.join('; ')}`,
    };
  }
  return {
    ok: true,
    commandType: command.type,
    description: 'Open branch',
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    branchOpen: true,
  };
}

function freeStaffPlan(
  commandType: string,
  extra: { staffHire?: boolean; staffPassCandidateId?: string; staffFireId?: string },
): CommandPlan {
  return {
    ok: true,
    commandType,
    description: commandType,
    cost: toMoney(0),
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    itemPlacements: [],
    itemRemovalIds: [],
    entries: [],
    ...extra,
  };
}
function planStaffHire(world: World, command: StaffHireCommand): CommandPlan {
  if (command.role !== 'teller' && command.role !== 'loan-officer')
    return { ok: false, commandType: command.type, reason: 'unknown staff role' };
  if (command.candidateId !== undefined) {
    if (typeof command.candidateId !== 'string' || command.candidateId.length === 0) {
      return {
        ok: false,
        commandType: command.type,
        reason: 'candidate id must be a non-empty string',
      };
    }
    if (command.profile !== undefined) {
      return {
        ok: false,
        commandType: command.type,
        reason: 'candidate id cannot be combined with an explicit profile',
      };
    }
    const reference = findStaffCandidate(world.staffPool, command.candidateId);
    if (reference === undefined) {
      return { ok: false, commandType: command.type, reason: 'unknown staff candidate' };
    }
    if (candidateExpired(reference.candidate, worldTimeAtTick(world.tick).day)) {
      return { ok: false, commandType: command.type, reason: 'staff candidate has expired' };
    }
    if (reference.role !== command.role) {
      return {
        ok: false,
        commandType: command.type,
        reason: 'staff candidate is for another role',
      };
    }
  } else if (command.profile !== undefined) {
    // DEV/HARNESS SEAM: pace, stress and statistics scripts depend on direct
    // role-only/profile hires. The player-facing HUD only uses candidateId.
    const valid = validateStaffProfile(command.role, command.profile);
    if (!valid.ok) return { ok: false, commandType: command.type, reason: valid.reason };
  }
  return freeStaffPlan(command.type, { staffHire: true });
}

function planStaffPass(world: World, command: StaffPassCommand): CommandPlan {
  if (typeof command.candidateId !== 'string' || command.candidateId.length === 0) {
    return {
      ok: false,
      commandType: command.type,
      reason: 'candidate id must be a non-empty string',
    };
  }
  const reference = findStaffCandidate(world.staffPool, command.candidateId);
  if (reference === undefined) {
    return { ok: false, commandType: command.type, reason: 'unknown staff candidate' };
  }
  if (candidateExpired(reference.candidate, worldTimeAtTick(world.tick).day)) {
    return { ok: false, commandType: command.type, reason: 'staff candidate has expired' };
  }
  return freeStaffPlan(command.type, { staffPassCandidateId: command.candidateId });
}
function planStaffFire(branch: Branch, command: StaffFireCommand): CommandPlan {
  if (typeof command.staffId !== 'string' || command.staffId.length === 0)
    return { ok: false, commandType: command.type, reason: 'staff id must be a non-empty string' };
  const staff = branch.staff.find((candidate) => candidate.id === command.staffId);
  if (staff === undefined)
    return { ok: false, commandType: command.type, reason: 'unknown staff member' };
  if (staff.fired)
    return { ok: false, commandType: command.type, reason: 'staff member already fired' };
  return freeStaffPlan(command.type, { staffFireId: command.staffId });
}

function planCommandUnchecked(world: World, command: unknown): CommandPlan {
  const commandType = commandTypeOf(command);
  if (!isRecord(command) || typeof command['type'] !== 'string') {
    return { ok: false, commandType, reason: `unknown command: ${commandType}` };
  }

  let branch: Branch | undefined;
  if (BRANCH_COMMAND_TYPES.has(command['type'])) {
    const resolved = resolveCommandBranch(world, command);
    if (!resolved.ok) return { ok: false, commandType, reason: resolved.reason };
    branch = resolved.branch;
  }

  switch (command['type']) {
    case 'debug.spend':
      if (!('amount' in command)) {
        return malformed(commandType);
      }
      return planDebugSpend(world, command as unknown as DebugSpendCommand);
    case 'debug.set-trust':
      if (!('trust' in command)) {
        return malformed(commandType);
      }
      return planDebugSetTrust(command as unknown as DebugSetTrustCommand);
    case 'build.foundation':
      if (!hasRectangleShape(command)) {
        return malformed(commandType);
      }
      {
        const planned = planFoundation(
          world,
          branch!,
          command as unknown as BuildFoundationCommand,
        );
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'build.floor':
      if (!hasRectangleShape(command)) {
        return malformed(commandType);
      }
      {
        const planned = planFloor(world, branch!, command as unknown as BuildFloorCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'build.wall':
      if (!hasPositionShape(command['from']) || !hasPositionShape(command['to'])) {
        return malformed(commandType);
      }
      {
        const planned = planWall(world, branch!, command as unknown as BuildWallCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'build.door':
      if (!('x' in command) || !('y' in command)) {
        return malformed(commandType);
      }
      {
        const planned = planDoorLike(world, branch!, command as unknown as BuildDoorCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'build.vault-door':
      if (!('x' in command) || !('y' in command)) {
        return malformed(commandType);
      }
      {
        const planned = planDoorLike(world, branch!, command as unknown as BuildVaultDoorCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'item.place':
      if (
        !('itemType' in command) ||
        !('x' in command) ||
        !('y' in command) ||
        !('facing' in command)
      ) {
        return malformed(commandType);
      }
      {
        const planned = planItemPlace(world, branch!, command as unknown as ItemPlaceCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'asset.sell':
      if (!('x' in command) || !('y' in command)) {
        return malformed(commandType);
      }
      {
        const planned = planAssetSell(world, branch!, command as unknown as AssetSellCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'room.assign':
      if (!('x' in command) || !('y' in command) || !('roomType' in command)) {
        return malformed(commandType);
      }
      {
        const planned = planRoomAssign(world, branch!, command as unknown as RoomAssignCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'room.clear':
      if (!('x' in command) || !('y' in command)) {
        return malformed(commandType);
      }
      {
        const planned = planRoomClear(world, branch!, command as unknown as RoomClearCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'build.demolish':
      if (!hasRectangleShape(command)) {
        return malformed(commandType);
      }
      {
        const planned = planDemolish(world, branch!, command as unknown as BuildDemolishCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'build.bulldoze':
      if (!hasRectangleShape(command)) {
        return malformed(commandType);
      }
      {
        const planned = planBulldoze(world, branch!, command as unknown as BuildBulldozeCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'cash.order':
      if (!('amount' in command)) return malformed(commandType);
      {
        const planned = planCashOrder(world, branch!, command as unknown as CashOrderCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'cash.rush-order':
      if (!('amountPence' in command)) return malformed(commandType);
      {
        const planned = planCashRushOrder(
          world,
          branch!,
          command as unknown as CashRushOrderCommand,
        );
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'cash.collect':
      if (!('amount' in command)) return malformed(commandType);
      {
        const planned = planCashCollect(world, branch!, command as unknown as CashCollectCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'cash.set-policy':
      if (!('enabled' in command) || !('minVaultPence' in command) || !('maxVaultPence' in command))
        return malformed(commandType);
      {
        const planned = planCashSetPolicy(
          world,
          branch!,
          command as unknown as CashSetPolicyCommand,
        );
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'cash.use-auto':
      if (!('setting' in command)) return malformed(commandType);
      {
        const planned = planCashUseAuto(world, branch!, command as unknown as CashUseAutoCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'cash.set-notice-threshold':
      if (!('enabled' in command) || !('thresholdPence' in command)) return malformed(commandType);
      {
        const planned = planCashSetNoticeThreshold(
          world,
          branch!,
          command as unknown as CashSetNoticeThresholdCommand,
        );
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'cash.set-daily-limit':
      if (!('enabled' in command) || !('limitPence' in command)) return malformed(commandType);
      return planCashSetDailyLimit(world, command as unknown as CashSetDailyLimitCommand);
    case 'branch.open': {
      const planned = planBranchOpen(world, branch!, command as unknown as BranchOpenCommand);
      return planned.ok ? { ...planned, branch: branch! } : planned;
    }
    case 'reserves.borrow':
      if (!('amountPence' in command)) return malformed(commandType);
      return planReservesBorrow(world, command as unknown as ReservesBorrowCommand);
    case 'reserves.repay':
      if (!('amountPence' in command)) return malformed(commandType);
      return planReservesRepay(world, command as unknown as ReservesRepayCommand);
    case 'savings.set-rate':
      if (!('rateBps' in command)) return malformed(commandType);
      return planSavingsSetRate(command as unknown as SavingsSetRateCommand);
    case 'service.set':
      if (!('service' in command) || !('enabled' in command)) return malformed(commandType);
      return planServiceSet(command as unknown as ServiceSetCommand);
    case 'current.set-fee':
      if (!('feePence' in command)) return malformed(commandType);
      return planCurrentSetFee(command as unknown as CurrentSetFeeCommand);
    case 'loans.set-rate':
      if (!('rateBps' in command)) return malformed(commandType);
      return planLoansSetRate(command as unknown as LoansSetRateCommand);
    case 'loans.set-band-rate':
      if (!('band' in command) || !('rateBps' in command)) return malformed(commandType);
      return planLoansSetBandRate(world, command as unknown as LoansSetBandRateCommand);
    case 'loans.set-band-cap':
      if (!('band' in command) || !('capPence' in command)) return malformed(commandType);
      return planLoansSetBandCap(world, command as unknown as LoansSetBandCapCommand);
    case 'loans.set-strictness':
      if (!('strictness' in command)) return malformed(commandType);
      return planLoansSetStrictness(command as unknown as LoansSetStrictnessCommand);
    case 'loans.set-minimum-reserve':
      if (!('amount' in command)) return malformed(commandType);
      return planLoansSetMinimumReserve(command as unknown as LoansSetMinimumReserveCommand);
    case 'savings.set-account-limit':
      if (!('limit' in command)) return malformed(commandType);
      return planSavingsSetAccountLimit(command as unknown as SavingsSetAccountLimitCommand);
    case 'staff.hire':
      if (!('role' in command)) return malformed(commandType);
      {
        const planned = planStaffHire(world, command as unknown as StaffHireCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'staff.pass':
      if (!('candidateId' in command)) return malformed(commandType);
      return planStaffPass(world, command as unknown as StaffPassCommand);
    case 'staff.fire':
      if (!('staffId' in command)) return malformed(commandType);
      {
        const planned = planStaffFire(branch!, command as unknown as StaffFireCommand);
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    case 'counter.set-cash-band':
      if (!('counterId' in command) || !('capacityPence' in command) || !('floatPence' in command))
        return malformed(commandType);
      {
        const planned = planCounterSetCashBand(
          branch!,
          command as unknown as CounterSetCashBandCommand,
        );
        return planned.ok ? { ...planned, branch: branch! } : planned;
      }
    default:
      return { ok: false, commandType, reason: `unknown command: ${commandType}` };
  }
}

export function planCommand(world: World, command: unknown): CommandPlan {
  const plan = planCommandUnchecked(world, command);
  if (!plan.ok) return plan;
  const branch = plan.branch;
  if (branch === undefined) return plan;
  const occupied = new Set([
    ...branch.staff
      .filter((staff) => staff.x >= 0 && staff.y >= 0)
      .map((staff) => `${staff.x},${staff.y}`),
    ...branch.customers
      .filter((customer) => customer.x >= 0 && customer.y >= 0)
      .map((customer) => `${customer.x},${customer.y}`),
  ]);
  if (
    plan.mutations.some(
      (mutation) => mutation.structure !== 'none' && occupied.has(`${mutation.x},${mutation.y}`),
    ) ||
    plan.itemPlacements.some((item) => occupied.has(`${item.x},${item.y}`))
  ) {
    return { ok: false, commandType: plan.commandType, reason: 'someone is standing there' };
  }
  return plan;
}

export function quoteCommand(world: World, command: unknown): CommandQuote {
  const plan = planCommand(world, command);
  if (!plan.ok) {
    return { ok: false, reason: plan.reason };
  }

  return {
    ok: true,
    cost: plan.cost,
    refund: plan.refund,
    writeOff: plan.writeOff ?? toMoney(0),
    removedItemCount: plan.removedItemCount ?? 0,
    affectedTiles: plan.affectedTiles.map((position) => ({ ...position })),
  };
}

export function applyCommand(world: World, command: unknown): SimEvent[] {
  if (world.regulator.state === 'closed' || world.insolvency.state === 'administration') {
    const commandType =
      typeof command === 'object' && command !== null && 'type' in command
        ? String(command.type)
        : 'unknown';
    const reason =
      world.regulator.state === 'closed'
        ? 'The regulator has closed this bank.'
        : 'This bank is in administration.';
    return [rejection(world, commandType, reason)];
  }
  const plan = planCommand(world, command);
  if (!plan.ok) {
    return [rejection(world, plan.commandType, plan.reason)];
  }

  if (plan.staffHire === true) {
    const hireCommand = command as StaffHireCommand;
    const branch = plan.branch!;
    let candidateIdentity: { name: string; look: number; dailyWagePence: Money } | undefined;
    let profile = hireCommand.profile;
    if (hireCommand.candidateId !== undefined) {
      const reference = findStaffCandidate(world.staffPool, hireCommand.candidateId);
      if (reference === undefined) {
        return [rejection(world, plan.commandType, 'unknown staff candidate')];
      }
      const candidate = vacateStaffCandidate(
        world,
        reference,
        'hire',
        worldTimeAtTick(world.tick).day,
      );
      candidateIdentity = {
        name: candidate.name,
        look: candidate.look,
        dailyWagePence: candidate.dailyWagePence,
      };
      profile = { rarity: candidate.rarity, ratings: candidate.ratings };
    }
    const staff = createStaffMember(world, branch, hireCommand.role, profile, candidateIdentity);
    branch.staff.push(staff);
    world.nextStaffNumber += 1;
    const events = payHiredStaffIfNeeded(world, branch, staff);
    enforceVaultCapacity(world);
    events.push({ type: 'command.accepted', tick: world.tick, commandType: plan.commandType });
    return events;
  }
  if (plan.staffPassCandidateId !== undefined) {
    const reference = findStaffCandidate(world.staffPool, plan.staffPassCandidateId);
    if (reference === undefined) {
      return [rejection(world, plan.commandType, 'unknown staff candidate')];
    }
    const candidate = vacateStaffCandidate(
      world,
      reference,
      'pass',
      worldTimeAtTick(world.tick).day,
    );
    return [
      {
        type: 'staff.candidate-passed',
        tick: world.tick,
        candidateId: candidate.id,
        name: candidate.name,
        role: reference.role,
      },
      { type: 'command.accepted', tick: world.tick, commandType: plan.commandType },
    ];
  }
  if (plan.staffFireId !== undefined) {
    const staffBranch = plan.branch!;
    const staff = staffBranch.staff.find((candidate) => candidate.id === plan.staffFireId);
    if (staff !== undefined) {
      if (staff.x < 0)
        staffBranch.staff = staffBranch.staff.filter((candidate) => candidate.id !== staff.id);
      else {
        staff.fired = true;
        staff.counterId = null;
        staff.status = 'leaving';
        staff.leavingSinceTick = world.tick;
      }
      reconcileCustomersAfterLayoutChange(world, staffBranch);
    }
    enforceVaultCapacity(world);
    return [{ type: 'command.accepted', tick: world.tick, commandType: plan.commandType }];
  }
  if (plan.branchOpen === true) {
    plan.branch!.opened = true;
    return [{ type: 'command.accepted', tick: world.tick, commandType: plan.commandType }];
  }
  if (plan.rushOrderPence !== undefined && plan.branch !== undefined) {
    const amount = plan.rushOrderPence;
    const branch = plan.branch;
    const transitId = rushTransitAccountId(branch);
    ensureAssetAccount(world, transitId);
    // The principal leaves reserves the moment the order is placed and rides
    // the rush-transit account until arrival; the fee is charged up front
    // alongside it, buying the same-day service whether or not the vault can
    // hold everything when the truck arrives.
    postTransaction(world.ledger, world.tick, 'Rush cash delivery ordered', [
      { accountId: transitId, amount },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - amount) },
    ]);
    postTransaction(
      world.ledger,
      world.tick,
      'Rush delivery fee',
      paymentEntries(world, branch, ACCOUNT_IDS.transitFees, RUSH_DELIVERY_FEE_PENCE),
    );
    const arrivesAtTick = world.tick + RUSH_DELIVERY_MINUTES;
    branch.rushDelivery = { amountPence: amount, arrivesAtTick };
    return [
      {
        type: 'cash.rush-ordered',
        tick: world.tick,
        branchId: branch.id,
        amountPence: amount,
        feePence: toMoney(RUSH_DELIVERY_FEE_PENCE),
        arrivesAtTick,
      },
      { type: 'command.accepted', tick: world.tick, commandType: plan.commandType },
    ];
  }
  if (plan.reservesBorrowPence !== undefined) {
    const amount = plan.reservesBorrowPence;
    const owedBefore = getEmergencyBorrowingOwed(world);
    postTransaction(world.ledger, world.tick, 'Central bank emergency borrowing draw', [
      { accountId: ACCOUNT_IDS.reserves, amount },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: toMoney(0 - amount) },
    ]);
    // Stigma attaches only to the draw that opens an episode - the move from
    // owing nothing to owing something. Later top-ups in the same episode are
    // already visible to the town, so they cost nothing further.
    noteEmergencyDraw(world, owedBefore);
    let trustCostApplied = 0;
    if (owedBefore === 0) {
      const cost = localEconomyEmergencyStigmaTrustCost(world.localEconomy.condition);
      trustCostApplied = Math.min(world.town.trust, cost);
      if (trustCostApplied > 0) {
        world.town.trust -= trustCostApplied;
      }
    }
    return [
      {
        type: 'reserves.borrowed',
        tick: world.tick,
        amountPence: amount,
        owedPence: getEmergencyBorrowingOwed(world),
        trustCostApplied,
      },
      { type: 'command.accepted', tick: world.tick, commandType: plan.commandType },
    ];
  }
  if (plan.reservesRepayPence !== undefined) {
    const amount = plan.reservesRepayPence;
    postTransaction(world.ledger, world.tick, 'Central bank emergency borrowing repayment', [
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - amount) },
    ]);
    const lenderEvents = noteEmergencyRepayment(world, amount);
    return [
      {
        type: 'reserves.repaid',
        tick: world.tick,
        amountPence: amount,
        owedPence: getEmergencyBorrowingOwed(world),
      },
      ...lenderEvents,
      { type: 'command.accepted', tick: world.tick, commandType: plan.commandType },
    ];
  }

  const result =
    plan.entries.length === 0
      ? null
      : postTransaction(world.ledger, world.tick, plan.description, plan.entries);
  if (result !== null && !result.ok) {
    return [rejection(world, plan.commandType, result.reason)];
  }

  const branch = plan.branch;
  const removeIds = new Set(plan.itemRemovalIds);
  const removedItemPositions =
    branch?.items.filter((item) => removeIds.has(item.id)).flatMap((item) => itemTiles(item)) ?? [];

  if (branch !== undefined) {
    for (const mutation of plan.mutations) {
      const tile = branch.grid.tiles[tileIndex(branch.grid, mutation.x, mutation.y)];
      if (tile !== undefined) {
        tile.floor = mutation.floor;
        tile.foundation = mutation.foundation;
        tile.structure = mutation.structure;
        tile.bookValue = mutation.bookValue;
        tile.zone = mutation.zone;
        if (mutation.doorOrientation !== undefined) {
          tile.doorOrientation = mutation.doorOrientation;
        } else if (!isDoorLike(mutation.structure)) {
          delete tile.doorOrientation;
        }
      }
    }

    if (removeIds.size > 0) {
      // Removing a teller counter must not vanish the cash in its drawer:
      // sweep the desk balance into the vault as part of the removal, with
      // the usual capacity enforcement applying downstream.
      for (const item of branch.items) {
        if (!removeIds.has(item.id) || item.type !== 'teller-counter') continue;
        const deskId = deskCashAccountId(item.id);
        const deskBalance = getDeskCashBalance(world, item.id);
        if (deskBalance > 0) {
          postTransaction(world.ledger, world.tick, 'Counter removal cash sweep', [
            { accountId: vaultCashAccountId(branch), amount: toMoney(deskBalance) },
            { accountId: deskId, amount: toMoney(0 - deskBalance) },
          ]);
        }
      }
      branch.items = branch.items.filter((item) => !removeIds.has(item.id));
    }
    for (const item of plan.itemPlacements) {
      branch.items.push({ ...item });
      world.nextItemNumber += 1;
    }

    if (plan.mutations.length > 0 || plan.itemPlacements.length > 0 || removeIds.size > 0)
      branch.layoutRevision += 1;
  }
  const branchesToReconcile = branch === undefined ? world.branches : [branch];
  for (const reconcileBranch of branchesToReconcile) {
    reconcileStaffCounters(world, reconcileBranch);
    reconcileCustomersAfterLayoutChange(world, reconcileBranch);
  }
  if (plan.cashOrderPence !== undefined && branch !== undefined) {
    branch.pendingCashOrderPence = plan.cashOrderPence;
  }
  if (plan.cashCollectionPence !== undefined && branch !== undefined) {
    branch.pendingCashCollectionPence = plan.cashCollectionPence;
  }
  if (plan.noticeThreshold !== undefined && branch !== undefined) {
    branch.noticeThreshold = plan.noticeThreshold;
  }
  if (plan.dailyCashLimit !== undefined) {
    world.dailyCashLimit = plan.dailyCashLimit;
    if (plan.dailyLimitTrustCostApplied === true) {
      const cost = dailyLimitTrustCost(world.localEconomy.condition);
      world.town.trust = Math.max(0, world.town.trust - cost);
    }
  }
  if (plan.cashPolicy !== undefined && branch !== undefined) {
    branch.cashPolicy = plan.cashPolicy;
  }
  if (plan.savingsRateBps !== undefined) world.savingsRateBps = plan.savingsRateBps;
  if (plan.savingsAccountLimit !== undefined) world.savingsAccountLimit = plan.savingsAccountLimit;
  if (plan.serviceId !== undefined && plan.serviceEnabled !== undefined) {
    world.services[plan.serviceId] = plan.serviceEnabled;
  }
  if (plan.currentAccountFeePence !== undefined) {
    world.currentAccountFeePence = plan.currentAccountFeePence;
  }
  if (plan.loanRatesBps !== undefined) world.loanRatesBps = { ...plan.loanRatesBps };
  if (plan.loanBandCapsPence !== undefined) {
    world.loanBandCapsPence = { ...plan.loanBandCapsPence };
  }
  if (plan.loanStrictness !== undefined) world.loanStrictness = plan.loanStrictness;
  if (plan.debugSetTrust !== undefined) world.town.trust = plan.debugSetTrust;
  if (plan.loanMinimumReservePence !== undefined) {
    world.loanMinimumReservePence = plan.loanMinimumReservePence;
  }
  if (plan.counterCashBand !== undefined && branch !== undefined) {
    branch.counterCashSettings = {
      ...branch.counterCashSettings,
      [plan.counterCashBand.counterId]: {
        capacityPence: plan.counterCashBand.capacityPence,
        floatPence: plan.counterCashBand.floatPence,
      },
    };
  }
  enforceVaultCapacity(world);

  const events: SimEvent[] = [];
  if (result !== null && result.ok) {
    events.push({
      type: 'ledger.transaction-posted',
      tick: world.tick,
      transactionId: result.transaction.id,
      description: result.transaction.description,
    });
  }

  if (plan.affectedTiles.length > 0) {
    events.push({
      type: 'world.tiles-changed',
      tick: world.tick,
      tiles: plan.affectedTiles.map((position) => ({ ...position })),
    });
  }

  if (plan.itemPlacements.length > 0 || removedItemPositions.length > 0) {
    events.push({
      type: 'world.items-changed',
      tick: world.tick,
      tiles: [...removedItemPositions, ...plan.itemPlacements.flatMap((item) => itemTiles(item))],
    });
  }

  if (plan.dailyCashLimit !== undefined) {
    events.push({
      type: 'cash.daily-limit-set',
      tick: world.tick,
      enabled: plan.dailyCashLimit.enabled,
      limitPence: plan.dailyCashLimit.limitPence,
      trustCostApplied: plan.dailyLimitTrustCostApplied === true,
    });
  }
  events.push({ type: 'command.accepted', tick: world.tick, commandType: plan.commandType });
  return events;
}
