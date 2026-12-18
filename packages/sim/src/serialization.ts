import {
  CURRENT_ACCOUNT_FEE_STEP_PENCE,
  CUSTOMER_ARRIVAL_END_MINUTE,
  CUSTOMER_ARRIVAL_START_MINUTE,
  LEDGER_TRANSACTION_HISTORY_LIMIT,
  LOAN_APPLICATION_HISTORY_LIMIT,
  LOAN_AMOUNT_STEP_PENCE,
  LOAN_MAX_AMOUNT_PENCE,
  LOAN_MIN_AMOUNT_PENCE,
  LOAN_RATE_STEP_BPS,
  LOAN_RECOVERY_DELAY_MIN_DAYS,
  LOAN_RECOVERY_DELAY_SPAN_DAYS,
  LOAN_TERM_CHOICES_DAYS,
  MAX_CURRENT_ACCOUNT_FEE_PENCE,
  MAX_LOAN_RATE_BPS,
  MAX_SAVINGS_RATE_BPS,
  MIN_LOAN_RATE_BPS,
  SAVE_VERSION,
  STAFF_QUIT_UNPAID_DAYS,
  INSOLVENCY_CLEAR_MIDNIGHTS,
  SAVINGS_RATE_STEP_BPS,
  RIVAL_RULES,
} from './constants.js';
import { interestYearDays, oneClockEconomy } from './oneClock.js';
import { getBranchVaultCashCapacity } from './banking.js';
import { tileCapitalComponentSum } from './tileComponents.js';
import {
  ACCOUNT_IDS,
  createInitialLedger,
  type AccountType,
  type LedgerEntry,
  type LedgerTransaction,
} from './ledger.js';
import { isMoneyValue, toMoney, type Money } from './money.js';
import { MONEY_FIGURES_HISTORY_DAYS, incomeExpenseAccountIds } from './moneyFigures.js';
import { customerTileWalkable } from './movement.js';
import { validateStaffProfile } from './staffProfile.js';
import { isPlotId } from './plots.js';
import { worldTimeAtTick } from './time.js';
import { TOWN_RIVALS, type RivalOffer, type RivalState } from './rival.js';
import type { CreditAssessment, CreditOutcome } from './borrowers.js';
import type { RivalLoan, RivalLoanApplication } from './rival.js';
import type { LogDriver, TownLogEntry, TownLogKind } from './townLog.js';
import { itemTiles, vaultCashAccountId, type MoneyFlows } from './world.js';
import { LIVELIHOODS, type Livelihood, type LivelihoodShockState } from './livelihoods.js';
import { validateStaffPoolState } from './staffPool.js';
import type {
  FloorKind,
  Item,
  ItemFacing,
  ItemType,
  RoomType,
  StructureKind,
  StaffMember,
  StaffStatus,
  Customer,
  CustomerDailyFigures,
  CustomerStatus,
  DepositProduct,
  Person,
  Personality,
  Resident,
  ServiceId,
  Tile,
  Branch,
  TownServiceHistoryDay,
  PendingTownVisit,
  TownState,
  World,
  CashTrip,
  CashTripPhase,
} from './world.js';

const ACCOUNT_TYPES = new Set<AccountType>(['asset', 'liability', 'equity', 'income', 'expense']);
const FLOOR_KINDS = new Set<FloorKind>(['ground', 'indoor']);
const STRUCTURE_KINDS = new Set<StructureKind>(['none', 'wall', 'door', 'vault-door']);
const ROOM_TYPES = new Set<RoomType>(['banking-hall', 'vault', 'office']);
const ITEM_TYPES = new Set<ItemType>(['teller-counter', 'chair', 'desk', 'filing-cabinet', 'safe']);
const ITEM_FACINGS = new Set<ItemFacing>(['north', 'east', 'south', 'west']);
const ITEM_ID_PATTERN = /^item-([1-9]\d*)$/;
/**
 * Position validation for people. The (-1,-1) sentinel means absent; on-plot
 * positions must be in bounds. High Street additionally allows pavement
 * positions off the west edge: x in {-2,-1} with y in [-1, gridHeight], which
 * cover the walking lane, the road-end spawn rows and mid-crossing steps.
 */
function validatePersonPosition(
  plotId: string,
  x: number,
  y: number,
  gridWidth: number,
  gridHeight: number,
  fail: () => void,
): void {
  if (x === -1 && y === -1) return;
  if (x >= 0 && y >= 0 && x < gridWidth && y < gridHeight) return;
  if (plotId === 'high-street' && x >= -2 && x <= -1 && y >= -1 && y <= gridHeight) return;
  fail();
}

function parsePavementEnd(value: unknown, fallback: 'north' | 'south'): 'north' | 'south' {
  return value === 'north' || value === 'south' ? value : fallback;
}
function parsePavementEndOrNull(value: unknown): 'north' | 'south' | null {
  return value === 'north' || value === 'south' ? value : null;
}

const STAFF_ID_PATTERN = /^staff-([1-9]\d*)$/;
const STAFF_STATUSES = new Set<StaffStatus>([
  'off-shift',
  'walking-in',
  'at-counter',
  'no-counter',
  'leaving',
  'unpaid',
]);
function parseCashTripField(
  staffValue: Record<string, unknown>,
  index: number,
): { cashTrip?: CashTrip } {
  const value = staffValue['cashTrip'];
  if (value === undefined) return {};
  if (!isRecord(value)) fail(`staff ${index} cash trip must be an object`);
  const kind = value['kind'];
  if (
    kind !== 'overflow' &&
    kind !== 'fetch' &&
    kind !== 'morning-refill' &&
    kind !== 'evening-empty'
  ) {
    fail(`staff ${index} cash trip has an unknown kind`);
  }
  const phase = value['phase'];
  const phases = [
    'to-vault-door',
    'awaiting-door',
    'to-safe',
    'awaiting-safe',
    'transferring',
    'returning',
  ];
  if (typeof phase !== 'string' || !phases.includes(phase)) {
    fail(`staff ${index} cash trip has an unknown phase`);
  }
  const amountPence = value['amountPence'];
  if (typeof amountPence !== 'number' || !Number.isSafeInteger(amountPence) || amountPence < 0) {
    fail(`staff ${index} cash trip amount must be a non-negative safe integer`);
  }
  const counterId = value['counterId'];
  if (typeof counterId !== 'string') fail(`staff ${index} cash trip counter id must be a string`);
  return { cashTrip: { kind, phase: phase as CashTripPhase, amountPence, counterId } };
}

const CUSTOMER_ID_PATTERN = /^customer-([1-9]\d*)$/;
const CUSTOMER_STATUSES = new Set<CustomerStatus>([
  'walking-in',
  'queuing',
  'being-served',
  'leaving',
]);
const TRANSACTION_ID_PATTERN = /^tx-([1-9]\d*)$/;
const LOAN_ID_PATTERN = /^loan-([1-9]\d*)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(reason: string): never {
  throw new Error(`Invalid save: ${reason}`);
}

function requireSafeInteger(value: unknown, name: string, minimum = 0): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    Object.is(value, -0)
  ) {
    fail(`${name} must be a safe integer greater than or equal to ${minimum}`);
  }

  return value;
}

function requireNonNegativeMoney(value: unknown, name: string): Money {
  if (!isMoneyValue(value) || value < 0) {
    fail(`${name} must be a non-negative safe integer number of pence`);
  }

  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${name} must be a non-empty string`);
  }

  return value;
}

const PERSONALITY_SET = new Set<Personality>([
  'ordinary',
  'loyal',
  'bargain',
  'impatient',
  'worrier',
]);

const LIVELIHOOD_SET = new Set<string>(LIVELIHOODS);

function requirePerson(value: unknown, name: string): Person {
  if (!isRecord(value)) {
    fail(`${name} must be an object`);
  }
  const personality = value['personality'];
  if (typeof personality !== 'string' || !PERSONALITY_SET.has(personality as Personality)) {
    fail(`${name} has an unknown personality`);
  }
  const livelihood = value['livelihood'];
  if (typeof livelihood !== 'string' || !LIVELIHOOD_SET.has(livelihood)) {
    fail(`${name} has an unknown livelihood`);
  }
  return {
    name: requireString(value['name'], `${name} name`),
    personality: personality as Personality,
    livelihood: livelihood as Livelihood,
  };
}

const RESIDENT_ID_PATTERN = /^resident-([1-9]\d*)$/;

/**
 * One register entry, syntax-validated: traits in range, memory entries
 * dated, bank spelled exactly. Cross-checks that need the rest of the world —
 * account ownership, population agreement — happen after everything is
 * parsed, alongside the other consistency passes.
 */
function requireResident(value: unknown, index: number): Resident {
  if (!isRecord(value) || typeof value['id'] !== 'string') {
    fail(`resident ${index} must be an object with an id`);
  }
  if (RESIDENT_ID_PATTERN.exec(value['id']) === null) {
    fail(`resident ${index} id must have the form resident-N`);
  }
  const rateThresholdBps = value['rateThresholdBps'];
  if (!Number.isSafeInteger(rateThresholdBps)) {
    fail(`resident ${index} rate threshold must be a safe integer`);
  }
  const creditworthiness = value['creditworthiness'];
  if (creditworthiness !== 'low' && creditworthiness !== 'medium' && creditworthiness !== 'high') {
    fail(`resident ${index} creditworthiness must be low, medium or high`);
  }
  const means = value['means'];
  if (typeof means !== 'number' || !Number.isFinite(means) || means < 0 || means > 1) {
    fail(`resident ${index} means must be a finite number in [0,1]`);
  }
  if (typeof value['wouldEverBorrow'] !== 'boolean') {
    fail(`resident ${index} would-ever-borrow flag must be boolean`);
  }
  const bank = value['bank'];
  if (bank !== 'you' && bank !== 'castlegate') {
    fail(`resident ${index} bank must be you or castlegate`);
  }
  const coolingUntilDay = value['coolingUntilDay'];
  if (
    coolingUntilDay !== null &&
    (!Number.isSafeInteger(coolingUntilDay) || (coolingUntilDay as number) < 1)
  ) {
    fail(`resident ${index} cooling-off day must be null or a positive integer`);
  }
  const rawAssessments = value['assessments'];
  if (!Array.isArray(rawAssessments)) fail(`resident ${index} assessments must be an array`);
  const assessments: CreditAssessment[] = [];
  for (const entry of rawAssessments) {
    if (!isRecord(entry) || !Number.isSafeInteger(entry['day'])) {
      fail(`resident ${index} assessment entries must be dated`);
    }
    const risk = entry['risk'];
    if (risk !== 'low' && risk !== 'medium' && risk !== 'high') {
      fail(`resident ${index} assessment risk must be low, medium or high`);
    }
    const assessmentLender = entry['lender'];
    if (assessmentLender !== 'you' && assessmentLender !== 'castlegate') {
      fail(`resident ${index} assessment lender must be you or castlegate`);
    }
    assessments.push({ day: entry['day'] as number, risk, lender: assessmentLender });
  }
  const rawOutcomes = value['creditOutcomes'];
  if (!Array.isArray(rawOutcomes)) fail(`resident ${index} outcomes must be an array`);
  const creditOutcomes: CreditOutcome[] = [];
  for (const entry of rawOutcomes) {
    if (!isRecord(entry) || !Number.isSafeInteger(entry['day'])) {
      fail(`resident ${index} outcome entries must be dated`);
    }
    const outcome = entry['outcome'];
    if (outcome !== 'repaid' && outcome !== 'defaulted') {
      fail(`resident ${index} outcome must be repaid or defaulted`);
    }
    const outcomeLender = entry['lender'];
    if (outcomeLender !== 'you' && outcomeLender !== 'castlegate') {
      fail(`resident ${index} outcome lender must be you or castlegate`);
    }
    creditOutcomes.push({ day: entry['day'] as number, outcome, lender: outcomeLender });
  }
  const rawSetback = value['lastLoanSetback'];
  if (rawSetback !== null) {
    if (!isRecord(rawSetback) || !Number.isSafeInteger(rawSetback['day'])) {
      fail(`resident ${index} loan setback must be null or a dated record`);
    }
    const setbackLender = rawSetback['lender'];
    if (setbackLender !== 'you' && setbackLender !== 'castlegate') {
      fail(`resident ${index} loan setback lender must be you or castlegate`);
    }
  }
  return {
    id: value['id'],
    person: requirePerson(value['person'], `resident ${index} person`),
    rateThresholdBps: rateThresholdBps as number,
    creditworthiness,
    means,
    wouldEverBorrow: value['wouldEverBorrow'],
    bank,
    assessments,
    creditOutcomes,
    coolingUntilDay: coolingUntilDay as number | null,
    lastLoanSetback: rawSetback as Resident['lastLoanSetback'],
  };
}

function parseTransactionNumber(id: string): number {
  const match = TRANSACTION_ID_PATTERN.exec(id);
  if (match === null) {
    fail(`transaction id must have the form tx-N: ${id}`);
  }

  const transactionNumber = Number(match[1]);
  if (!Number.isSafeInteger(transactionNumber)) {
    fail(`transaction id number must be a safe integer: ${id}`);
  }

  return transactionNumber;
}

function normalizeEntries(value: unknown): LedgerEntry[] {
  if (!Array.isArray(value) || value.length < 2) {
    fail('transaction entries must be an array of at least two entries');
  }

  const entries = value.map((entry): LedgerEntry => {
    if (!isRecord(entry)) {
      fail('transaction entry must be an object');
    }

    const accountId = requireString(entry['accountId'], 'transaction entry account id');
    if (!isMoneyValue(entry['amount'])) {
      fail('transaction entry amount must be a safe integer number of pence');
    }

    return { accountId, amount: entry['amount'] };
  });

  const sum = entries.reduce((total, entry) => total + BigInt(entry['amount']), 0n);
  if (sum !== 0n) {
    fail('transaction entries do not sum to zero');
  }

  return entries;
}

type NormalizedBranchData = Omit<Branch, 'id'> & {
  highestItemNumber: number;
  highestStaffNumber: number;
  highestCustomerNumber: number;
  highestQueueOrdinal: number;
};

function normalizeBranch(branchValue: Record<string, unknown>, tick: number): NormalizedBranchData {
  const plotId = branchValue['plotId'];
  if (!isPlotId(plotId)) {
    fail(`branch has an unknown plot id: ${String(plotId)}`);
  }
  const opened = branchValue['opened'];
  if (typeof opened !== 'boolean') {
    fail('branch opened state must be boolean');
  }
  if (!isRecord(branchValue['grid'])) {
    fail('world grid must be an object');
  }

  const gridWidth = requireSafeInteger(branchValue['grid']['width'], 'grid width', 1);
  const gridHeight = requireSafeInteger(branchValue['grid']['height'], 'grid height', 1);
  const gridArea = gridWidth * gridHeight;
  if (!Number.isSafeInteger(gridArea)) {
    fail('grid area must be a safe integer');
  }
  if (
    !Array.isArray(branchValue['grid']['tiles']) ||
    branchValue['grid']['tiles'].length !== gridArea
  ) {
    fail('grid tiles length must equal width times height');
  }

  const tiles = branchValue['grid']['tiles'].map((tileValue, index): Tile => {
    if (!isRecord(tileValue)) {
      fail(`grid tile ${index} must be an object`);
    }

    if (
      typeof tileValue['floor'] !== 'string' ||
      !FLOOR_KINDS.has(tileValue['floor'] as FloorKind)
    ) {
      fail(`grid tile ${index} has an unknown floor`);
    }
    if (
      typeof tileValue['structure'] !== 'string' ||
      !STRUCTURE_KINDS.has(tileValue['structure'] as StructureKind)
    ) {
      fail(`grid tile ${index} has an unknown structure`);
    }
    if (!isMoneyValue(tileValue['bookValue']) || tileValue['bookValue'] < 0) {
      fail(`grid tile ${index} book value must be a non-negative safe integer`);
    }
    if (typeof tileValue['foundation'] !== 'boolean') {
      fail(`grid tile ${index} foundation must be boolean`);
    }

    const zone = tileValue['zone'];
    if (zone !== null && (typeof zone !== 'string' || !ROOM_TYPES.has(zone as RoomType))) {
      fail(`grid tile ${index} has an unknown room zone`);
    }

    const orientationValue = tileValue['doorOrientation'];
    if (
      orientationValue !== undefined &&
      orientationValue !== 'horizontal' &&
      orientationValue !== 'vertical'
    ) {
      fail(`grid tile ${index} has an unknown door orientation`);
    }

    const parsed: Tile = {
      floor: tileValue['floor'] as FloorKind,
      foundation: tileValue['foundation'],
      structure: tileValue['structure'] as StructureKind,
      bookValue: tileValue['bookValue'],
      zone: zone as RoomType | null,
    };
    if (orientationValue !== undefined) {
      parsed.doorOrientation = orientationValue;
    }
    const vaultDoorValue = tileValue['vaultDoor'];
    if (vaultDoorValue !== undefined) {
      if (!isRecord(vaultDoorValue)) fail(`grid tile ${index} vault door state must be an object`);
      const phase = vaultDoorValue['phase'];
      if (phase !== 'closed' && phase !== 'opening' && phase !== 'open' && phase !== 'closing') {
        fail(`grid tile ${index} vault door has an unknown phase`);
      }
      const sinceTick = vaultDoorValue['sinceTick'];
      if (typeof sinceTick !== 'number' || !Number.isSafeInteger(sinceTick) || sinceTick < 0) {
        fail(`grid tile ${index} vault door since-tick must be a non-negative safe integer`);
      }
      parsed.vaultDoor = { phase, sinceTick };
    }
    return parsed;
  });

  tiles.forEach((tile, index) => {
    if (
      tile.doorOrientation !== undefined &&
      tile.structure !== 'door' &&
      tile.structure !== 'vault-door'
    ) {
      fail(`grid tile ${index} has a door orientation without a door`);
    }
    if (tile.vaultDoor !== undefined && tile.structure !== 'vault-door') {
      fail(`grid tile ${index} has vault door state without a vault door`);
    }
  });

  tiles.forEach((tile, index) => {
    if (tile.foundation && tile.floor !== 'indoor') {
      fail(`grid tile ${index} has a foundation without indoor floor`);
    }
  });

  tiles.forEach((tile, index) => {
    if (tile.bookValue !== tileCapitalComponentSum(tile)) {
      fail(`grid tile ${index} book value does not match its capital components`);
    }
  });

  tiles.forEach((tile, index) => {
    if (tile.zone !== null && tile.structure !== 'none') {
      fail(`grid tile ${index} has a room zone on a structure tile`);
    }
  });

  if (!Array.isArray(branchValue['items'])) {
    fail('world items must be an array');
  }

  const itemIds = new Set<string>();
  const occupiedTiles = new Set<string>();
  let highestItemNumber = 0;
  const items = branchValue['items'].map((itemValue, index): Item => {
    if (!isRecord(itemValue)) {
      fail(`item ${index} must be an object`);
    }
    const id = requireString(itemValue['id'], `item ${index} id`);
    const idMatch = ITEM_ID_PATTERN.exec(id);
    if (idMatch === null) {
      fail(`item id must have the form item-N: ${id}`);
    }
    const itemNumber = Number(idMatch[1]);
    if (!Number.isSafeInteger(itemNumber)) {
      fail(`item id number must be a safe integer: ${id}`);
    }
    highestItemNumber = Math.max(highestItemNumber, itemNumber);
    if (itemIds.has(id)) {
      fail(`duplicate item id: ${id}`);
    }
    itemIds.add(id);

    if (typeof itemValue['type'] !== 'string' || !ITEM_TYPES.has(itemValue['type'] as ItemType)) {
      fail(`item ${index} has an unknown type`);
    }
    if (
      typeof itemValue['facing'] !== 'string' ||
      !ITEM_FACINGS.has(itemValue['facing'] as ItemFacing)
    ) {
      fail(`item ${index} has an unknown facing`);
    }
    const x = requireSafeInteger(itemValue['x'], `item ${index} x`);
    const y = requireSafeInteger(itemValue['y'], `item ${index} y`);
    if (x >= gridWidth || y >= gridHeight) {
      fail(`item ${index} is out of bounds`);
    }
    const footprint = itemTiles({
      type: itemValue['type'] as ItemType,
      x,
      y,
      facing: itemValue['facing'] as ItemFacing,
    });
    for (const position of footprint) {
      if (position.x >= gridWidth || position.y >= gridHeight) {
        fail(`item ${index} is out of bounds`);
      }
      const tileKey = `${position.x},${position.y}`;
      if (occupiedTiles.has(tileKey)) {
        fail(`multiple items occupy tile ${tileKey}`);
      }
      occupiedTiles.add(tileKey);

      const itemTile = tiles[position.y * gridWidth + position.x];
      if (itemTile === undefined) {
        fail(`item ${index} is out of bounds`);
      }
      if (itemTile.structure !== 'none') {
        fail(`item ${index} is on a structure tile`);
      }
      if (itemTile.floor !== 'indoor') {
        fail(`item ${index} is not on indoor floor`);
      }
      if (!itemTile.foundation) {
        fail(`item ${index} is not inside a building foundation`);
      }
      const nextToDoor = [
        { x: position.x, y: position.y - 1 },
        { x: position.x + 1, y: position.y },
        { x: position.x, y: position.y + 1 },
        { x: position.x - 1, y: position.y },
      ].some((neighbour) => {
        if (
          neighbour.x < 0 ||
          neighbour.y < 0 ||
          neighbour.x >= gridWidth ||
          neighbour.y >= gridHeight
        ) {
          return false;
        }
        const structure = tiles[neighbour.y * gridWidth + neighbour.x]?.structure;
        return structure === 'door' || structure === 'vault-door';
      });
      if (nextToDoor) {
        fail(`item ${index} is next to a door`);
      }
    }
    if (!isMoneyValue(itemValue['bookValue']) || itemValue['bookValue'] < 0) {
      fail(`item ${index} book value must be a non-negative safe integer`);
    }

    const parsedItem: Item = {
      id,
      type: itemValue['type'] as ItemType,
      x,
      y,
      facing: itemValue['facing'] as ItemFacing,
      bookValue: itemValue['bookValue'],
    };
    const safeValue = itemValue['safe'];
    if (safeValue !== undefined) {
      if (parsedItem.type !== 'safe') fail(`item ${index} has safe state without being a safe`);
      if (!isRecord(safeValue)) fail(`item ${index} safe state must be an object`);
      const phase = safeValue['phase'];
      if (phase !== 'closed' && phase !== 'opening' && phase !== 'open' && phase !== 'closing') {
        fail(`item ${index} safe has an unknown phase`);
      }
      const sinceTick = safeValue['sinceTick'];
      if (typeof sinceTick !== 'number' || !Number.isSafeInteger(sinceTick) || sinceTick < 0) {
        fail(`item ${index} safe since-tick must be a non-negative safe integer`);
      }
      parsedItem.safe = { phase, sinceTick };
    }
    return parsedItem;
  });

  if (!Array.isArray(branchValue['staff'])) fail('world staff must be an array');
  const staffIds = new Set<string>();
  let highestStaffNumber = 0;
  const staff = branchValue['staff'].map((staffValue, index): StaffMember => {
    if (!isRecord(staffValue)) fail(`staff ${index} must be an object`);
    const id = requireString(staffValue['id'], `staff ${index} id`);
    const match = STAFF_ID_PATTERN.exec(id);
    if (match === null) fail(`staff id must have the form staff-N: ${id}`);
    highestStaffNumber = Math.max(highestStaffNumber, Number(match[1]));
    if (staffIds.has(id)) fail(`duplicate staff id: ${id}`);
    staffIds.add(id);
    if (staffValue['role'] !== 'teller' && staffValue['role'] !== 'loan-officer')
      fail(`staff ${index} has an unknown role`);
    const name = requireString(staffValue['name'], `staff ${index} name`);
    if (
      typeof staffValue['status'] !== 'string' ||
      !STAFF_STATUSES.has(staffValue['status'] as StaffStatus)
    )
      fail(`staff ${index} has an unknown status`);
    const x = requireSafeInteger(staffValue['x'], `staff ${index} x`, -2);
    const y = requireSafeInteger(staffValue['y'], `staff ${index} y`, -2);
    validatePersonPosition(plotId, x, y, gridWidth, gridHeight, () =>
      fail(`staff ${index} position must be wholly on or off plot`),
    );
    if (x >= gridWidth || (x >= 0 && y >= gridHeight)) fail(`staff ${index} is out of bounds`);
    if (x >= 0) {
      const staffTile = tiles[y * gridWidth + x];
      if (staffTile?.structure === 'wall') fail(`staff ${index} is standing in a wall`);
      const occupyingItem = items.find((item) =>
        itemTiles(item).some((tile) => tile.x === x && tile.y === y),
      );
      if (occupyingItem !== undefined && occupyingItem.type !== 'chair') {
        fail(`staff ${index} is standing in a blocking item`);
      }
    }
    if (staffValue['counterId'] !== null && typeof staffValue['counterId'] !== 'string')
      fail(`staff ${index} counter id must be null or a string`);
    if (
      typeof staffValue['counterId'] === 'string' &&
      !items.some(
        (item) =>
          item.id === staffValue['counterId'] &&
          item.type === (staffValue['role'] === 'loan-officer' ? 'desk' : 'teller-counter'),
      )
    )
      fail(`staff ${index} references an unknown counter`);
    if (staffValue['paidDay'] !== null)
      requireSafeInteger(staffValue['paidDay'], `staff ${index} paid day`, 1);
    const unpaidDays = requireSafeInteger(staffValue['unpaidDays'], `staff ${index} unpaid days`);
    if (unpaidDays >= STAFF_QUIT_UNPAID_DAYS) fail(`staff ${index} unpaid days are out of range`);
    if (!Array.isArray(staffValue['path'])) fail(`staff ${index} path must be an array`);
    const path = staffValue['path'].map((position, pathIndex) => {
      if (!isRecord(position)) fail(`staff ${index} path position ${pathIndex} must be an object`);
      const px = requireSafeInteger(position['x'], `staff ${index} path x`);
      const py = requireSafeInteger(position['y'], `staff ${index} path y`);
      if (px >= gridWidth || py >= gridHeight) fail(`staff ${index} path is out of bounds`);
      return { x: px, y: py };
    });
    for (const field of ['pathTargetX', 'pathTargetY', 'leavingSinceTick'] as const) {
      if (staffValue[field] !== null)
        requireSafeInteger(staffValue[field], `staff ${index} ${field}`);
    }
    if ((staffValue['pathTargetX'] === null) !== (staffValue['pathTargetY'] === null)) {
      fail(`staff ${index} path target must be wholly present or absent`);
    }
    if (
      typeof staffValue['pathTargetX'] === 'number' &&
      typeof staffValue['pathTargetY'] === 'number'
    ) {
      if (
        staffValue['pathTargetX'] >= gridWidth ||
        staffValue['pathTargetY'] >= gridHeight ||
        staffValue['pathTargetX'] < 0 ||
        staffValue['pathTargetY'] < 0
      ) {
        fail(`staff ${index} path target is out of bounds`);
      }
    }
    if (
      typeof staffValue['leavingSinceTick'] === 'number' &&
      staffValue['leavingSinceTick'] > tick
    ) {
      fail(`staff ${index} leaving tick must not be after the world tick`);
    }
    if (typeof staffValue['fired'] !== 'boolean') fail(`staff ${index} fired must be boolean`);
    const profileValidation = validateStaffProfile(staffValue['role'], {
      rarity: staffValue['rarity'],
      ratings: staffValue['ratings'],
    });
    if (!profileValidation.ok) fail(`staff ${index} ${profileValidation.reason}`);
    if (!isMoneyValue(staffValue['dailyWagePence']) || staffValue['dailyWagePence'] < 0) {
      fail(`staff ${index} daily wage must be a non-negative safe integer number of pence`);
    }
    if (!Number.isSafeInteger(staffValue['look']) || (staffValue['look'] as number) < 0) {
      fail(`staff ${index} look must be a non-negative safe integer`);
    }
    return {
      rarity: profileValidation.profile.rarity,
      ratings: profileValidation.profile.ratings,
      dailyWagePence: staffValue['dailyWagePence'],
      look: staffValue['look'] as number,
      id,
      role: staffValue['role'],
      name,
      x,
      y,
      status: staffValue['status'] as StaffStatus,
      counterId: staffValue['counterId'],
      paidDay: staffValue['paidDay'] as number | null,
      unpaidDays,
      path,
      pathTargetX: staffValue['pathTargetX'] as number | null,
      pathTargetY: staffValue['pathTargetY'] as number | null,
      pathLayoutRevision: requireSafeInteger(
        staffValue['pathLayoutRevision'],
        `staff ${index} path layout revision`,
        -1,
      ),
      leavingSinceTick: staffValue['leavingSinceTick'] as number | null,
      fired: staffValue['fired'],
      arrivalEnd: parsePavementEnd(staffValue['arrivalEnd'], 'south'),
      departureEnd: parsePavementEndOrNull(staffValue['departureEnd']),
      ...parseCashTripField(staffValue, index),
    };
  });
  const layoutRevision = requireSafeInteger(branchValue['layoutRevision'], 'layout revision');
  const pendingCashOrderPence = branchValue['pendingCashOrderPence'];
  if (!isMoneyValue(pendingCashOrderPence) || pendingCashOrderPence < 0) {
    fail('branch pending cash order must be a non-negative safe integer');
  }
  const rushDeliveryValue = branchValue['rushDelivery'];
  let rushDelivery: { amountPence: Money; arrivesAtTick: number } | null = null;
  if (rushDeliveryValue !== null && rushDeliveryValue !== undefined) {
    if (!isRecord(rushDeliveryValue)) fail('branch rush delivery must be an object or null');
    const amountPence = rushDeliveryValue['amountPence'];
    if (!isMoneyValue(amountPence) || (amountPence as number) <= 0) {
      fail('branch rush delivery amount must be a positive money value');
    }
    const arrivesAtTick = rushDeliveryValue['arrivesAtTick'];
    if (!Number.isSafeInteger(arrivesAtTick) || (arrivesAtTick as number) < 0) {
      fail('branch rush delivery arrival tick must be a non-negative safe integer');
    }
    rushDelivery = { amountPence, arrivesAtTick: arrivesAtTick as number };
  }
  const pendingCashCollectionValue = branchValue['pendingCashCollectionPence'];
  if (
    pendingCashCollectionValue !== undefined &&
    (!isMoneyValue(pendingCashCollectionValue) || pendingCashCollectionValue < 0)
  ) {
    fail('branch pending cash collection must be a non-negative safe integer');
  }
  const cashPolicyValue = branchValue['cashPolicy'];
  if (!isRecord(cashPolicyValue)) {
    fail('branch cash policy must be an object');
  }
  const cashPolicyEnabled = cashPolicyValue['enabled'];
  if (typeof cashPolicyEnabled !== 'boolean') {
    fail('branch cash policy enabled must be boolean');
  }
  const cashPolicyMin = cashPolicyValue['minVaultPence'];
  const cashPolicyMax = cashPolicyValue['maxVaultPence'];
  if (!isMoneyValue(cashPolicyMin) || cashPolicyMin < 0) {
    fail('branch cash policy minimum must be a non-negative safe integer');
  }
  if (!isMoneyValue(cashPolicyMax) || cashPolicyMax < 0) {
    fail('branch cash policy maximum must be a non-negative safe integer');
  }
  if (cashPolicyMin > cashPolicyMax) {
    fail('branch cash policy minimum must not exceed its maximum');
  }
  if (typeof cashPolicyValue['auto'] !== 'boolean') {
    fail('branch cash policy auto must be boolean');
  }
  const cashPolicyAuto = cashPolicyValue['auto'];
  const withdrawnTodayValue = branchValue['withdrawnTodayPence'];
  if (!isMoneyValue(withdrawnTodayValue) || withdrawnTodayValue < 0) {
    fail('branch withdrawn today must be a non-negative safe integer');
  }
  const withdrawnHistoryValue = branchValue['withdrawnHistoryPence'];
  if (!Array.isArray(withdrawnHistoryValue)) {
    fail('branch withdrawn history must be an array');
  }
  if (withdrawnHistoryValue.length > 7) {
    fail('branch withdrawn history must hold at most 7 entries');
  }
  const withdrawnHistoryPence = withdrawnHistoryValue.map((entry, index) => {
    if (!isMoneyValue(entry) || entry < 0) {
      fail(`branch withdrawn history entry ${index} must be a non-negative safe integer`);
    }
    return entry;
  });

  const noticeValue = branchValue['noticeThreshold'];
  if (!isRecord(noticeValue)) fail('branch notice threshold must be an object');
  const noticeRecord = noticeValue;
  if (typeof noticeRecord['enabled'] !== 'boolean') fail('branch notice enabled must be boolean');
  if (typeof noticeRecord['auto'] !== 'boolean') fail('branch notice auto must be boolean');
  if (
    !isMoneyValue(noticeRecord['thresholdPence']) ||
    (noticeRecord['thresholdPence'] as number) < 0
  ) {
    fail('branch notice threshold must be a non-negative safe integer');
  }
  const bookingsValue = branchValue['withdrawalBookings'];
  if (!Array.isArray(bookingsValue)) fail('branch withdrawal bookings must be an array');
  const withdrawalBookings = bookingsValue.map((entry, index) => {
    if (!isRecord(entry)) fail(`booking ${index} must be an object`);
    const record = entry;
    for (const key of ['id', 'branchId', 'accountId'] as const) {
      if (typeof record[key] !== 'string') fail(`booking ${index} ${key} must be a string`);
    }
    if (!isMoneyValue(record['amountPence']) || (record['amountPence'] as number) < 0) {
      fail(`booking ${index} amount must be a non-negative safe integer`);
    }
    for (const key of ['bookedDay', 'collectDay'] as const) {
      if (!Number.isSafeInteger(record[key]) || (record[key] as number) < 0) {
        fail(`booking ${index} ${key} must be a non-negative safe integer`);
      }
    }
    if (typeof record['close'] !== 'boolean') fail(`booking ${index} close must be boolean`);
    return {
      id: record['id'] as string,
      branchId: record['branchId'] as string,
      accountId: record['accountId'] as string,
      amountPence: record['amountPence'],
      bookedDay: record['bookedDay'] as number,
      collectDay: record['collectDay'] as number,
      close: record['close'],
    };
  });

  if (!Array.isArray(branchValue['customers'])) fail('world customers must be an array');
  const customerIds = new Set<string>();
  const queueOrdinals = new Set<number>();
  let highestCustomerNumber = 0;
  let highestQueueOrdinal = 0;
  const customers = branchValue['customers'].map((customerValue, index): Customer => {
    if (!isRecord(customerValue)) fail(`customer ${index} must be an object`);
    const id = requireString(customerValue['id'], `customer ${index} id`);
    const match = CUSTOMER_ID_PATTERN.exec(id);
    if (match === null) fail(`customer id must have the form customer-N: ${id}`);
    highestCustomerNumber = Math.max(highestCustomerNumber, Number(match[1]));
    if (customerIds.has(id)) fail(`duplicate customer id: ${id}`);
    customerIds.add(id);
    if (
      typeof customerValue['status'] !== 'string' ||
      !CUSTOMER_STATUSES.has(customerValue['status'] as CustomerStatus)
    )
      fail(`customer ${index} has an unknown status`);
    const x = requireSafeInteger(customerValue['x'], `customer ${index} x`, -2);
    const y = requireSafeInteger(customerValue['y'], `customer ${index} y`, -2);
    validatePersonPosition(plotId, x, y, gridWidth, gridHeight, () =>
      fail(`customer ${index} position must be wholly on or off plot`),
    );
    if (x >= gridWidth || (x >= 0 && y >= gridHeight)) fail(`customer ${index} is out of bounds`);
    if (x >= 0) {
      // Validation mirrors the movement rules: customers who are still trying to
      // queue must be on normally walkable tiles, while leavers may cross room and
      // staff-side restrictions but never walls, vault doors or items.
      const probe = {
        grid: { width: gridWidth, height: gridHeight, tiles },
        items,
      };
      const isLoan = customerValue['visitType'] === 'loan';
      const leaving = customerValue['status'] === 'leaving';
      let positionValid = customerTileWalkable(probe, x, y, leaving, isLoan);
      if (!positionValid && isLoan) {
        // Chairs block loan applicants, with one exception: a waiting or
        // interviewed applicant may sit in the rear chair of the desk they are
        // heading to. Applicants who are walking or leaving may transiently be
        // on any chair — reassignment and closing pull them off — so only
        // settled applicants are checked.
        const onChair = items.some((item) => item.type === 'chair' && item.x === x && item.y === y);
        if (onChair) {
          const settled =
            customerValue['status'] === 'queuing' || customerValue['status'] === 'being-served';
          if (!settled) {
            positionValid = true;
          } else {
            const deskId = customerValue['counterId'];
            const desk =
              typeof deskId === 'string'
                ? items.find((item) => item.id === deskId && item.type === 'desk')
                : undefined;
            if (desk !== undefined) {
              const dx = desk.facing === 'east' ? 1 : desk.facing === 'west' ? -1 : 0;
              const dy = desk.facing === 'south' ? 1 : desk.facing === 'north' ? -1 : 0;
              positionValid = desk.x - dx === x && desk.y - dy === y;
            }
          }
        }
      }
      if (!positionValid) {
        fail(`customer ${index} is outside allowed customer floor`);
      }
    }
    if (customerValue['counterId'] !== null && typeof customerValue['counterId'] !== 'string')
      fail(`customer ${index} counter id must be null or a string`);
    if (
      typeof customerValue['counterId'] === 'string' &&
      !items.some(
        (item) =>
          item.id === customerValue['counterId'] &&
          item.type === (customerValue['visitType'] === 'loan' ? 'desk' : 'teller-counter'),
      )
    )
      fail(`customer ${index} references an unknown counter`);
    if (!Array.isArray(customerValue['path'])) fail(`customer ${index} path must be an array`);
    const path = customerValue['path'].map((position, pathIndex) => {
      if (!isRecord(position))
        fail(`customer ${index} path position ${pathIndex} must be an object`);
      const px = requireSafeInteger(position['x'], `customer ${index} path x`);
      const py = requireSafeInteger(position['y'], `customer ${index} path y`);
      if (px >= gridWidth || py >= gridHeight) fail(`customer ${index} path is out of bounds`);
      return { x: px, y: py };
    });
    const nullableFields = [
      'queueOrdinal',
      'serviceStartedTick',
      'serviceDurationTicks',
      'pathTargetX',
      'pathTargetY',
      'routeFailedTargetX',
      'routeFailedTargetY',
      'leavingSinceTick',
      'unstaffedSinceTick',
      'queueRouteFailedSinceTick',
    ] as const;
    for (const field of nullableFields) {
      if (customerValue[field] !== null)
        requireSafeInteger(customerValue[field], `customer ${index} ${field}`);
    }
    for (const field of ['arrivedTick', 'waitedTicks', 'patienceRemainingTicks'] as const) {
      requireSafeInteger(customerValue[field], `customer ${index} ${field}`);
    }
    for (const field of ['served'] as const) {
      if (typeof customerValue[field] !== 'boolean')
        fail(`customer ${index} ${field} must be boolean`);
    }
    if ((customerValue['pathTargetX'] === null) !== (customerValue['pathTargetY'] === null))
      fail(`customer ${index} path target must be wholly present or absent`);
    if (typeof customerValue['queueOrdinal'] === 'number') {
      const ordinal = customerValue['queueOrdinal'];
      if (ordinal < 1) fail(`customer ${index} queue ordinal must be positive`);
      if (queueOrdinals.has(ordinal)) fail(`duplicate customer queue ordinal: ${ordinal}`);
      queueOrdinals.add(ordinal);
      highestQueueOrdinal = Math.max(highestQueueOrdinal, ordinal);
    }
    const visitType = customerValue['visitType'];
    if (
      visitType !== 'joiner' &&
      visitType !== 'leaver' &&
      visitType !== 'cash-draw' &&
      visitType !== 'cash-payin' &&
      visitType !== 'savings-withdrawal' &&
      visitType !== 'saving-payin' &&
      visitType !== 'drop-in' &&
      visitType !== 'balance-check' &&
      visitType !== 'loan' &&
      visitType !== 'collection' &&
      visitType !== 'part-move'
    ) {
      fail(`customer ${index} has an unknown visit type`);
    }
    const product = customerValue['product'];
    if (product !== null && product !== 'savings' && product !== 'current') {
      fail(`customer ${index} has an unknown product`);
    }
    if (visitType === 'loan' && product !== null) {
      fail(`customer ${index} loan visit must not carry a product`);
    }
    if (visitType !== 'loan' && product !== 'savings' && product !== 'current') {
      fail(`customer ${index} counter visit needs a product`);
    }
    const accountId = customerValue['accountId'];
    if (accountId !== null && typeof accountId !== 'string') {
      fail(`customer ${index} account id must be null or a string`);
    }
    const person = requirePerson(customerValue['person'], `customer ${index} person`);
    const transactionType = customerValue['transactionType'];
    if (
      transactionType !== 'open' &&
      transactionType !== 'deposit' &&
      transactionType !== 'withdraw' &&
      transactionType !== 'close' &&
      transactionType !== 'none'
    ) {
      fail(`customer ${index} has an unknown transaction type`);
    }
    const transactionAmount = customerValue['transactionAmount'];
    if (!isMoneyValue(transactionAmount) || transactionAmount < 0) {
      fail(`customer ${index} transaction amount must be a non-negative safe integer`);
    }
    const served = customerValue['served'] as boolean;
    if (typeof customerValue['joinerLossCounted'] !== 'boolean') {
      fail(`customer ${index} joiner loss flag must be boolean`);
    }
    if (visitType === 'loan') {
      if (transactionType !== 'none' || accountId !== null) {
        fail(`customer ${index} loan visit must not carry a savings transaction`);
      }
    } else if (transactionType === 'none') {
      fail(`customer ${index} savings visit is missing its transaction`);
    }
    if (!served) {
      if (visitType === 'joiner' && (transactionType !== 'open' || accountId !== null)) {
        fail(`customer ${index} applicant visit is not an account opening`);
      }
      if (visitType === 'leaver' && (transactionType !== 'close' || accountId === null)) {
        fail(`customer ${index} leaver visit is not an account closure`);
      }
      if (
        visitType === 'cash-draw' &&
        (transactionType !== 'withdraw' || accountId === null || product !== 'current')
      ) {
        fail(`customer ${index} cash-draw visit is not a current-account withdrawal`);
      }
      if (
        visitType === 'cash-payin' &&
        (transactionType !== 'deposit' || accountId === null || product !== 'current')
      ) {
        fail(`customer ${index} cash pay-in visit is not a current-account deposit`);
      }
      if (
        visitType === 'savings-withdrawal' &&
        (transactionType !== 'withdraw' || accountId === null || product !== 'savings')
      ) {
        fail(`customer ${index} savings-withdrawal visit is not a savings withdrawal`);
      }
      if (
        (visitType === 'saving-payin' ||
          visitType === 'drop-in' ||
          visitType === 'balance-check') &&
        (transactionType !== 'deposit' || accountId === null || product !== 'savings')
      ) {
        fail(`customer ${index} ${visitType} visit is not a savings deposit`);
      }
      if (
        visitType === 'part-move' &&
        (transactionType !== 'withdraw' || accountId === null || product !== 'savings')
      ) {
        fail(`customer ${index} part-move visit is not a savings withdrawal`);
      }
      if (
        visitType === 'collection' &&
        ((transactionType !== 'withdraw' && transactionType !== 'close') ||
          accountId === null ||
          product !== 'savings')
      ) {
        fail(`customer ${index} collection visit is not a savings withdrawal or closure`);
      }
    }
    return {
      id,
      x,
      y,
      status: customerValue['status'] as CustomerStatus,
      counterId: customerValue['counterId'],
      arrivedTick: customerValue['arrivedTick'] as number,
      queueOrdinal: customerValue['queueOrdinal'] as number | null,
      waitedTicks: customerValue['waitedTicks'] as number,
      patienceRemainingTicks: customerValue['patienceRemainingTicks'] as number,
      serviceStartedTick: customerValue['serviceStartedTick'] as number | null,
      serviceDurationTicks: customerValue['serviceDurationTicks'] as number | null,
      served,
      joinerLossCounted: customerValue['joinerLossCounted'],
      visitType,
      product,
      accountId,
      borrowerId: (customerValue['borrowerId'] ?? null) as string | null,
      residentId: (customerValue['residentId'] ?? null) as string | null,
      person,
      transactionType,
      transactionAmount,
      path,
      pathTargetX: customerValue['pathTargetX'] as number | null,
      pathTargetY: customerValue['pathTargetY'] as number | null,
      pathLayoutRevision: requireSafeInteger(
        customerValue['pathLayoutRevision'],
        `customer ${index} path layout revision`,
        -1,
      ),
      routeFailedLayoutRevision: requireSafeInteger(
        customerValue['routeFailedLayoutRevision'],
        `customer ${index} route failed layout revision`,
        -1,
      ),
      routeFailedTargetX: customerValue['routeFailedTargetX'] as number | null,
      routeFailedTargetY: customerValue['routeFailedTargetY'] as number | null,
      leavingSinceTick: customerValue['leavingSinceTick'] as number | null,
      unstaffedSinceTick: customerValue['unstaffedSinceTick'] as number | null,
      queueRouteFailedSinceTick: customerValue['queueRouteFailedSinceTick'] as number | null,
      arrivalEnd: parsePavementEnd(customerValue['arrivalEnd'], 'south'),
      departureEnd: parsePavementEndOrNull(customerValue['departureEnd']),
    };
  });
  const settingsValue = branchValue['counterCashSettings'];
  let counterCashSettings:
    Record<string, { capacityPence: number; floatPence: number }> | undefined;
  if (settingsValue !== undefined) {
    if (!isRecord(settingsValue)) fail('counter cash settings must be an object');
    counterCashSettings = {};
    for (const [counterId, entry] of Object.entries(settingsValue)) {
      if (!isRecord(entry)) fail(`counter cash settings for ${counterId} must be an object`);
      const capacityPence = entry['capacityPence'];
      const floatPence = entry['floatPence'];
      if (
        typeof capacityPence !== 'number' ||
        !Number.isSafeInteger(capacityPence) ||
        capacityPence < 0 ||
        typeof floatPence !== 'number' ||
        !Number.isSafeInteger(floatPence) ||
        floatPence < 0
      ) {
        fail(`counter cash settings for ${counterId} must be non-negative safe integers`);
      }
      counterCashSettings[counterId] = { capacityPence, floatPence };
    }
  }
  return {
    plotId,
    opened,
    grid: { width: gridWidth, height: gridHeight, tiles },
    items,
    staff,
    customers,
    layoutRevision,
    pendingCashOrderPence,
    rushDelivery,
    ...(pendingCashCollectionValue !== undefined
      ? { pendingCashCollectionPence: pendingCashCollectionValue }
      : {}),
    ...(counterCashSettings !== undefined ? { counterCashSettings } : {}),
    cashPolicy: {
      enabled: cashPolicyEnabled,
      auto: cashPolicyAuto,
      minVaultPence: cashPolicyMin,
      maxVaultPence: cashPolicyMax,
    },
    withdrawnTodayPence: withdrawnTodayValue,
    withdrawnHistoryPence,
    noticeThreshold: {
      enabled: noticeRecord['enabled'],
      auto: noticeRecord['auto'],
      thresholdPence: noticeRecord['thresholdPence'],
    },
    withdrawalBookings,
    highestItemNumber,
    highestStaffNumber,
    highestCustomerNumber,
    highestQueueOrdinal,
  };
}

function normalizeWorld(value: unknown): World {
  if (!isRecord(value)) {
    fail('world must be an object');
  }

  const seed = requireSafeInteger(value['seed'], 'world seed', Number.MIN_SAFE_INTEGER);
  const regulatorEnabled = value['regulatorEnabled'];
  if (typeof regulatorEnabled !== 'boolean') fail('world regulatorEnabled must be a boolean');
  const tick = requireSafeInteger(value['tick'], 'world tick');

  if (!isRecord(value['prng'])) {
    fail('world prng must be an object');
  }

  const prngState = requireSafeInteger(value['prng']['state'], 'world prng state', 1);
  if (prngState > 0xffffffff) {
    fail('world prng state must fit in an unsigned 32-bit integer');
  }
  if (!isRecord(value['creditPrng'])) {
    fail('world credit prng must be an object');
  }
  const creditPrngState = requireSafeInteger(
    value['creditPrng']['state'],
    'world credit prng state',
    1,
  );
  if (creditPrngState > 0xffffffff) {
    fail('world credit prng state must fit in an unsigned 32-bit integer');
  }
  if (!isRecord(value['lenderChoicePrng'])) {
    fail('world lender choice prng must be an object');
  }
  const lenderChoicePrngState = requireSafeInteger(
    value['lenderChoicePrng']['state'],
    'world lender choice prng state',
    1,
  );
  if (lenderChoicePrngState > 0xffffffff) {
    fail('world lender choice prng state must fit in an unsigned 32-bit integer');
  }
  if (!isRecord(value['livelihoodPrng'])) {
    fail('world livelihood prng must be an object');
  }
  const livelihoodPrngState = requireSafeInteger(
    value['livelihoodPrng']['state'],
    'world livelihood prng state',
    1,
  );
  if (livelihoodPrngState > 0xffffffff) {
    fail('world livelihood prng state must fit in an unsigned 32-bit integer');
  }

  if (!Array.isArray(value['branches']) || value['branches'].length < 1) {
    fail('world branches must be a non-empty array');
  }
  const branchIds = new Set<string>();
  const normalizedBranches = value['branches'].map(
    (
      branchValue,
      branchIndex,
    ): NormalizedBranchData & {
      id: string;
    } => {
      if (!isRecord(branchValue)) fail(`branch ${branchIndex} must be an object`);
      const id = requireString(branchValue['id'], `branch ${branchIndex} id`);
      if (branchIds.has(id)) fail(`duplicate branch id: ${id}`);
      branchIds.add(id);
      return { id, ...normalizeBranch(branchValue, tick) };
    },
  );

  const allItems = normalizedBranches.flatMap((branch) => branch.items);
  const allStaff = normalizedBranches.flatMap((branch) => branch.staff);
  const allCustomers = normalizedBranches.flatMap((branch) => branch.customers);
  for (const [kind, values] of [
    ['item', allItems],
    ['staff', allStaff],
    ['customer', allCustomers],
  ] as const) {
    const seen = new Set<string>();
    for (const entry of values) {
      if (seen.has(entry.id)) fail(`duplicate ${kind} id: ${entry.id}`);
      seen.add(entry.id);
    }
  }
  const queueOrdinals = new Set<number>();
  for (const customer of allCustomers) {
    if (customer.queueOrdinal === null) continue;
    if (queueOrdinals.has(customer.queueOrdinal)) {
      fail(`duplicate customer queue ordinal: ${customer.queueOrdinal}`);
    }
    queueOrdinals.add(customer.queueOrdinal);
  }
  const highestItemNumber = Math.max(
    0,
    ...normalizedBranches.map((branch) => branch.highestItemNumber),
  );
  const highestStaffNumber = Math.max(
    0,
    ...normalizedBranches.map((branch) => branch.highestStaffNumber),
  );
  const highestCustomerNumber = Math.max(
    0,
    ...normalizedBranches.map((branch) => branch.highestCustomerNumber),
  );
  const highestQueueOrdinal = Math.max(
    0,
    ...normalizedBranches.map((branch) => branch.highestQueueOrdinal),
  );
  const nextStaffNumber = requireSafeInteger(value['nextStaffNumber'], 'next staff number', 1);
  if (nextStaffNumber <= highestStaffNumber)
    fail('next staff number must be greater than every stored staff number');
  const nextItemNumber = requireSafeInteger(value['nextItemNumber'], 'next item number', 1);
  if (nextItemNumber <= highestItemNumber)
    fail('next item number must be greater than every stored item number');

  const nextCustomerNumber = requireSafeInteger(
    value['nextCustomerNumber'],
    'next customer number',
    1,
  );
  if (nextCustomerNumber <= highestCustomerNumber)
    fail('next customer number must be greater than every stored customer number');
  const nextCustomerQueueNumber = requireSafeInteger(
    value['nextCustomerQueueNumber'],
    'next customer queue number',
    1,
  );
  if (nextCustomerQueueNumber <= highestQueueOrdinal) {
    fail('next customer queue number must be greater than every stored queue ordinal');
  }
  const figures = (field: string): CustomerDailyFigures => {
    const source = value[field];
    if (!isRecord(source)) fail(`${field} must be an object`);
    for (const key of [
      'arrived',
      'served',
      'gaveUp',
      'unservedAtClosing',
      'turnedAway',
      'totalWaitMinutes',
      'accountsOpened',
      'accountsClosed',
      'accountsLost',
      'withdrawalsRefused',
      'withdrawalsServed',
      'withdrawalsBooked',
      'withdrawalsLimited',
    ] as const)
      requireSafeInteger(source[key], `${field} ${key}`);
    if (
      typeof source['averageWaitMinutes'] !== 'number' ||
      !Number.isFinite(source['averageWaitMinutes']) ||
      source['averageWaitMinutes'] < 0
    )
      fail(`${field} average wait must be a non-negative finite number`);
    return {
      arrived: source['arrived'] as number,
      served: source['served'] as number,
      gaveUp: source['gaveUp'] as number,
      unservedAtClosing: source['unservedAtClosing'] as number,
      turnedAway: source['turnedAway'] as number,
      totalWaitMinutes: source['totalWaitMinutes'] as number,
      averageWaitMinutes: source['averageWaitMinutes'],
      accountsOpened: source['accountsOpened'] as number,
      accountsClosed: source['accountsClosed'] as number,
      accountsLost: source['accountsLost'] as number,
      paidIn: requireNonNegativeMoney(source['paidIn'], `${field} paid in`),
      withdrawn: requireNonNegativeMoney(source['withdrawn'], `${field} withdrawn`),
      withdrawalsRefused: source['withdrawalsRefused'] as number,
      withdrawalsServed: source['withdrawalsServed'] as number,
      withdrawalsBooked: source['withdrawalsBooked'] as number,
      withdrawalsLimited: source['withdrawalsLimited'] as number,
      interestPaid: requireNonNegativeMoney(source['interestPaid'], `${field} interest paid`),
      interestEarned: requireNonNegativeMoney(source['interestEarned'], `${field} interest earned`),
      feesCollected: requireNonNegativeMoney(source['feesCollected'], `${field} fees collected`),
    };
  };
  const customerFiguresToday = figures('customerFiguresToday');
  const customerFiguresYesterday = figures('customerFiguresYesterday');

  const loanFigures = (field: string): World['loanFiguresToday'] => {
    const source = value[field];
    if (!isRecord(source)) fail(`${field} must be an object`);
    for (const key of [
      'arrived',
      'interviewed',
      'gaveUp',
      'turnedAway',
      'unservedAtClosing',
    ] as const) {
      requireSafeInteger(source[key], `${field} ${key}`);
    }
    return {
      arrived: source['arrived'] as number,
      interviewed: source['interviewed'] as number,
      gaveUp: source['gaveUp'] as number,
      turnedAway: source['turnedAway'] as number,
      unservedAtClosing: source['unservedAtClosing'] as number,
    };
  };
  const loanFiguresToday = loanFigures('loanFiguresToday');
  const loanFiguresYesterday = loanFigures('loanFiguresYesterday');

  if (!isRecord(value['ledger'])) {
    fail('world ledger must be an object');
  }

  if (!isRecord(value['ledger']['accounts']) || !isRecord(value['ledger']['balances'])) {
    fail('ledger accounts and balances must be objects');
  }

  const accountEntries = Object.entries(value['ledger']['accounts']).map(([accountId, account]) => {
    if (!isRecord(account) || typeof account['type'] !== 'string') {
      fail(`ledger account ${accountId} must have a type`);
    }

    if (!ACCOUNT_TYPES.has(account['type'] as AccountType)) {
      fail(`ledger account ${accountId} has an unknown type`);
    }

    return [accountId, { type: account['type'] as AccountType }] as const;
  });

  const balanceEntries = Object.entries(value['ledger']['balances']).map(([accountId, balance]) => {
    if (!isMoneyValue(balance)) {
      fail(`ledger balance ${accountId} must be a safe integer number of pence`);
    }

    return [accountId, balance] as const;
  });

  const accountIds = new Set(accountEntries.map(([accountId]) => accountId));
  const balanceIds = new Set(balanceEntries.map(([accountId]) => accountId));
  if (accountIds.size !== balanceIds.size || ![...accountIds].every((id) => balanceIds.has(id))) {
    fail('ledger accounts and balances must have the same account ids');
  }

  // Missing newly introduced ledger accounts materialize as zero-balance
  // accounts while normalizing current-version data. Dynamic per-branch/per-item
  // accounts are created lazily on posting.
  const initialLedger = createInitialLedger();
  for (const [accountId, account] of Object.entries(initialLedger.accounts)) {
    if (!accountIds.has(accountId)) {
      accountEntries.push([accountId, account]);
      balanceEntries.push([accountId, 0 as Money]);
    }
  }

  const balanceSum = balanceEntries.reduce((total, [, balance]) => total + BigInt(balance), 0n);
  if (balanceSum !== 0n) {
    fail('ledger account balances do not sum to zero');
  }

  // Money figures are validated against the ledger itself: every key must be
  // one of the ledger's income/expense accounts, and the start-of-day balances
  // must cover exactly that set — anything else contradicts the account set
  // the same save carries, so the save is corrupt rather than merely old.
  const ledgerForTypes = {
    accounts: Object.fromEntries(accountEntries),
    balances: Object.fromEntries(balanceEntries),
    transactions: [],
    nextTransactionNumber: 1,
  };
  const incomeExpenseIds = new Set(incomeExpenseAccountIds(ledgerForTypes));
  const movementsRecord = (
    source: unknown,
    field: string,
    allowEmpty: boolean,
  ): Record<string, Money> => {
    if (!isRecord(source)) fail(`${field} must be an object`);
    const movements: Record<string, Money> = {};
    for (const [accountId, amount] of Object.entries(source)) {
      if (!incomeExpenseIds.has(accountId)) {
        fail(`${field} key ${accountId} is not an income or expense account`);
      }
      if (!isMoneyValue(amount)) {
        fail(`${field} ${accountId} must be a safe integer number of pence`);
      }
      movements[accountId] = amount;
    }
    if (!allowEmpty || Object.keys(movements).length > 0) {
      for (const accountId of incomeExpenseIds) {
        if (!(accountId in movements)) {
          fail(`${field} is missing income/expense account ${accountId}`);
        }
      }
    }
    return movements;
  };
  const moneyFiguresValue = value['moneyFigures'];
  if (!isRecord(moneyFiguresValue)) {
    fail('moneyFigures must be an object');
  }
  const startOfTodayBalances = movementsRecord(
    moneyFiguresValue['startOfTodayBalances'],
    'moneyFigures startOfTodayBalances',
    false,
  );
  const yesterdayMovements = movementsRecord(
    moneyFiguresValue['yesterdayMovements'],
    'moneyFigures yesterdayMovements',
    true,
  );
  if (!Array.isArray(moneyFiguresValue['recentDays'])) {
    fail('moneyFigures recentDays must be an array');
  }
  if (moneyFiguresValue['recentDays'].length > MONEY_FIGURES_HISTORY_DAYS) {
    fail('moneyFigures recentDays exceeds its history cap');
  }
  let previousMoneyDay = 0;
  const recentDays = moneyFiguresValue['recentDays'].map(
    (entry: unknown, index: number): World['moneyFigures']['recentDays'][number] => {
      if (!isRecord(entry)) fail(`moneyFigures recentDays ${index} must be an object`);
      const day = requireSafeInteger(entry['day'], `moneyFigures recentDays ${index} day`, 1);
      if (day <= previousMoneyDay) {
        fail('moneyFigures recentDays days must be strictly increasing');
      }
      previousMoneyDay = day;
      return {
        day,
        movements: movementsRecord(
          entry['movements'],
          `moneyFigures recentDays ${index} movements`,
          false,
        ),
      };
    },
  );
  const moneyFigures: World['moneyFigures'] = {
    startOfTodayBalances,
    yesterdayMovements,
    recentDays,
  };

  if (!Array.isArray(value['ledger']['transactions'])) {
    fail('ledger transactions must be an array');
  }

  if (value['ledger']['transactions'].length > LEDGER_TRANSACTION_HISTORY_LIMIT) {
    fail('ledger transaction history exceeds its cap');
  }

  const transactionIds = new Set<string>();
  let highestTransactionNumber = 0;
  const transactions = value['ledger']['transactions'].map((transaction): LedgerTransaction => {
    if (!isRecord(transaction)) {
      fail('ledger transaction must be an object');
    }

    const id = requireString(transaction['id'], 'transaction id');
    const transactionNumber = parseTransactionNumber(id);
    highestTransactionNumber = Math.max(highestTransactionNumber, transactionNumber);

    if (transactionIds.has(id)) {
      fail(`duplicate transaction id: ${id}`);
    }
    transactionIds.add(id);

    const transactionTick = requireSafeInteger(transaction['tick'], 'transaction tick');
    if (transactionTick > tick) {
      fail('transaction tick must not be after the world tick');
    }

    const description = requireString(transaction['description'], 'transaction description');
    const entries = normalizeEntries(transaction['entries']);

    for (const entry of entries) {
      if (!accountIds.has(entry['accountId'])) {
        fail(`transaction references unknown account: ${entry['accountId']}`);
      }
    }

    return { id, tick: transactionTick, description, entries };
  });

  const nextTransactionNumber = requireSafeInteger(
    value['ledger']['nextTransactionNumber'],
    'next transaction number',
    1,
  );
  if (nextTransactionNumber <= highestTransactionNumber) {
    fail('next transaction number must be greater than every stored transaction number');
  }

  const branchCashAccountIds = new Set(
    normalizedBranches.map((branch) => vaultCashAccountId(branch)),
  );
  for (const branch of normalizedBranches) {
    const accountId = vaultCashAccountId(branch);
    const balance = balanceEntries.find(([candidateId]) => candidateId === accountId)?.[1];
    const account = accountEntries.find(([candidateId]) => candidateId === accountId)?.[1];
    if (balance === undefined || account?.type !== 'asset' || balance < 0) {
      fail(`vault cash account for ${branch.id} must exist as a non-negative asset`);
    }
    if (balance > getBranchVaultCashCapacity(branch)) {
      fail(`vault cash for ${branch.id} exceeds that branch's capacity`);
    }
  }
  const deskAccountPattern = /^cash-desk-item-\d+$/;
  const carriedAccountPattern = /^cash-carried-staff-\d+$/;
  for (const accountId of accountIds) {
    const isDynamicCash =
      deskAccountPattern.test(accountId) || carriedAccountPattern.test(accountId);
    if (isDynamicCash) {
      // Desk drawers and cash-in-transit are legitimate cash accounts created
      // lazily by the teller cash logistics. They must be non-negative assets
      // like any other cash account.
      const balance = balanceEntries.find(([candidateId]) => candidateId === accountId)?.[1];
      const account = accountEntries.find(([candidateId]) => candidateId === accountId)?.[1];
      if (balance === undefined || account?.type !== 'asset' || balance < 0) {
        fail(`dynamic cash account ${accountId} must exist as a non-negative asset`);
      }
      continue;
    }
    if (
      accountId === 'cash' ||
      (accountId.startsWith('cash-') && !branchCashAccountIds.has(accountId))
    ) {
      fail(`unexpected vault cash account: ${accountId}`);
    }
  }

  const premisesBalance = balanceEntries.find(
    ([accountId]) => accountId === ACCOUNT_IDS.premises,
  )?.[1];
  if (premisesBalance === undefined) {
    fail('premises balance must exist');
  }
  const tileBookSum = normalizedBranches.reduce(
    (total, branch) =>
      total +
      branch.grid.tiles.reduce((branchTotal, tile) => branchTotal + BigInt(tile.bookValue), 0n),
    0n,
  );
  if (BigInt(premisesBalance) !== tileBookSum) {
    fail('premises balance does not equal the sum of tile book values');
  }

  const equipmentBalance = balanceEntries.find(
    ([accountId]) => accountId === ACCOUNT_IDS.equipment,
  )?.[1];
  if (equipmentBalance === undefined) {
    fail('equipment balance must exist');
  }
  const itemBookSum = allItems.reduce((total, item) => total + BigInt(item.bookValue), 0n);
  if (BigInt(equipmentBalance) !== itemBookSum) {
    fail('equipment balance does not equal the sum of item book values');
  }

  const invalid = (): never => fail('world state is invalid');
  const savingsRateBps = value['savingsRateBps'];
  if (
    !Number.isSafeInteger(savingsRateBps) ||
    (savingsRateBps as number) < 0 ||
    (savingsRateBps as number) > MAX_SAVINGS_RATE_BPS ||
    (savingsRateBps as number) % SAVINGS_RATE_STEP_BPS !== 0
  ) {
    invalid();
  }
  const savingsAccountLimit = value['savingsAccountLimit'];
  if (
    savingsAccountLimit !== null &&
    (!Number.isSafeInteger(savingsAccountLimit) || (savingsAccountLimit as number) < 0)
  ) {
    invalid();
  }
  const servicesValue = value['services'];
  if (!isRecord(servicesValue)) invalid();
  const serviceRecord = servicesValue as Record<string, unknown>;
  for (const service of ['savings', 'current', 'personal-loans'] as const) {
    if (typeof serviceRecord[service] !== 'boolean') invalid();
  }
  const services: Record<ServiceId, boolean> = {
    savings: serviceRecord['savings'] as boolean,
    current: serviceRecord['current'] as boolean,
    'personal-loans': serviceRecord['personal-loans'] as boolean,
  };
  const weatherValue = value['weather'];
  if (!isRecord(weatherValue)) invalid();
  const weatherRecord = weatherValue as Record<string, unknown>;
  for (const key of ['today', 'tomorrow'] as const) {
    if (weatherRecord[key] !== 'fine' && weatherRecord[key] !== 'bad') invalid();
  }
  const weather = {
    today: weatherRecord['today'] as 'fine' | 'bad',
    tomorrow: weatherRecord['tomorrow'] as 'fine' | 'bad',
  };
  const localEconomyValue = value['localEconomy'];
  if (!isRecord(localEconomyValue)) invalid();
  const localEconomyRecord = localEconomyValue as Record<string, unknown>;
  const condition = localEconomyRecord['condition'];
  if (
    condition !== 'strong' &&
    condition !== 'steady' &&
    condition !== 'soft' &&
    condition !== 'slump'
  ) {
    invalid();
  }
  if (!isRecord(localEconomyRecord['prng'])) invalid();
  const localEconomyPrngState = requireSafeInteger(
    (localEconomyRecord['prng'] as Record<string, unknown>)['state'],
    'local economy prng state',
    1,
  );
  if (localEconomyPrngState > 0xffffffff) invalid();
  const localEconomy: World['localEconomy'] = {
    condition: condition as World['localEconomy']['condition'],
    prng: { state: localEconomyPrngState },
  };
  const currentAccountFeePence = value['currentAccountFeePence'];
  if (
    !isMoneyValue(currentAccountFeePence) ||
    currentAccountFeePence < 0 ||
    currentAccountFeePence > MAX_CURRENT_ACCOUNT_FEE_PENCE ||
    currentAccountFeePence % CURRENT_ACCOUNT_FEE_STEP_PENCE !== 0
  ) {
    invalid();
  }
  if (!Array.isArray(value['savingsAccounts'])) invalid();
  const savingsAccountIds = new Set<string>();
  let highestSavingsAccountNumber = 0;
  const savingsAccounts = (value['savingsAccounts'] as unknown[]).map((account) => {
    if (!isRecord(account) || typeof account['id'] !== 'string') invalid();
    const record = account as {
      id: string;
      product: unknown;
      openedDay: unknown;
      residentId: unknown;
      person: unknown;
      mood: unknown;
      balance: unknown;
      interestRemainder: unknown;
      leaving: unknown;
      cashPaidTodayPence: unknown;
      lastPartMoveDay: unknown;
    };
    const match = /^account-([1-9]\d*)$/.exec(record.id);
    if (match === null || savingsAccountIds.has(record.id)) invalid();
    savingsAccountIds.add(record.id);
    highestSavingsAccountNumber = Math.max(
      highestSavingsAccountNumber,
      Number((match as RegExpExecArray)[1]),
    );
    if (record.product !== 'savings' && record.product !== 'current') invalid();
    if (
      !Number.isSafeInteger(record.openedDay) ||
      (record.openedDay as number) < 1 ||
      (record.openedDay as number) > worldTimeAtTick(tick).day
    ) {
      invalid();
    }
    if (!isMoneyValue(record.balance) || record.balance < 0) invalid();
    if (typeof record.leaving !== 'boolean') invalid();
    if (typeof record.residentId !== 'string' || !record.residentId.startsWith('resident-')) {
      invalid();
    }
    const person = requirePerson(record.person, `account ${record.id} person`);
    if (
      !Number.isSafeInteger(record.mood) ||
      (record.mood as number) < 0 ||
      (record.mood as number) > 100
    ) {
      invalid();
    }
    if (
      !Number.isSafeInteger(record.interestRemainder) ||
      (record.interestRemainder as number) < 0 ||
      (record.interestRemainder as number) >= 10_000 * interestYearDays()
    ) {
      invalid();
    }
    if (record.product === 'current' && record.interestRemainder !== 0) invalid();
    if (
      !Number.isSafeInteger(record.cashPaidTodayPence) ||
      (record.cashPaidTodayPence as number) < 0
    ) {
      invalid();
    }
    if (
      record.lastPartMoveDay !== null &&
      (!Number.isSafeInteger(record.lastPartMoveDay) || (record.lastPartMoveDay as number) < 0)
    ) {
      invalid();
    }
    return {
      id: record.id,
      product: record.product as DepositProduct,
      openedDay: record.openedDay as number,
      residentId: record.residentId as string,
      person,
      mood: record.mood as number,
      balance: record.balance as World['savingsAccounts'][number]['balance'],
      interestRemainder: record.interestRemainder as number,
      leaving: record.leaving as boolean,
      cashPaidTodayPence: record.cashPaidTodayPence as number,
      lastPartMoveDay: (record.lastPartMoveDay as number | null) ?? null,
    };
  });
  const nextSavingsAccountNumber = value['nextSavingsAccountNumber'];
  if (
    !Number.isSafeInteger(nextSavingsAccountNumber) ||
    (nextSavingsAccountNumber as number) <= highestSavingsAccountNumber
  ) {
    invalid();
  }

  const dailyCashLimitValue = value['dailyCashLimit'];
  if (
    typeof dailyCashLimitValue !== 'object' ||
    dailyCashLimitValue === null ||
    typeof (dailyCashLimitValue as { enabled?: unknown }).enabled !== 'boolean' ||
    !isMoneyValue((dailyCashLimitValue as { limitPence?: unknown }).limitPence)
  ) {
    invalid();
  }
  const dailyCashLimit = {
    enabled: (dailyCashLimitValue as { enabled: boolean }).enabled,
    limitPence: toMoney((dailyCashLimitValue as { limitPence: number }).limitPence),
  };

  const nextWithdrawalBookingNumber = value['nextWithdrawalBookingNumber'];
  if (
    !Number.isSafeInteger(nextWithdrawalBookingNumber) ||
    (nextWithdrawalBookingNumber as number) < 1
  ) {
    invalid();
  }
  // The in-tick event buffer is transient and always empty between steps;
  // accept an absent or empty array, reject anything else.
  if (
    value['pendingSimEvents'] !== undefined &&
    (!Array.isArray(value['pendingSimEvents']) || value['pendingSimEvents'].length !== 0)
  ) {
    invalid();
  }
  const townValue = value['town'];
  if (!isRecord(townValue)) invalid();
  const townRecord = townValue as Record<string, unknown>;
  if (townRecord['id'] !== 'ashcombe') invalid();
  if (townRecord['name'] !== 'Ashcombe') invalid();
  if (!Array.isArray(townRecord['residents'])) invalid();
  const residents = (townRecord['residents'] as unknown[]).map((residentValue, residentIndex) =>
    requireResident(residentValue, residentIndex),
  );
  // The register invariants: ids are unique, names are unique — the whole
  // point of the register is that two people never share one — and the
  // population figure is exactly the register's length.
  const residentIds = new Set<string>();
  const residentNames = new Set<string>();
  for (const resident of residents) {
    if (residentIds.has(resident.id)) invalid();
    residentIds.add(resident.id);
    if (residentNames.has(resident.person.name)) invalid();
    residentNames.add(resident.person.name);
  }
  if (townRecord['population'] !== residents.length) invalid();
  // The borrower-flag mirror is derived state, but it is validated rather
  // than trusted: it must be exactly the ascending positions of the flagged
  // residents, or the demand loop would draw over a different sequence.
  if (!Array.isArray(townRecord['borrowerFlaggedPositions'])) invalid();
  const expectedPositions = residents.flatMap((resident, index) =>
    resident.wouldEverBorrow ? [index] : [],
  );
  const mirrorPositions = townRecord['borrowerFlaggedPositions'] as unknown[];
  if (mirrorPositions.length !== expectedPositions.length) invalid();
  for (let index = 0; index < mirrorPositions.length; index += 1) {
    if (mirrorPositions[index] !== expectedPositions[index]) invalid();
  }
  if (townRecord['rivalName'] !== 'Castlegate Building Society') invalid();
  if (
    !Number.isSafeInteger(townRecord['rivalSavingsRateBps']) ||
    (townRecord['rivalSavingsRateBps'] as number) < RIVAL_RULES.savingsMinBps ||
    (townRecord['rivalSavingsRateBps'] as number) > RIVAL_RULES.savingsMaxBps
  ) {
    invalid();
  }
  if (
    !Number.isSafeInteger(townRecord['rivalCurrentAccountFeePence']) ||
    (townRecord['rivalCurrentAccountFeePence'] as number) < RIVAL_RULES.feeMinPence ||
    (townRecord['rivalCurrentAccountFeePence'] as number) > RIVAL_RULES.feeMaxPence
  ) {
    invalid();
  }
  const rivalLoanRatesValue = townRecord['rivalLoanRatesBps'];
  if (!isRecord(rivalLoanRatesValue)) invalid();
  const rivalLoanRatesRecord = rivalLoanRatesValue as Record<string, unknown>;
  const rivalLoanTerms = TOWN_RIVALS.ashcombe;
  if (
    !Number.isSafeInteger(rivalLoanRatesRecord['low']) ||
    (rivalLoanRatesRecord['low'] as number) < rivalLoanTerms.loanLowMinBps ||
    (rivalLoanRatesRecord['low'] as number) > rivalLoanTerms.loanLowMaxBps
  ) {
    invalid();
  }
  if (
    !Number.isSafeInteger(rivalLoanRatesRecord['medium']) ||
    (rivalLoanRatesRecord['medium'] as number) < rivalLoanTerms.loanMediumMinBps ||
    (rivalLoanRatesRecord['medium'] as number) > rivalLoanTerms.loanMediumMaxBps
  ) {
    invalid();
  }
  const trust = townRecord['trust'];
  if (!Number.isSafeInteger(trust) || (trust as number) < 0 || (trust as number) > 100) invalid();
  if (!Array.isArray(townRecord['serviceHistory']) || townRecord['serviceHistory'].length > 3) {
    invalid();
  }
  function normalizeMovementTally(value: unknown): {
    opened: number;
    closed: number;
    paidInPence: number;
    withdrawnPence: number;
    closedPence: number;
  } {
    if (!isRecord(value)) invalid();
    const record = value as Record<string, unknown>;
    for (const key of ['opened', 'closed', 'paidInPence', 'withdrawnPence', 'closedPence']) {
      if (!Number.isSafeInteger(record[key]) || (record[key] as number) < 0) invalid();
    }
    return {
      opened: record['opened'] as number,
      closed: record['closed'] as number,
      paidInPence: record['paidInPence'] as number,
      withdrawnPence: record['withdrawnPence'] as number,
      closedPence: record['closedPence'] as number,
    };
  }

  function normalizeDepositMovementHistory(
    value: unknown,
  ): World['town']['depositMovementHistory'] {
    if (!Array.isArray(value) || value.length > 14) invalid();
    return (value as unknown[]).map((entry) => {
      if (!isRecord(entry)) invalid();
      const record = entry as Record<string, unknown>;
      if (record['product'] !== 'savings' && record['product'] !== 'current') invalid();
      if (!Number.isSafeInteger(record['day']) || (record['day'] as number) < 0) invalid();
      const tally = normalizeMovementTally(entry);
      return {
        day: record['day'] as number,
        product: record['product'] as 'savings' | 'current',
        ...tally,
      };
    });
  }

  function normalizeDepositMovementToday(value: unknown): World['town']['depositMovementToday'] {
    if (!isRecord(value)) invalid();
    const record = value as Record<string, unknown>;
    return {
      savings: normalizeMovementTally(record['savings']),
      current: normalizeMovementTally(record['current']),
    };
  }

  const serviceHistory = (townRecord['serviceHistory'] as unknown[]).map(
    (day): TownServiceHistoryDay => {
      if (!isRecord(day)) invalid();
      const dayRecord = day as Record<string, unknown>;
      for (const key of [
        'served',
        'gaveUp',
        'turnedAway',
        'unservedAtClosing',
        'totalWaitMinutes',
      ] as const) {
        if (!Number.isSafeInteger(dayRecord[key]) || (dayRecord[key] as number) < 0) invalid();
      }
      return {
        served: dayRecord['served'] as number,
        gaveUp: dayRecord['gaveUp'] as number,
        turnedAway: dayRecord['turnedAway'] as number,
        unservedAtClosing: dayRecord['unservedAtClosing'] as number,
        totalWaitMinutes: dayRecord['totalWaitMinutes'] as number,
      };
    },
  );
  if (!Array.isArray(townRecord['pendingVisits'])) invalid();
  const pendingLeaverIds = new Set<string>();
  const pendingVisits = (townRecord['pendingVisits'] as unknown[]).map(
    (visit): PendingTownVisit => {
      if (!isRecord(visit)) invalid();
      const visitRecord = visit as Record<string, unknown>;
      const kind = visitRecord['kind'];
      if (
        kind !== 'joiner' &&
        kind !== 'leaver' &&
        kind !== 'collection' &&
        kind !== 'part-move' &&
        kind !== 'cash-draw' &&
        kind !== 'cash-payin' &&
        kind !== 'savings-withdrawal' &&
        kind !== 'saving-payin' &&
        kind !== 'drop-in' &&
        kind !== 'balance-check'
      )
        invalid();
      const product = visitRecord['product'];
      if (product !== 'savings' && product !== 'current') invalid();
      const accountId = visitRecord['accountId'];
      const minute = visitRecord['minute'];
      if (
        !Number.isSafeInteger(minute) ||
        (minute as number) < CUSTOMER_ARRIVAL_START_MINUTE ||
        (minute as number) >= CUSTOMER_ARRIVAL_END_MINUTE
      ) {
        invalid();
      }
      const person = requirePerson(visitRecord['person'], 'pending visit person');
      const visitResidentId = visitRecord['residentId'];
      if (typeof visitResidentId !== 'string' || !residentIds.has(visitResidentId)) invalid();
      const visitResident = residents.find((candidate) => candidate.id === visitResidentId);
      if (
        visitResident === undefined ||
        visitResident.person.name !== person.name ||
        visitResident.person.personality !== person.personality
      ) {
        invalid();
      }
      if (kind === 'joiner') {
        if (accountId !== null) invalid();
      } else if (kind === 'leaver') {
        if (typeof accountId !== 'string' || pendingLeaverIds.has(accountId)) invalid();
        const account = savingsAccounts.find((candidate) => candidate.id === accountId);
        if (
          account === undefined ||
          !account.leaving ||
          account.product !== product ||
          account.residentId !== visitResidentId
        ) {
          invalid();
        }
        pendingLeaverIds.add(accountId as string);
      } else if (kind === 'collection') {
        // collection: a booked withdrawal come due. The account must exist,
        // belong to this resident and match the product — it need not be
        // leaving, since holders collect without closing. The booking itself
        // is validated in the branch state; the visit only outlives it by
        // minutes, so no stricter cross-check belongs here.
        if (typeof accountId !== 'string') invalid();
        const account = savingsAccounts.find((candidate) => candidate.id === accountId);
        if (
          account === undefined ||
          account.product !== product ||
          account.residentId !== visitResidentId
        ) {
          invalid();
        }
      } else if (kind === 'part-move') {
        // part-move: the account must exist as a savings account belonging to
        // this resident, not already leaving, and the amount must be positive
        // and within the balance.
        if (typeof accountId !== 'string') invalid();
        const account = savingsAccounts.find((candidate) => candidate.id === accountId);
        const amountPence = visitRecord['amountPence'];
        if (
          account === undefined ||
          account.product !== 'savings' ||
          product !== 'savings' ||
          account.leaving ||
          account.residentId !== visitResidentId ||
          !Number.isSafeInteger(amountPence) ||
          (amountPence as number) <= 0 ||
          (amountPence as number) > account.balance
        ) {
          invalid();
        }
      } else {
        // The three money visits: an account of the right product belonging to
        // this resident, not already leaving, with a positive amount. Cash is
        // drawn from or paid into the current account; the big withdrawal is
        // savings-only.
        if (typeof accountId !== 'string') invalid();
        const account = savingsAccounts.find((candidate) => candidate.id === accountId);
        const amountPence = visitRecord['amountPence'];
        const expectedProduct =
          kind === 'cash-draw' || kind === 'cash-payin' ? 'current' : 'savings';
        if (
          account === undefined ||
          account.product !== expectedProduct ||
          product !== expectedProduct ||
          account.leaving ||
          account.residentId !== visitResidentId ||
          (kind === 'balance-check'
            ? amountPence !== undefined
            : !Number.isSafeInteger(amountPence) || (amountPence as number) <= 0)
        ) {
          invalid();
        }
      }
      return {
        kind: kind as
          | 'joiner'
          | 'leaver'
          | 'collection'
          | 'part-move'
          | 'cash-draw'
          | 'cash-payin'
          | 'savings-withdrawal'
          | 'saving-payin'
          | 'drop-in'
          | 'balance-check',
        product: product as DepositProduct,
        accountId: accountId as string | null,
        residentId: visitResidentId as string,
        person,
        minute: minute as number,
        ...(kind === 'part-move' ||
        kind === 'cash-draw' ||
        kind === 'cash-payin' ||
        kind === 'savings-withdrawal' ||
        kind === 'saving-payin' ||
        kind === 'drop-in'
          ? { amountPence: visitRecord['amountPence'] as number }
          : {}),
      };
    },
  );
  for (const key of ['lastNightJoiners', 'lastNightLeavers'] as const) {
    if (!Number.isSafeInteger(townRecord[key]) || (townRecord[key] as number) < 0) invalid();
  }
  const productTotals = (field: string): Record<DepositProduct, number> => {
    const source = townRecord[field];
    if (!isRecord(source)) invalid();
    const totals = source as Record<string, unknown>;
    for (const product of ['savings', 'current'] as const) {
      if (!Number.isSafeInteger(totals[product]) || (totals[product] as number) < 0) invalid();
    }
    return { savings: totals['savings'] as number, current: totals['current'] as number };
  };
  const lastNightJoinersByProduct = productTotals('lastNightJoinersByProduct');
  const lastNightLeaversByProduct = productTotals('lastNightLeaversByProduct');
  if (
    townRecord['lastNightJoiners'] !==
      lastNightJoinersByProduct.savings + lastNightJoinersByProduct.current ||
    townRecord['lastNightLeavers'] !==
      lastNightLeaversByProduct.savings + lastNightLeaversByProduct.current
  ) {
    invalid();
  }
  if (
    townRecord['lastRefusalDay'] !== null &&
    (!Number.isSafeInteger(townRecord['lastRefusalDay']) ||
      (townRecord['lastRefusalDay'] as number) < 0)
  ) {
    invalid();
  }
  // Castlegate's machinery: the dedicated stream, any running offer, and the
  // season tallies its reviews judge.
  const rivalValue = townRecord['rival'];
  if (!isRecord(rivalValue)) invalid();
  const rivalRecord = rivalValue as Record<string, unknown>;
  if (!isRecord(rivalRecord['prng'])) invalid();
  const rivalPrngState = requireSafeInteger(
    (rivalRecord['prng'] as Record<string, unknown>)['state'],
    'rival prng state',
    1,
  );
  if (rivalPrngState > 0xffffffff) invalid();
  let rivalOffer: RivalOffer | null = null;
  if (rivalRecord['offer'] !== null) {
    if (!isRecord(rivalRecord['offer'])) invalid();
    const offerRecord = rivalRecord['offer'] as Record<string, unknown>;
    const offerStartDay = offerRecord['startDay'];
    const offerEndDay = offerRecord['endDay'];
    const offerRateBps = offerRecord['rateBps'];
    if (!Number.isSafeInteger(offerStartDay) || (offerStartDay as number) < 0) invalid();
    if (!Number.isSafeInteger(offerEndDay) || (offerEndDay as number) < 0) invalid();
    if ((offerEndDay as number) <= (offerStartDay as number)) invalid();
    if (
      !Number.isSafeInteger(offerRateBps) ||
      (offerRateBps as number) < RIVAL_RULES.savingsMinBps ||
      (offerRateBps as number) > RIVAL_RULES.savingsMaxBps + RIVAL_RULES.offerPremiumBps
    ) {
      invalid();
    }
    rivalOffer = {
      startDay: offerStartDay as number,
      endDay: offerEndDay as number,
      rateBps: offerRateBps as number,
    };
  }
  const seasonTally = (field: string): { savings: number; current: number } => {
    const source = rivalRecord[field];
    if (!isRecord(source)) invalid();
    const tally = source as Record<string, unknown>;
    for (const product of ['savings', 'current'] as const) {
      if (!Number.isSafeInteger(tally[product]) || (tally[product] as number) < 0) invalid();
    }
    return { savings: tally['savings'] as number, current: tally['current'] as number };
  };
  if (!isRecord(rivalRecord['loanPrng'])) invalid();
  const rivalLoanPrngState = requireSafeInteger(
    (rivalRecord['loanPrng'] as Record<string, unknown>)['state'],
    'rival loan prng state',
    1,
  );
  if (rivalLoanPrngState > 0xffffffff) invalid();
  const rawRivalLoans = rivalRecord['loans'];
  if (!Array.isArray(rawRivalLoans)) invalid();
  const rivalLoans: RivalLoan[] = [];
  for (const loanValue of rawRivalLoans as unknown[]) {
    if (!isRecord(loanValue)) invalid();
    const loanRecord = loanValue as Record<string, unknown>;
    for (const field of ['amount', 'outstanding', 'principalRepaid'] as const) {
      if (!isMoneyValue(loanRecord[field])) invalid();
    }
    for (const field of [
      'rateBps',
      'termDays',
      'approvedDay',
      'troubleDayOfTerm',
      'daysElapsed',
    ] as const) {
      if (!Number.isSafeInteger(loanRecord[field])) invalid();
    }
    if (typeof loanRecord['stressValue'] !== 'number') invalid();
    if (typeof loanRecord['baseDefaultChance'] !== 'number') invalid();
    if (loanRecord['band'] !== 'low' && loanRecord['band'] !== 'medium') invalid();
    if (typeof loanRecord['borrowerId'] !== 'string') invalid();
    if (typeof loanRecord['id'] !== 'string') invalid();
    rivalLoans.push({
      id: loanRecord['id'] as string,
      borrowerId: loanRecord['borrowerId'] as string,
      amount: loanRecord['amount'] as Money,
      outstanding: loanRecord['outstanding'] as Money,
      rateBps: loanRecord['rateBps'] as number,
      termDays: loanRecord['termDays'] as number,
      band: loanRecord['band'] as 'low' | 'medium',
      approvedDay: loanRecord['approvedDay'] as number,
      stressValue: loanRecord['stressValue'] as number,
      troubleDayOfTerm: loanRecord['troubleDayOfTerm'] as number,
      baseDefaultChance: loanRecord['baseDefaultChance'] as number,
      daysElapsed: loanRecord['daysElapsed'] as number,
      principalRepaid: loanRecord['principalRepaid'] as Money,
      ...(loanRecord['termMonths'] !== undefined
        ? {
            termMonths: loanRecord['termMonths'] as number,
            instalmentsPaid: loanRecord['instalmentsPaid'] as number,
            nextInstalmentDay: loanRecord['nextInstalmentDay'] as number,
            unpaidInterestPence: loanRecord['unpaidInterestPence'] as Money,
          }
        : {}),
    });
  }
  const rawRivalApplications = rivalRecord['loanApplications'];
  if (!Array.isArray(rawRivalApplications)) invalid();
  const rivalLoanApplications: RivalLoanApplication[] = [];
  for (const applicationValue of rawRivalApplications as unknown[]) {
    if (!isRecord(applicationValue)) invalid();
    const applicationRecord = applicationValue as Record<string, unknown>;
    for (const field of ['amount', 'requestedAmount'] as const) {
      if (!isMoneyValue(applicationRecord[field])) invalid();
    }
    for (const field of ['day', 'termDays'] as const) {
      if (!Number.isSafeInteger(applicationRecord[field])) invalid();
    }
    const applicationAssessment = applicationRecord['assessment'];
    if (
      applicationAssessment !== 'low' &&
      applicationAssessment !== 'medium' &&
      applicationAssessment !== 'high'
    ) {
      invalid();
    }
    const applicationRate = applicationRecord['rateBps'];
    if (applicationRate !== null && !Number.isSafeInteger(applicationRate)) invalid();
    const applicationResult = applicationRecord['result'];
    if (
      applicationResult !== 'approved' &&
      applicationResult !== 'declined' &&
      applicationResult !== 'declined-terms'
    ) {
      invalid();
    }
    const applicationReason = applicationRecord['reason'];
    if (
      applicationReason !== null &&
      applicationReason !== 'risk' &&
      applicationReason !== 'rate'
    ) {
      invalid();
    }
    if (typeof applicationRecord['borrowerId'] !== 'string') invalid();
    if (typeof applicationRecord['id'] !== 'string') invalid();
    rivalLoanApplications.push({
      id: applicationRecord['id'] as string,
      day: applicationRecord['day'] as number,
      amount: applicationRecord['amount'] as Money,
      requestedAmount: applicationRecord['requestedAmount'] as Money,
      termDays: applicationRecord['termDays'] as number,
      assessment: applicationAssessment as 'low' | 'medium' | 'high',
      rateBps: applicationRate as number | null,
      result: applicationResult as 'approved' | 'declined' | 'declined-terms',
      reason: applicationReason as 'risk' | 'rate' | null,
      borrowerId: applicationRecord['borrowerId'] as string,
    });
  }
  const seasonLendingValue = rivalRecord['seasonLending'];
  if (!isRecord(seasonLendingValue)) invalid();
  const seasonLendingRecord = seasonLendingValue as Record<string, unknown>;
  for (const field of [
    'castlegateCustomersBorrowedFromYou',
    'yourCustomersBorrowedFromCastlegate',
  ] as const) {
    if (
      !Number.isSafeInteger(seasonLendingRecord[field]) ||
      (seasonLendingRecord[field] as number) < 0
    ) {
      invalid();
    }
  }
  const rivalNextLoanNumber = requireSafeInteger(
    rivalRecord['nextLoanNumber'],
    'rival next loan number',
    1,
  );
  const rival: RivalState = {
    prng: { state: rivalPrngState },
    loanPrng: { state: rivalLoanPrngState },
    offer: rivalOffer,
    seasonJoiners: seasonTally('seasonJoiners'),
    seasonLeavers: seasonTally('seasonLeavers'),
    loans: rivalLoans,
    nextLoanNumber: rivalNextLoanNumber,
    loanApplications: rivalLoanApplications,
    seasonLending: {
      castlegateCustomersBorrowedFromYou: seasonLendingRecord[
        'castlegateCustomersBorrowedFromYou'
      ] as number,
      yourCustomersBorrowedFromCastlegate: seasonLendingRecord[
        'yourCustomersBorrowedFromCastlegate'
      ] as number,
    },
  };

  // The town log: newest first, capped, each line carrying the structured
  // fields the season summary counts.
  if (!Array.isArray(townRecord['log']) || townRecord['log'].length > RIVAL_RULES.logKeepLines) {
    invalid();
  }
  const log = (townRecord['log'] as unknown[]).map((entry): TownLogEntry => {
    if (!isRecord(entry)) invalid();
    const record = entry as Record<string, unknown>;
    if (!Number.isSafeInteger(record['day']) || (record['day'] as number) < 0) invalid();
    const kind = record['kind'];
    if (kind !== 'joined' && kind !== 'left' && kind !== 'moved' && kind !== 'castlegate') {
      invalid();
    }
    const product = record['product'];
    if (product !== null && product !== 'savings' && product !== 'current') invalid();
    const personName = record['personName'];
    if (personName !== null && typeof personName !== 'string') invalid();
    const driver = record['driver'];
    if (
      driver !== null &&
      driver !== 'price' &&
      driver !== 'service' &&
      driver !== 'worry' &&
      driver !== 'mood' &&
      driver !== 'trust'
    ) {
      invalid();
    }
    const amountPence = record['amountPence'];
    if (
      amountPence !== null &&
      (!Number.isSafeInteger(amountPence) || (amountPence as number) < 0)
    ) {
      invalid();
    }
    if (typeof record['text'] !== 'string') invalid();
    // Contradiction checks: castlegate lines carry no person or driver, moved
    // lines carry an amount, and person lines carry a product.
    if (kind === 'castlegate' && (personName !== null || driver !== null)) invalid();
    if (kind === 'moved' && (amountPence === null || personName === null)) invalid();
    if ((kind === 'joined' || kind === 'left') && (personName === null || product === null)) {
      invalid();
    }
    return {
      day: record['day'] as number,
      kind: kind as TownLogKind,
      product: product as 'savings' | 'current' | null,
      personName: personName as string | null,
      driver: driver as LogDriver | null,
      amountPence: amountPence as number | null,
      text: record['text'] as string,
    };
  });

  const town: TownState = {
    id: 'ashcombe',
    name: 'Ashcombe',
    population: residents.length,
    residents,
    borrowerFlaggedPositions: residents.flatMap((resident, index) =>
      resident.wouldEverBorrow ? [index] : [],
    ),
    rivalName: 'Castlegate Building Society',
    rivalSavingsRateBps: townRecord['rivalSavingsRateBps'] as number,
    rivalCurrentAccountFeePence: townRecord['rivalCurrentAccountFeePence'] as number,
    rivalLoanRatesBps: {
      low: rivalLoanRatesRecord['low'] as number,
      medium: rivalLoanRatesRecord['medium'] as number,
    },
    rival,
    log,
    trust: trust as number,
    lastRefusalDay: (townRecord['lastRefusalDay'] as number | null) ?? null,
    serviceHistory,
    depositMovementHistory: normalizeDepositMovementHistory(townRecord['depositMovementHistory']),
    depositMovementToday: normalizeDepositMovementToday(townRecord['depositMovementToday']),
    pendingVisits,
    lastNightJoiners: townRecord['lastNightJoiners'] as number,
    lastNightLeavers: townRecord['lastNightLeavers'] as number,
    lastNightJoinersByProduct,
    lastNightLeaversByProduct,
  };

  const reserveInterestRemainder = value['reserveInterestRemainder'];
  if (
    !Number.isSafeInteger(reserveInterestRemainder) ||
    (reserveInterestRemainder as number) < 0 ||
    (reserveInterestRemainder as number) >= 10_000 * interestYearDays()
  ) {
    invalid();
  }

  const emergencyBorrowingInterestRemainder = value['emergencyBorrowingInterestRemainder'];
  if (
    !Number.isSafeInteger(emergencyBorrowingInterestRemainder) ||
    (emergencyBorrowingInterestRemainder as number) < 0 ||
    (emergencyBorrowingInterestRemainder as number) >= 10_000 * interestYearDays()
  ) {
    invalid();
  }

  const regulatorValue = value['regulator'];
  if (!isRecord(regulatorValue)) invalid();
  const regulatorRecord = regulatorValue as Record<string, unknown>;
  const regulatorState = regulatorRecord['state'];
  if (
    regulatorState !== 'healthy' &&
    regulatorState !== 'thin' &&
    regulatorState !== 'under-notice' &&
    regulatorState !== 'closed'
  ) {
    invalid();
  }
  const regulatorDeadlineDay = regulatorRecord['deadlineDay'];
  if (
    regulatorDeadlineDay !== null &&
    (!Number.isSafeInteger(regulatorDeadlineDay) || (regulatorDeadlineDay as number) < 1)
  ) {
    invalid();
  }
  const regulatorClearMidnights = regulatorRecord['clearMidnights'];
  if (!Number.isSafeInteger(regulatorClearMidnights) || (regulatorClearMidnights as number) < 0) {
    invalid();
  }
  if (typeof regulatorRecord['hasTakenDeposit'] !== 'boolean') invalid();
  const regulatorLastLiftedDay = regulatorRecord['lastLiftedDay'];
  if (
    regulatorLastLiftedDay !== null &&
    (!Number.isSafeInteger(regulatorLastLiftedDay) || (regulatorLastLiftedDay as number) < 1)
  ) {
    invalid();
  }
  if (!regulatorEnabled && regulatorState !== 'healthy') invalid();
  const regulator: World['regulator'] = {
    state: regulatorState as World['regulator']['state'],
    deadlineDay: regulatorDeadlineDay as number | null,
    clearMidnights: regulatorClearMidnights as number,
    hasTakenDeposit: regulatorRecord['hasTakenDeposit'] as boolean,
    lastLiftedDay: regulatorLastLiftedDay as number | null,
  };
  if (
    regulator.state !== 'under-notice' &&
    (regulator.deadlineDay !== null || regulator.clearMidnights !== 0)
  ) {
    invalid();
  }
  if (regulator.state === 'under-notice' && regulator.deadlineDay === null) invalid();

  const insolvencyValue = value['insolvency'];
  if (!isRecord(insolvencyValue)) invalid();
  const insolvencyRecord = insolvencyValue as Record<string, unknown>;
  const insolvencyState = insolvencyRecord['state'];
  if (
    insolvencyState !== 'none' &&
    insolvencyState !== 'warned' &&
    insolvencyState !== 'administration'
  ) {
    invalid();
  }
  const insolvencyDeadlineDay = insolvencyRecord['deadlineDay'];
  if (
    insolvencyDeadlineDay !== null &&
    (!Number.isSafeInteger(insolvencyDeadlineDay) || (insolvencyDeadlineDay as number) < 1)
  ) {
    invalid();
  }
  const insolvencyClearMidnights = insolvencyRecord['clearMidnights'];
  if (
    !Number.isSafeInteger(insolvencyClearMidnights) ||
    (insolvencyClearMidnights as number) < 0 ||
    (insolvencyClearMidnights as number) >= INSOLVENCY_CLEAR_MIDNIGHTS
  ) {
    invalid();
  }
  for (const flag of [
    'missedWageToday',
    'missedWithdrawalToday',
    'reasonDebts',
    'reasonWage',
    'reasonWithdrawal',
  ]) {
    if (typeof insolvencyRecord[flag] !== 'boolean') invalid();
  }
  const insolvency: World['insolvency'] = {
    state: insolvencyState as World['insolvency']['state'],
    deadlineDay: insolvencyDeadlineDay as number | null,
    clearMidnights: insolvencyClearMidnights as number,
    missedWageToday: insolvencyRecord['missedWageToday'] as boolean,
    missedWithdrawalToday: insolvencyRecord['missedWithdrawalToday'] as boolean,
    reasonDebts: insolvencyRecord['reasonDebts'] as boolean,
    reasonWage: insolvencyRecord['reasonWage'] as boolean,
    reasonWithdrawal: insolvencyRecord['reasonWithdrawal'] as boolean,
  };
  if (
    insolvency.state !== 'warned' &&
    (insolvency.deadlineDay !== null || insolvency.clearMidnights !== 0)
  ) {
    invalid();
  }
  if (insolvency.state === 'warned' && insolvency.deadlineDay === null) invalid();
  if (
    insolvency.state === 'none' &&
    (insolvency.reasonDebts || insolvency.reasonWage || insolvency.reasonWithdrawal)
  ) {
    invalid();
  }
  if (
    insolvency.state === 'warned' &&
    !(insolvency.reasonDebts || insolvency.reasonWage || insolvency.reasonWithdrawal)
  ) {
    invalid();
  }
  if (insolvency.state === 'administration' && regulator.state === 'closed') invalid();

  const lenderValue = value['emergencyLender'];
  if (!isRecord(lenderValue)) invalid();
  const lenderRecord = lenderValue as Record<string, unknown>;
  const lenderDueDay = lenderRecord['dueDay'];
  if (
    lenderDueDay !== null &&
    (!Number.isSafeInteger(lenderDueDay) || (lenderDueDay as number) < 1)
  ) {
    invalid();
  }
  let lenderCall: World['emergencyLender']['call'] = null;
  const lenderCallValue = lenderRecord['call'];
  if (lenderCallValue !== null) {
    if (!isRecord(lenderCallValue)) invalid();
    const callRecord = lenderCallValue as Record<string, unknown>;
    const callReason = callRecord['reason'];
    if (callReason !== 'shortfall' && callReason !== 'insolvent') invalid();
    if (!isMoneyValue(callRecord['amountPence']) || (callRecord['amountPence'] as number) <= 0) {
      invalid();
    }
    const callDeadline = callRecord['deadlineDay'];
    if (!Number.isSafeInteger(callDeadline) || (callDeadline as number) < 1) invalid();
    lenderCall = {
      amountPence: callRecord['amountPence'] as Money,
      deadlineDay: callDeadline as number,
      reason: callReason as 'shortfall' | 'insolvent',
    };
  }
  const emergencyLender: World['emergencyLender'] = {
    dueDay: lenderDueDay as number | null,
    call: lenderCall,
  };

  const bankRunValue = value['bankRun'];
  if (!isRecord(bankRunValue)) invalid();
  const bankRunRecord = bankRunValue as Record<string, unknown>;
  if (typeof bankRunRecord['active'] !== 'boolean') invalid();
  if (
    !Number.isSafeInteger(bankRunRecord['calmDays']) ||
    (bankRunRecord['calmDays'] as number) < 0 ||
    (bankRunRecord['calmDays'] as number) >= 2
  ) {
    invalid();
  }
  const bankRun: World['bankRun'] = {
    active: bankRunRecord['active'] as boolean,
    calmDays: bankRunRecord['calmDays'] as number,
  };
  // Calm days only count down toward the end of a run: they are meaningless
  // (and impossible to reach) while no run is active.
  if (!bankRun.active && bankRun.calmDays !== 0) invalid();

  const livelihoodShocksValue = value['livelihoodShocks'];
  if (!isRecord(livelihoodShocksValue)) invalid();
  const livelihoodShocksRecord = livelihoodShocksValue as Record<string, unknown>;
  if (!isRecord(livelihoodShocksRecord['shockPrng'])) invalid();
  const livelihoodShockPrngState = requireSafeInteger(
    (livelihoodShocksRecord['shockPrng'] as Record<string, unknown>)['state'],
    'livelihood shock prng state',
    1,
  );
  if (livelihoodShockPrngState > 0xffffffff) invalid();
  if (!isRecord(livelihoodShocksRecord['cautionPrng'])) invalid();
  const livelihoodCautionPrngState = requireSafeInteger(
    (livelihoodShocksRecord['cautionPrng'] as Record<string, unknown>)['state'],
    'livelihood caution prng state',
    1,
  );
  if (livelihoodCautionPrngState > 0xffffffff) invalid();

  const requireLineIndex = (lineIndex: unknown): number =>
    requireSafeInteger(lineIndex, 'livelihood line index');
  const requireGroup = (group: unknown): Livelihood => {
    if (typeof group !== 'string' || !LIVELIHOOD_SET.has(group)) invalid();
    return group as Livelihood;
  };

  let livelihoodRumour: LivelihoodShockState['rumour'] = null;
  if (livelihoodShocksRecord['rumour'] !== null) {
    if (!isRecord(livelihoodShocksRecord['rumour'])) invalid();
    const rumourRecord = livelihoodShocksRecord['rumour'] as Record<string, unknown>;
    const rumourStartDay = rumourRecord['startDay'];
    const rumourResolveDay = rumourRecord['resolveDay'];
    if (!Number.isSafeInteger(rumourStartDay) || (rumourStartDay as number) < 0) invalid();
    if (!Number.isSafeInteger(rumourResolveDay)) invalid();
    // The resolution always lands inside the rumour's 3-7 day lead: anything
    // else is a state the scheduler cannot produce.
    const lead = (rumourResolveDay as number) - (rumourStartDay as number);
    if (lead < 3 || lead > 7) invalid();
    if (typeof rumourRecord['falseAlarm'] !== 'boolean') invalid();
    livelihoodRumour = {
      group: requireGroup(rumourRecord['group']),
      startDay: rumourStartDay as number,
      resolveDay: rumourResolveDay as number,
      falseAlarm: rumourRecord['falseAlarm'] as boolean,
      lineIndex: requireLineIndex(rumourRecord['lineIndex']),
    };
  }

  let livelihoodShock: LivelihoodShockState['shock'] = null;
  if (livelihoodShocksRecord['shock'] !== null) {
    if (!isRecord(livelihoodShocksRecord['shock'])) invalid();
    const shockRecord = livelihoodShocksRecord['shock'] as Record<string, unknown>;
    const shockStartDay = shockRecord['startDay'];
    if (!Number.isSafeInteger(shockStartDay) || (shockStartDay as number) < 0) invalid();
    livelihoodShock = {
      group: requireGroup(shockRecord['group']),
      startDay: shockStartDay as number,
      lineIndex: requireLineIndex(shockRecord['lineIndex']),
    };
  }
  // Inceptions pause while either a rumour or a shock is active, so the two
  // can never be live at once — a save carrying both is contradictory.
  if (livelihoodRumour !== null && livelihoodShock !== null) invalid();

  const extraChecksValue = livelihoodShocksRecord['extraChecks'];
  if (!Array.isArray(extraChecksValue)) invalid();
  const extraChecks: LivelihoodShockState['extraChecks'] = (extraChecksValue as unknown[]).map(
    (checkValue) => {
      if (!isRecord(checkValue)) invalid();
      const checkRecord = checkValue as Record<string, unknown>;
      if (typeof checkRecord['loanId'] !== 'string') invalid();
      if (!Number.isSafeInteger(checkRecord['day']) || (checkRecord['day'] as number) < 0)
        invalid();
      const stressValue = checkRecord['stressValue'];
      if (
        typeof stressValue !== 'number' ||
        !Number.isFinite(stressValue) ||
        stressValue < 0 ||
        stressValue >= 1
      ) {
        invalid();
      }
      return {
        loanId: checkRecord['loanId'] as string,
        day: checkRecord['day'] as number,
        stressValue: stressValue as number,
      };
    },
  );

  const livelihoodShocks: LivelihoodShockState = {
    shockPrng: { state: livelihoodShockPrngState },
    cautionPrng: { state: livelihoodCautionPrngState },
    rumour: livelihoodRumour,
    shock: livelihoodShock,
    extraChecks,
  };

  const peaksValue = value['closingQueuePeaksToday'];
  if (!isRecord(peaksValue)) invalid();
  const closingQueuePeaksToday: Record<string, number> = {};
  for (const [branchId, peak] of Object.entries(peaksValue as Record<string, unknown>)) {
    if (!Number.isSafeInteger(peak) || (peak as number) < 0) invalid();
    closingQueuePeaksToday[branchId] = peak as number;
  }
  const queuePeakYesterday = value['closingQueuePeakYesterday'];
  if (!Number.isSafeInteger(queuePeakYesterday) || (queuePeakYesterday as number) < 0) invalid();
  // The ledger is the source of truth for what is owed: a due day or an open
  // call is only possible while something is owed. An open call replaces the
  // due day, is never larger than the debt, and a bank that has ended carries
  // none. Debt with neither is tolerated: it is what a ledger-only fixture
  // looks like, and the lender simply never reviews it.
  const emergencyOwed = -(
    (Object.fromEntries(balanceEntries)[ACCOUNT_IDS.centralBankBorrowing] as number | undefined) ??
    0
  );
  if (emergencyLender.dueDay !== null && emergencyOwed <= 0) invalid();
  if (emergencyLender.call !== null) {
    if (emergencyLender.dueDay !== null || emergencyOwed <= 0) invalid();
    if (emergencyLender.call.amountPence > emergencyOwed) invalid();
    if (insolvency.state === 'administration' || regulator.state === 'closed') invalid();
  }

  const loanRatesValue = value['loanRatesBps'];
  if (!isRecord(loanRatesValue)) invalid();
  const loanRatesRecord = loanRatesValue as Record<string, unknown>;
  const loanRateEntries = (['low', 'medium', 'high'] as const).map((band) => {
    const rate = loanRatesRecord[band];
    if (
      !Number.isSafeInteger(rate) ||
      (rate as number) < MIN_LOAN_RATE_BPS ||
      (rate as number) > MAX_LOAN_RATE_BPS ||
      (rate as number) % LOAN_RATE_STEP_BPS !== 0
    ) {
      invalid();
    }
    return [band, rate as number] as const;
  });
  const loanRatesBps = Object.fromEntries(loanRateEntries) as unknown as World['loanRatesBps'];
  if (!(loanRatesBps.low <= loanRatesBps.medium && loanRatesBps.medium <= loanRatesBps.high)) {
    invalid();
  }
  const loanBandCapsValue = value['loanBandCapsPence'];
  if (!isRecord(loanBandCapsValue)) invalid();
  const loanBandCapsRecord = loanBandCapsValue as Record<string, unknown>;
  const loanBandCapEntries = (['low', 'medium', 'high'] as const).map((band) => {
    const cap = loanBandCapsRecord[band];
    if (
      !isMoneyValue(cap) ||
      (cap as number) < LOAN_MIN_AMOUNT_PENCE ||
      (cap as number) > LOAN_MAX_AMOUNT_PENCE ||
      (cap as number) % LOAN_AMOUNT_STEP_PENCE !== 0
    ) {
      invalid();
    }
    return [band, cap as Money] as const;
  });
  const loanBandCapsPence = Object.fromEntries(
    loanBandCapEntries,
  ) as unknown as World['loanBandCapsPence'];
  const loanStrictness = value['loanStrictness'];
  if (loanStrictness !== 'strict' && loanStrictness !== 'normal' && loanStrictness !== 'loose')
    invalid();
  const loanMinimumReservePence = value['loanMinimumReservePence'];
  if (
    !isMoneyValue(loanMinimumReservePence) ||
    loanMinimumReservePence < 0 ||
    (loanMinimumReservePence as number) % 100 !== 0
  )
    invalid();

  const loanNumbers: number[] = [];
  const activeLoanIds = new Set<string>();
  if (!Array.isArray(value['loans'])) invalid();
  const loans = (value['loans'] as unknown[]).map((loanValue, loanIndex) => {
    if (!isRecord(loanValue) || typeof loanValue['id'] !== 'string') invalid();
    const record = loanValue as Record<string, unknown>;
    const idMatch = LOAN_ID_PATTERN.exec(record['id'] as string);
    if (idMatch === null || activeLoanIds.has(record['id'] as string)) invalid();
    activeLoanIds.add(record['id'] as string);
    loanNumbers.push(Number((idMatch as RegExpExecArray)[1]));
    const amount = record['amount'];
    if (!isMoneyValue(amount) || (amount as number) <= 0) invalid();
    const outstanding = record['outstanding'];
    if (!isMoneyValue(outstanding) || (outstanding as number) < 0) invalid();
    const principalRepaid = record['principalRepaid'];
    if (!isMoneyValue(principalRepaid) || (principalRepaid as number) < 0) invalid();
    if ((outstanding as number) + (principalRepaid as number) !== (amount as number)) invalid();
    const rateBpsValue = record['rateBps'];
    if (
      !Number.isSafeInteger(rateBpsValue) ||
      (rateBpsValue as number) < MIN_LOAN_RATE_BPS ||
      (rateBpsValue as number) > MAX_LOAN_RATE_BPS ||
      (rateBpsValue as number) % LOAN_RATE_STEP_BPS !== 0
    )
      invalid();
    const termDays = record['termDays'];
    // Prototype saves carry the one-clock term lengths in days; the default
    // game's validation is exactly as strict as before.
    const validTerm = oneClockEconomy()
      ? Number.isSafeInteger(termDays) && (termDays as number) > 0
      : LOAN_TERM_CHOICES_DAYS.includes(termDays as (typeof LOAN_TERM_CHOICES_DAYS)[number]);
    if (!validTerm) invalid();
    const assessment = record['assessment'] ?? record['risk'];
    if (assessment !== 'low' && assessment !== 'medium' && assessment !== 'high') invalid();
    const pricingBand = record['pricingBand'];
    if (pricingBand !== 'low' && pricingBand !== 'medium' && pricingBand !== 'high') invalid();
    requireSafeInteger(record['approvedDay'], `loan ${loanIndex} approved day`, 1);
    const interestRemainder = record['interestRemainder'];
    if (
      !Number.isSafeInteger(interestRemainder) ||
      (interestRemainder as number) < 0 ||
      (interestRemainder as number) >= 10_000 * interestYearDays()
    )
      invalid();
    const stressValue = record['stressValue'];
    if (typeof stressValue !== 'number' || !Number.isFinite(stressValue)) invalid();
    if ((stressValue as number) < 0 || (stressValue as number) >= 1) invalid();
    const troubleDayOfTerm = record['troubleDayOfTerm'];
    if (
      !Number.isSafeInteger(troubleDayOfTerm) ||
      (troubleDayOfTerm as number) < 1 ||
      (troubleDayOfTerm as number) > (termDays as number)
    )
      invalid();
    const baseDefaultChance = record['baseDefaultChance'];
    if (
      typeof baseDefaultChance !== 'number' ||
      !Number.isFinite(baseDefaultChance) ||
      baseDefaultChance <= 0 ||
      baseDefaultChance > 1
    )
      invalid();
    const recoveryMeans = record['recoveryMeans'];
    const recoveryNoise = record['recoveryNoise'];
    const recoveryDelayDays = record['recoveryDelayDays'];
    if (
      typeof recoveryMeans !== 'number' ||
      !Number.isFinite(recoveryMeans) ||
      recoveryMeans < 0 ||
      recoveryMeans > 1 ||
      typeof recoveryNoise !== 'number' ||
      !Number.isFinite(recoveryNoise) ||
      recoveryNoise < 0 ||
      recoveryNoise >= 1 ||
      !Number.isSafeInteger(recoveryDelayDays) ||
      (recoveryDelayDays as number) < LOAN_RECOVERY_DELAY_MIN_DAYS ||
      (recoveryDelayDays as number) >= LOAN_RECOVERY_DELAY_MIN_DAYS + LOAN_RECOVERY_DELAY_SPAN_DAYS
    ) {
      invalid();
    }
    const daysElapsed = record['daysElapsed'];
    if (
      !Number.isSafeInteger(daysElapsed) ||
      (daysElapsed as number) < 0 ||
      (daysElapsed as number) > (termDays as number)
    )
      invalid();
    const loanBorrowerId = record['borrowerId'] ?? null;
    if (loanBorrowerId !== null && typeof loanBorrowerId !== 'string') invalid();
    return {
      id: record['id'] as string,
      amount: amount as World['loans'][number]['amount'],
      outstanding: outstanding as World['loans'][number]['outstanding'],
      rateBps: rateBpsValue as number,
      termDays: termDays as number,
      assessment: assessment as World['loans'][number]['assessment'],
      pricingBand: pricingBand as World['loans'][number]['pricingBand'],
      approvedDay: record['approvedDay'] as number,
      interestRemainder: interestRemainder as number,
      stressValue: stressValue as number,
      troubleDayOfTerm: troubleDayOfTerm as number,
      baseDefaultChance: baseDefaultChance as number,
      recoveryMeans: recoveryMeans as number,
      recoveryNoise: recoveryNoise as number,
      recoveryDelayDays: recoveryDelayDays as number,
      daysElapsed: daysElapsed as number,
      principalRepaid: principalRepaid as World['loans'][number]['principalRepaid'],
      // Legacy loans predate the borrower population: absent migrates to null
      // and such loans repay without returning anyone to the market.
      borrowerId: (record['borrowerId'] ?? null) as string | null,
      // Prototype one-clock fields survive the round trip when present; the
      // default game's loans never carry them, so nothing changes there.
      ...(record['termMonths'] !== undefined
        ? {
            termMonths: record['termMonths'] as number,
            instalmentsPaid: record['instalmentsPaid'] as number,
            nextInstalmentDay: record['nextInstalmentDay'] as number,
            unpaidInterestPence: record['unpaidInterestPence'] as Money,
          }
        : {}),
      // Second-study hazard state and missed-instalment count survive the
      // round trip when present.
      ...(record['hazardQuantile'] !== undefined
        ? {
            hazardQuantile: record['hazardQuantile'] as number,
            cumHazard: record['cumHazard'] as number,
          }
        : {}),
      ...(record['instalmentsMissed'] !== undefined
        ? { instalmentsMissed: record['instalmentsMissed'] as number }
        : {}),
    };
  });

  if (!Array.isArray(value['pendingRecoveries'])) invalid();
  const pendingRecoveryLoanIds = new Set<string>();
  const pendingRecoveries = (value['pendingRecoveries'] as unknown[]).map((recoveryValue) => {
    if (!isRecord(recoveryValue)) invalid();
    const record = recoveryValue as Record<string, unknown>;
    const loanId = record['loanId'];
    if (typeof loanId !== 'string' || LOAN_ID_PATTERN.exec(loanId) === null) invalid();
    if (pendingRecoveryLoanIds.has(loanId as string) || activeLoanIds.has(loanId as string)) {
      invalid();
    }
    pendingRecoveryLoanIds.add(loanId as string);
    requireSafeInteger(record['dueDay'], 'pending recovery due day', 1);
    if (!isMoneyValue(record['outstandingAtDefault']) || record['outstandingAtDefault'] <= 0) {
      invalid();
    }
    const means = record['means'];
    const noise = record['noise'];
    if (
      typeof means !== 'number' ||
      !Number.isFinite(means) ||
      means < 0 ||
      means > 1 ||
      typeof noise !== 'number' ||
      !Number.isFinite(noise) ||
      noise < 0 ||
      noise >= 1
    ) {
      invalid();
    }
    const borrowerId = record['borrowerId'];
    if (borrowerId !== null && typeof borrowerId !== 'string') invalid();
    const pricingBand = record['pricingBand'];
    if (pricingBand !== 'low' && pricingBand !== 'medium' && pricingBand !== 'high') invalid();
    return {
      loanId: loanId as string,
      borrowerId: borrowerId as string | null,
      dueDay: record['dueDay'] as number,
      outstandingAtDefault: record[
        'outstandingAtDefault'
      ] as World['pendingRecoveries'][number]['outstandingAtDefault'],
      means: means as number,
      noise: noise as number,
      pricingBand: pricingBand as World['pendingRecoveries'][number]['pricingBand'],
    };
  });

  if (!Array.isArray(value['loanApplications'])) invalid();
  if ((value['loanApplications'] as unknown[]).length > LOAN_APPLICATION_HISTORY_LIMIT) invalid();
  const loanApplicationIds = new Set<string>();
  const loanApplications = (value['loanApplications'] as unknown[]).map((applicationValue) => {
    if (!isRecord(applicationValue) || typeof applicationValue['id'] !== 'string') invalid();
    const record = applicationValue as Record<string, unknown>;
    const idMatch = LOAN_ID_PATTERN.exec(record['id'] as string);
    if (idMatch === null || loanApplicationIds.has(record['id'] as string)) invalid();
    loanApplicationIds.add(record['id'] as string);
    loanNumbers.push(Number((idMatch as RegExpExecArray)[1]));
    requireSafeInteger(record['day'], 'loan application day', 1);
    if (!isMoneyValue(record['amount']) || (record['amount'] as number) <= 0) invalid();
    // The ask before capping: required, valid money, and never below the
    // offered amount. No tighter equality is enforced — whether a cap bit is
    // not reconstructable and must not need to be.
    const requestedAmount = record['requestedAmount'];
    if (
      !isMoneyValue(requestedAmount) ||
      (requestedAmount as number) < (record['amount'] as number)
    )
      invalid();
    if (
      !(oneClockEconomy()
        ? Number.isSafeInteger(record['termDays']) && (record['termDays'] as number) > 0
        : LOAN_TERM_CHOICES_DAYS.includes(
            record['termDays'] as (typeof LOAN_TERM_CHOICES_DAYS)[number],
          ))
    )
      invalid();
    const assessment = record['assessment'] ?? record['risk'];
    if (assessment !== 'low' && assessment !== 'medium' && assessment !== 'high') invalid();
    const rateBpsValue = record['rateBps'];
    if (
      !Number.isSafeInteger(rateBpsValue) ||
      (rateBpsValue as number) < MIN_LOAN_RATE_BPS ||
      (rateBpsValue as number) > MAX_LOAN_RATE_BPS ||
      (rateBpsValue as number) % LOAN_RATE_STEP_BPS !== 0
    )
      invalid();
    const result = record['result'];
    if (result !== 'approved' && result !== 'declined' && result !== 'declined-terms') invalid();
    const reason = record['reason'];
    if (result === 'approved' && reason !== null) invalid();
    if (
      result === 'declined' &&
      reason !== 'risk' &&
      reason !== 'reserves' &&
      reason !== 'emergency-borrowing'
    )
      invalid();
    if (result === 'declined-terms' && reason !== 'rate') invalid();
    return {
      id: record['id'] as string,
      day: record['day'] as number,
      amount: record['amount'] as World['loanApplications'][number]['amount'],
      requestedAmount: requestedAmount as World['loanApplications'][number]['requestedAmount'],
      termDays: record['termDays'] as number,
      assessment: assessment as World['loanApplications'][number]['assessment'],
      rateBps: rateBpsValue as number,
      result: result as World['loanApplications'][number]['result'],
      reason: reason as World['loanApplications'][number]['reason'],
      borrowerId: (record['borrowerId'] ?? null) as string | null,
    };
  });

  const nextLoanNumber = requireSafeInteger(value['nextLoanNumber'], 'next loan number', 1);
  if (loanNumbers.some((number) => number >= nextLoanNumber)) {
    fail('next loan number must be greater than every stored loan number');
  }

  const lendingFigures = (field: string): World['lendingFiguresToday'] => {
    const source = value[field];
    if (!isRecord(source)) invalid();
    const figuresRecord = source as Record<string, unknown>;
    for (const key of [
      'approved',
      'declinedRisk',
      'declinedReserves',
      'declinedTerms',
      'declinedEmergencyBorrowing',
      'defaults',
    ] as const) {
      requireSafeInteger(figuresRecord[key], `${field} ${key}`, 0);
    }
    for (const key of [
      'amountLent',
      'principalRepaid',
      'interestReceived',
      'amountWrittenOff',
      'recovered',
    ] as const) {
      if (!isMoneyValue(figuresRecord[key]) || (figuresRecord[key] as number) < 0) invalid();
    }
    return {
      approved: figuresRecord['approved'] as number,
      declinedRisk: figuresRecord['declinedRisk'] as number,
      declinedReserves: figuresRecord['declinedReserves'] as number,
      declinedTerms: figuresRecord['declinedTerms'] as number,
      declinedEmergencyBorrowing: figuresRecord['declinedEmergencyBorrowing'] as number,
      amountLent: figuresRecord['amountLent'] as World['lendingFiguresToday']['amountLent'],
      principalRepaid: figuresRecord[
        'principalRepaid'
      ] as World['lendingFiguresToday']['principalRepaid'],
      interestReceived: figuresRecord[
        'interestReceived'
      ] as World['lendingFiguresToday']['interestReceived'],
      defaults: figuresRecord['defaults'] as number,
      amountWrittenOff: figuresRecord[
        'amountWrittenOff'
      ] as World['lendingFiguresToday']['amountWrittenOff'],
      recovered: figuresRecord['recovered'] as World['lendingFiguresToday']['recovered'],
    };
  };
  const lendingFiguresToday = lendingFigures('lendingFiguresToday');
  const lendingFiguresYesterday = lendingFigures('lendingFiguresYesterday');

  const loanBandStatsValue = value['loanBandStats'];
  if (!isRecord(loanBandStatsValue)) invalid();
  const loanBandStatsRecord = loanBandStatsValue as Record<string, unknown>;
  const loanBandStats = Object.fromEntries(
    (['low', 'medium', 'high'] as const).map((band) => {
      const bandValue = loanBandStatsRecord[band];
      if (!isRecord(bandValue)) invalid();
      const bandRecord = bandValue as Record<string, unknown>;
      for (const key of ['loansMade', 'repaid', 'defaulted', 'declinedTerms'] as const) {
        requireSafeInteger(bandRecord[key], `loan band stats ${band} ${key}`, 0);
      }
      for (const key of [
        'amountLent',
        'interestReceived',
        'amountWrittenOff',
        'recovered',
      ] as const) {
        if (!isMoneyValue(bandRecord[key]) || (bandRecord[key] as number) < 0) invalid();
      }
      return [
        band,
        {
          loansMade: bandRecord['loansMade'] as number,
          repaid: bandRecord['repaid'] as number,
          defaulted: bandRecord['defaulted'] as number,
          declinedTerms: bandRecord['declinedTerms'] as number,
          amountLent: bandRecord['amountLent'] as World['loanBandStats']['low']['amountLent'],
          interestReceived: bandRecord[
            'interestReceived'
          ] as World['loanBandStats']['low']['interestReceived'],
          amountWrittenOff: bandRecord[
            'amountWrittenOff'
          ] as World['loanBandStats']['low']['amountWrittenOff'],
          recovered: bandRecord['recovered'] as World['loanBandStats']['low']['recovered'],
        },
      ] as const;
    }),
  ) as World['loanBandStats'];

  const outstandingTotal = loans.reduce((total, loan) => total + (loan.outstanding as number), 0);
  if ((Object.fromEntries(balanceEntries)[ACCOUNT_IDS.loans] as number) !== outstandingTotal) {
    invalid();
  }

  const balancesByAccount = Object.fromEntries(balanceEntries);
  for (const product of ['savings', 'current'] as const) {
    const depositTotal = savingsAccounts
      .filter((account) => account.product === product)
      .reduce((total, account) => total + (account.balance as number), 0);
    const ledgerId = product === 'savings' ? ACCOUNT_IDS.deposits : ACCOUNT_IDS.currentDeposits;
    if ((balancesByAccount[ledgerId] as number) !== -depositTotal) invalid();
  }
  const accountIdsWithCustomers = new Set<string>();
  for (const customer of allCustomers) {
    if (customer.accountId === null) continue;
    const account = savingsAccounts.find((candidate) => candidate.id === customer.accountId);
    if (
      account === undefined ||
      accountIdsWithCustomers.has(customer.accountId) ||
      customer.product !== account.product
    ) {
      invalid();
    }
    accountIdsWithCustomers.add(customer.accountId);
  }

  // The register is the one population: there is no borrower pool any more,
  // and pre-register saves fail the version check before reaching here — no
  // conversion. What remains is the cross-checking that needs both halves of
  // the world in hand: every account's resident exists, banks with you, and
  // is the person the account's immutable copy claims.
  for (const account of savingsAccounts) {
    const owner = residents.find((candidate) => candidate.id === account.residentId);
    if (owner === undefined) {
      invalid();
    } else if (
      owner.bank !== 'you' ||
      owner.person.name !== account.person.name ||
      owner.person.personality !== account.person.personality ||
      owner.person.livelihood !== account.person.livelihood
    ) {
      invalid();
    }
  }
  // The affiliation invariant runs both ways. The flip to your bank happens
  // when the first account opens and the flip back when the last one closes,
  // so nobody may be marked as banking with you while holding nothing — a
  // save naming such a resident did not come from the sim.
  const accountOwnerIds = new Set(savingsAccounts.map((account) => account.residentId));
  for (const resident of residents) {
    if (resident.bank === 'you' && !accountOwnerIds.has(resident.id)) invalid();
  }

  // The lending cross-checks. Every loan at either bank names a resident who
  // exists — the register is the whole of the borrowing population — and a
  // loan at one bank takes the resident out of the market entirely, so no
  // resident may hold active loans at both banks at once: a save showing
  // either contradiction did not come from the sim.
  const yourLoanBorrowerIds = new Set<string>();
  for (const loan of loans) {
    if (loan.borrowerId === null) continue;
    if (!residents.some((candidate) => candidate.id === loan.borrowerId)) invalid();
    yourLoanBorrowerIds.add(loan.borrowerId);
  }
  for (const loan of town.rival.loans) {
    if (!residents.some((candidate) => candidate.id === loan.borrowerId)) invalid();
    if (yourLoanBorrowerIds.has(loan.borrowerId)) invalid();
  }

  const prng = { state: prngState };
  const creditPrng = { state: creditPrngState };
  const arrivalPrngValue = value['arrivalPrng'];
  if (!isRecord(arrivalPrngValue)) fail('world arrivalPrng must be an object');
  const arrivalPrngState = requireSafeInteger(
    arrivalPrngValue['state'],
    'world arrival prng state',
    1,
  );
  if (arrivalPrngState > 0xffffffff) {
    fail('world arrival prng state must be a uint32');
  }
  const rawNextResidentNumber = value['nextResidentNumber'];
  if (!Number.isSafeInteger(rawNextResidentNumber) || (rawNextResidentNumber as number) < 1) {
    fail('world nextResidentNumber must be a positive safe integer');
  }
  // The numbering must not collide with the register's existing ids.
  const highestResidentNumber = residents.reduce((highest, resident) => {
    const match = /^resident-(\d+)$/.exec(resident.id);
    return match === null ? highest : Math.max(highest, Number(match[1]));
  }, 0);
  if ((rawNextResidentNumber as number) <= highestResidentNumber) invalid();
  const arrivalPrng = { state: arrivalPrngState };
  const nextResidentNumber = rawNextResidentNumber as number;

  const poolValidation = validateStaffPoolState(value['staffPool']);
  if (!poolValidation.ok) invalid();

  const moneyFlowsValue = value['moneyFlows'];
  if (!isRecord(moneyFlowsValue)) invalid();
  const moneyFlowsRecord = moneyFlowsValue as Record<string, unknown>;
  const wagesPenceValue = moneyFlowsRecord['wagesPence'];
  if (!isRecord(wagesPenceValue)) invalid();
  const wagesPenceRecord = wagesPenceValue as Record<string, unknown>;
  const wagesPence: MoneyFlows['wagesPence'] = {
    'trades-and-works': 0,
    'shops-and-market': 0,
    'public-jobs': 0,
    farming: 0,
  };
  for (const livelihood of LIVELIHOODS) {
    const amount = wagesPenceRecord[livelihood];
    if (!Number.isSafeInteger(amount) || (amount as number) < 0) invalid();
    wagesPence[livelihood] = amount as number;
  }
  const moneyFlowScalarKeys = [
    'spentOnBillsPence',
    'spentOnShoppingPence',
    'spendingDeclinedPence',
    'standingOrdersInternalPence',
    'standingOrdersElsewherePence',
    'standingOrdersExternalPence',
    'cashDrawnPence',
    'cashPaidInPence',
    'savingsWithdrawnPence',
    'loanProceedsToCurrentPence',
    'repaymentsFromCurrentPence',
    'repaymentShortfalls',
    'repaymentShortfallPence',
    'rivalRepaymentsOutPence',
    'rivalRepaymentShortfalls',
    'repaymentsDue',
    'rivalRepaymentsDue',
    'rivalRepaymentShortfallPence',
    'savingPaidInPence',
    'dropInPaidInPence',
    'balanceChecks',
  ] as const;
  const moneyFlowsScalars = {} as Record<(typeof moneyFlowScalarKeys)[number], number>;
  for (const key of moneyFlowScalarKeys) {
    const amount = moneyFlowsRecord[key] ?? 0;
    if (!Number.isSafeInteger(amount) || (amount as number) < 0) invalid();
    moneyFlowsScalars[key] = amount as number;
  }
  const moneyFlows: MoneyFlows = {
    wagesPence,
    ...moneyFlowsScalars,
  };

  const normalized: World = {
    seed,
    regulatorEnabled: regulatorEnabled,
    tick,
    prng,
    creditPrng,
    lenderChoicePrng: { state: lenderChoicePrngState },
    livelihoodPrng: { state: livelihoodPrngState },
    town,
    branches: normalizedBranches.map(
      ({
        highestItemNumber: _highestItemNumber,
        highestStaffNumber: _highestStaffNumber,
        highestCustomerNumber: _highestCustomerNumber,
        highestQueueOrdinal: _highestQueueOrdinal,
        ...branch
      }) => branch,
    ) as [Branch, ...Branch[]],
    nextItemNumber,
    nextStaffNumber,
    nextCustomerNumber,
    nextCustomerQueueNumber,
    moneyFlows,
    customerFiguresToday,
    customerFiguresYesterday,
    loanFiguresToday,
    loanFiguresYesterday,
    moneyFigures,
    savingsRateBps: savingsRateBps as number,
    loanRatesBps,
    loanBandCapsPence,
    loanStrictness: loanStrictness as World['loanStrictness'],
    loanMinimumReservePence: loanMinimumReservePence as World['loanMinimumReservePence'],
    loans,
    pendingRecoveries,
    nextResidentNumber,
    arrivalPrng,
    loanApplications,
    nextLoanNumber,
    lendingFiguresToday,
    lendingFiguresYesterday,
    loanBandStats,
    services,
    weather,
    localEconomy,
    savingsAccountLimit: savingsAccountLimit as number | null,
    currentAccountFeePence: currentAccountFeePence as World['currentAccountFeePence'],
    dailyCashLimit,
    savingsAccounts,
    nextSavingsAccountNumber: nextSavingsAccountNumber as number,
    nextWithdrawalBookingNumber: nextWithdrawalBookingNumber as number,
    pendingSimEvents: [],
    reserveInterestRemainder: reserveInterestRemainder as number,
    emergencyBorrowingInterestRemainder: emergencyBorrowingInterestRemainder as number,
    regulator,
    insolvency,
    emergencyLender,
    bankRun,
    livelihoodShocks,
    closingQueuePeaksToday,
    closingQueuePeakYesterday: queuePeakYesterday as number,
    staffPool: poolValidation.ok ? poolValidation.pool : invalid(),
    ledger: {
      accounts: Object.fromEntries(accountEntries),
      balances: Object.fromEntries(balanceEntries),
      transactions,
      nextTransactionNumber,
    },
  };
  return normalized;
}

export function serialise(world: World): string {
  const normalizedWorld = normalizeWorld(world);
  return JSON.stringify({ version: SAVE_VERSION, world: normalizedWorld });
}

export function deserialise(text: string): World {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    fail('save text is not valid JSON');
  }

  if (!isRecord(parsed)) {
    fail('save must be an object');
  }

  if (parsed['version'] !== SAVE_VERSION) {
    fail(`unsupported save version: ${String(parsed['version'])}`);
  }

  return normalizeWorld(parsed['world']);
}
