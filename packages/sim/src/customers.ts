import {
  BORROWER_DAILY_VISIT_PROBABILITY,
  CUSTOMER_ARRIVAL_END_MINUTE,
  CUSTOMER_ARRIVAL_START_MINUTE,
  CUSTOMER_ARRIVAL_WEIGHTED_MINUTES,
  CUSTOMER_ENTRY_EXTRA_STEPS,
  CUSTOMER_MIN_PATIENCE_TICKS,
  CUSTOMER_MIN_SERVICE_TICKS,
  CUSTOMER_PATIENCE_SPAN_TICKS,
  CUSTOMER_PEAK_END_MINUTE,
  CUSTOMER_PEAK_START_MINUTE,
  CUSTOMER_SERVICE_SPAN_TICKS,
  CUSTOMER_UNSTAFFED_WAIT_TICKS,
  EXIT_TIMEOUT_TICKS,
  LOAN_INTERVIEW_SPAN_TICKS,
  LOAN_MIN_INTERVIEW_TICKS,
  LOAN_MIN_PATIENCE_TICKS,
  LOAN_PATIENCE_SPAN_TICKS,
  SHIFT_END_MINUTE,
} from './constants.js';
import {
  firstDepositAmount,
  completeCustomerTransaction,
  getSavingsAccountMaximum,
  hasUsableVault,
} from './banking.js';
import { noteMissedWithdrawal } from './insolvency.js';
import { getCashBalance } from './world.js';
import type { TilePosition } from './grid.js';
import {
  customerTileWalkable,
  distancesFromPositions,
  findPath,
  findPathToPositions,
  type MovementAccess,
  type MovementOptions,
} from './movement.js';
import { isResidentInMarket } from './residents.js';
import {
  ONE_CLOCK_LEVERS,
  ONE_CLOCK_NEED_FALLBACK_PER_YEAR,
  ONE_CLOCK_NEED_PER_YEAR,
  oneClockAnnualisedFeeBps,
  oneClockBranchOpen,
  oneClockEconomy,
} from './oneClock.js';
import { chooseLenderForDemand, LENDER_RETRY_CHANCE } from './lenderChoice.js';
import { decideRivalLoanApplication } from './rivalLending.js';
import { townServiceSummary } from './townAppeal.js';
import { toMoney } from './money.js';
import { decideLoanApplication, populationAskPence } from './loans.js';
import { residentNumber, unitHash } from './wages.js';
import { visitDayMultiplier } from './town.js';
import {
  chooseArrivalCrossing,
  chooseDepartureCrossing,
  endRow,
  inPavementWalk,
  isSentinel,
  rollArrivalEnd,
  rollDepartureEnd,
  spawnPosition,
  stepPavementArrival,
  stepPavementDeparture,
  usesPavement,
  PAVEMENT_INNER_X,
} from './pavement.js';
import { nextPrng } from './prng.js';
import { scalePatienceTicks, scaleStaffDurationTicks } from './staffProfile.js';
import { getRooms } from './rooms.js';
import { getUsableCounters, getUsableLoanDesks } from './workstations.js';
import { worldTimeAtTick } from './time.js';
import type { World } from './world.js';
import {
  emptyCustomerDailyFigures,
  emptyLendingDailyFigures,
  emptyLoanDailyFigures,
  type Customer,
  type Branch,
  type Person,
} from './world.js';

function key(position: TilePosition): string {
  return `${position.x},${position.y}`;
}
function numberFromId(id: string): number {
  return Number(id.split('-')[1] ?? 0);
}
function bottomGoals(branch: Branch): TilePosition[] {
  return Array.from({ length: branch.grid.width }, (_, x) => ({ x, y: branch.grid.height - 1 }));
}
function facingOffset(facing: string): TilePosition {
  if (facing === 'north') return { x: 0, y: -1 };
  if (facing === 'south') return { x: 0, y: 1 };
  if (facing === 'east') return { x: 1, y: 0 };
  return { x: -1, y: 0 };
}
function onPlot(customer: Customer): boolean {
  return customer.x >= 0 && customer.y >= 0;
}
function resetPath(customer: Customer): void {
  customer.path = [];
  customer.pathTargetX = null;
  customer.pathTargetY = null;
  customer.pathLayoutRevision = -1;
}
function routeFailureMatches(
  customer: Customer,
  branch: Branch,
  target: TilePosition | null,
): boolean {
  return (
    customer.routeFailedLayoutRevision === branch.layoutRevision &&
    customer.routeFailedTargetX === (target?.x ?? null) &&
    customer.routeFailedTargetY === (target?.y ?? null)
  );
}
function recordRouteFailure(customer: Customer, branch: Branch, target: TilePosition | null): void {
  customer.routeFailedLayoutRevision = branch.layoutRevision;
  customer.routeFailedTargetX = target?.x ?? null;
  customer.routeFailedTargetY = target?.y ?? null;
}
function clearRouteFailure(customer: Customer): void {
  customer.routeFailedLayoutRevision = -1;
  customer.routeFailedTargetX = null;
  customer.routeFailedTargetY = null;
}

function isLoanApplicant(customer: Customer): boolean {
  return customer.visitType === 'loan';
}

const usableOfficeKeysCache = new WeakMap<Branch, { revision: number; keys: Set<string> }>();

/** Tiles of offices that contain a usable loan desk; the only offices applicants may enter. */
function usableOfficeKeys(branch: Branch): ReadonlySet<string> {
  const cached = usableOfficeKeysCache.get(branch);
  if (cached?.revision === branch.layoutRevision) return cached.keys;
  const keys = new Set<string>();
  const usable = getUsableLoanDesks(branch);
  for (const room of getRooms(branch)) {
    if (room.roomType !== 'office') continue;
    const hasUsableDesk = usable.some(({ desk }) =>
      room.tiles.some((tile) => tile.x === desk.x && tile.y === desk.y),
    );
    if (hasUsableDesk) for (const tile of room.tiles) keys.add(key(tile));
  }
  usableOfficeKeysCache.set(branch, { revision: branch.layoutRevision, keys });
  return keys;
}

function applicantChairKey(branch: Branch, deskId: string): string | null {
  const usable = getUsableLoanDesks(branch).find(({ desk }) => desk.id === deskId);
  if (usable === undefined) return null;
  return key({ x: usable.applicantChair.x, y: usable.applicantChair.y });
}

/**
 * Movement rules for one loan applicant: chairs block them except the applicant
 * chair of the desk they are heading to and any chair they are already on.
 */
function loanApplicantOptions(branch: Branch, customer: Customer): MovementOptions {
  const extraPassable = new Set<string>();
  if (customer.counterId !== null) {
    const chairKey = applicantChairKey(branch, customer.counterId);
    if (chairKey !== null) extraPassable.add(chairKey);
  }
  const onChair = branch.items.some(
    (item) => item.type === 'chair' && item.x === customer.x && item.y === customer.y,
  );
  if (onChair) extraPassable.add(key(customer));
  return { extraPassable, enterableOfficeKeys: usableOfficeKeys(branch) };
}

function movementOptionsFor(branch: Branch, customer: Customer): MovementOptions | undefined {
  return isLoanApplicant(customer) ? loanApplicantOptions(branch, customer) : undefined;
}

function customerAccess(customer: Customer, leaving = false): MovementAccess {
  return isLoanApplicant(customer)
    ? leaving
      ? 'loan-applicant-exit'
      : 'loan-applicant'
    : leaving
      ? 'customer-exit'
      : 'customer';
}

function recordJoinerLost(world: World, customer: Customer): void {
  if (customer.visitType !== 'joiner' || customer.joinerLossCounted) return;
  customer.joinerLossCounted = true;
  world.customerFiguresToday.accountsLost += 1;
}

function adjustAccountMood(world: World, accountId: string | null, delta: number): void {
  if (accountId === null) return;
  const account = world.savingsAccounts.find((candidate) => candidate.id === accountId);
  if (account === undefined) return;
  const effective =
    delta < 0 && account.person.personality === 'loyal' ? -Math.ceil(-delta / 2) : delta;
  account.mood = Math.min(100, Math.max(0, account.mood + effective));
}

function recordGaveUp(world: World, customer: Customer): void {
  if (isLoanApplicant(customer)) world.loanFiguresToday.gaveUp += 1;
  else {
    world.customerFiguresToday.gaveUp += 1;
    adjustAccountMood(world, customer.accountId, -25);
  }
  recordJoinerLost(world, customer);
}

function recordTurnedAway(world: World, visit: VisitSpec): void {
  if (visit.visitType === 'loan') world.loanFiguresToday.turnedAway += 1;
  else {
    world.customerFiguresToday.turnedAway += 1;
    adjustAccountMood(world, visit.accountId, -25);
  }
}

function recordArrived(world: World, visitType: Customer['visitType']): void {
  if (visitType === 'loan') world.loanFiguresToday.arrived += 1;
  else world.customerFiguresToday.arrived += 1;
}

function moveToward(
  branch: Branch,
  customer: Customer,
  target: TilePosition,
  access: MovementAccess = 'customer',
  options?: MovementOptions,
): boolean {
  if (customer.x === target.x && customer.y === target.y) {
    resetPath(customer);
    return true;
  }
  const sameTarget = customer.pathTargetX === target.x && customer.pathTargetY === target.y;
  if (
    !sameTarget ||
    customer.pathLayoutRevision !== branch.layoutRevision ||
    customer.path.length === 0
  ) {
    if (routeFailureMatches(customer, branch, target)) return false;
    const path = findPath(branch, customer, target, access, options);
    customer.pathTargetX = target.x;
    customer.pathTargetY = target.y;
    customer.pathLayoutRevision = branch.layoutRevision;
    if (path === null) {
      customer.path = [];
      recordRouteFailure(customer, branch, target);
      return false;
    }
    clearRouteFailure(customer);
    customer.path = path;
  }
  const next = customer.path.shift();
  if (next === undefined) return customer.x === target.x && customer.y === target.y;
  customer.x = next.x;
  customer.y = next.y;
  const arrived = customer.x === target.x && customer.y === target.y;
  if (arrived) resetPath(customer);
  return arrived;
}

function moveOutPavement(world: World, branch: Branch, customer: Customer): void {
  if (isSentinel(customer)) return;
  if (customer.departureEnd === null) {
    customer.departureEnd = rollDepartureEnd(world, customer.arrivalEnd);
  }
  const exitY = endRow(customer.departureEnd, branch.grid.height);
  if (inPavementWalk(branch, customer)) {
    if (stepPavementDeparture(customer, exitY, branch.grid.height)) {
      customer.x = -1;
      customer.y = -1;
      resetPath(customer);
    }
    return;
  }
  if (!onPlot(customer)) return;
  if (customer.leavingSinceTick === null) customer.leavingSinceTick = world.tick;
  const access = customerAccess(customer, true);
  const options = movementOptionsFor(branch, customer);
  const choice = chooseDepartureCrossing(branch, customer, access, customer.departureEnd, options);
  if (choice === null) {
    if (world.tick - customer.leavingSinceTick >= EXIT_TIMEOUT_TICKS) {
      customer.x = -1;
      customer.y = -1;
      resetPath(customer);
    }
    return;
  }
  if (customer.x === choice.crossing.x && customer.y === choice.crossing.y) {
    // Step west off the plot onto the inner pavement column.
    customer.x = PAVEMENT_INNER_X;
    resetPath(customer);
    return;
  }
  moveToward(branch, customer, choice.crossing, access, options);
}

function moveOut(world: World, branch: Branch, customer: Customer): void {
  if (usesPavement(branch)) {
    moveOutPavement(world, branch, customer);
    return;
  }
  if (!onPlot(customer)) return;
  if (customer.leavingSinceTick === null) customer.leavingSinceTick = world.tick;
  if (customer.y === branch.grid.height - 1) {
    customer.x = -1;
    customer.y = -1;
    resetPath(customer);
    return;
  }
  const storedTarget =
    customer.pathTargetY === branch.grid.height - 1 &&
    customer.pathTargetX !== null &&
    customer.pathLayoutRevision === branch.layoutRevision &&
    customer.path.length > 0;
  let target = storedTarget
    ? { x: customer.pathTargetX as number, y: branch.grid.height - 1 }
    : null;
  if (target === null) {
    let path: TilePosition[] | null = null;
    if (!routeFailureMatches(customer, branch, null)) {
      path = findPathToPositions(
        branch,
        customer,
        bottomGoals(branch),
        customerAccess(customer, true),
        movementOptionsFor(branch, customer),
      );
      if (path === null) recordRouteFailure(customer, branch, null);
      else clearRouteFailure(customer);
    }
    if (path === null) {
      if (world.tick - customer.leavingSinceTick >= EXIT_TIMEOUT_TICKS) {
        customer.x = -1;
        customer.y = -1;
        resetPath(customer);
      }
      return;
    }
    target = path[path.length - 1] ?? null;
  }
  if (target !== null)
    moveToward(
      branch,
      customer,
      target,
      customerAccess(customer, true),
      movementOptionsFor(branch, customer),
    );
  if (customer.y === branch.grid.height - 1) {
    customer.x = -1;
    customer.y = -1;
    resetPath(customer);
  }
}

interface CounterInfo {
  counterId: string;
  kind: 'counter' | 'desk';
  counter: TilePosition;
  first: TilePosition;
  direction: TilePosition;
  queueTiles: TilePosition[];
}

const counterInfoCache = new WeakMap<
  Branch,
  { revision: number; entries: Map<string, CounterInfo | null> }
>();

function counterInfo(branch: Branch, counterId: string): CounterInfo | null {
  let cache = counterInfoCache.get(branch);
  if (cache?.revision !== branch.layoutRevision) {
    cache = { revision: branch.layoutRevision, entries: new Map() };
    counterInfoCache.set(branch, cache);
  }
  if (cache.entries.has(counterId)) return cache.entries.get(counterId) ?? null;
  const result = counterInfoUncached(branch, counterId) ?? deskInfoUncached(branch, counterId);
  cache.entries.set(counterId, result);
  return result;
}

function deskInfoUncached(branch: Branch, deskId: string): CounterInfo | null {
  const usable = getUsableLoanDesks(branch).find(({ desk }) => desk.id === deskId);
  if (usable === undefined) return null;
  // Applicants are interviewed at the rear chair behind the desk, and the
  // waiting line extends further in that direction, opposite the facing.
  const facing = facingOffset(usable.desk.facing);
  const direction = { x: -facing.x, y: -facing.y };
  const first = { x: usable.desk.x + direction.x, y: usable.desk.y + direction.y };
  const queueTiles = usable.places.map((place) => ({ ...place }));
  if (queueTiles.length === 0) return null;
  return { counterId: deskId, kind: 'desk', counter: usable.desk, first, direction, queueTiles };
}

function counterInfoUncached(branch: Branch, counterId: string): CounterInfo | null {
  const usable = getUsableCounters(branch).find(({ counter }) => counter.id === counterId);
  if (usable === undefined) return null;
  // The counter faces its staff side: customers interact from the opposite
  // side, and the queue extends away from the counter into that customer side.
  const counterFacing = facingOffset(usable.counter.facing);
  const direction = { x: -counterFacing.x, y: -counterFacing.y };
  const first = { x: usable.counter.x + direction.x, y: usable.counter.y + direction.y };
  const counterKey = key(usable.counter);
  const room = getRooms(branch).find(
    (candidate) =>
      candidate.roomType === 'banking-hall' &&
      candidate.tiles.some((tile) => key(tile) === counterKey),
  );
  if (room === undefined) return null;
  const roomKeys = new Set(room.tiles.map(key));
  const queueTiles: TilePosition[] = [];
  for (let step = 0; step < Math.max(branch.grid.width, branch.grid.height); step += 1) {
    const position = { x: first.x + direction.x * step, y: first.y + direction.y * step };
    if (!roomKeys.has(key(position))) break;
    if (!customerTileWalkable(branch, position.x, position.y, false)) break;
    queueTiles.push(position);
  }
  if (queueTiles.length === 0) return null;
  return { counterId, kind: 'counter', counter: usable.counter, first, direction, queueTiles };
}

function staffedWorkstations(branch: Branch, kind: 'counter' | 'desk'): CounterInfo[] {
  const role = kind === 'desk' ? 'loan-officer' : 'teller';
  return branch.staff
    .filter(
      (staff) =>
        staff.role === role &&
        staff.counterId !== null &&
        staff.status === 'at-counter' &&
        staff.cashTrip === undefined &&
        !staff.fired,
    )
    .map((staff) => counterInfo(branch, staff.counterId as string))
    .filter((info): info is CounterInfo => info !== null && info.kind === kind)
    .sort((a, b) => numberFromId(a.counterId) - numberFromId(b.counterId));
}

/**
 * Spawn-time staffed pool on High Street: a workstation also counts when its
 * assigned staff member is still walking in — including when they are stuck
 * on the pavement trying to get through a walled west edge. People outside
 * cannot tell the difference, so they come in and try rather than silently
 * never spawning; in-queue unstaffed patience handles the wait inside.
 */
function spawnStaffedWorkstations(branch: Branch, kind: 'counter' | 'desk'): CounterInfo[] {
  // A teller away on a cash trip is physically in the building and coming back
  // to their counter, so arrivals come in and queue rather than being turned
  // away at the door — exactly the walking-in logic below. If the trip never
  // completes, in-queue unstaffed patience does the turning away instead,
  // which is the deadlocked bank emerging rather than a spawn-time verdict.
  if (branch.plotId !== 'high-street') {
    const role = kind === 'desk' ? 'loan-officer' : 'teller';
    return branch.staff
      .filter(
        (staff) =>
          staff.role === role &&
          staff.counterId !== null &&
          !staff.fired &&
          (staff.cashTrip !== undefined || staff.status === 'at-counter'),
      )
      .map((staff) => counterInfo(branch, staff.counterId as string))
      .filter((info): info is CounterInfo => info !== null && info.kind === kind)
      .sort((a, b) => numberFromId(a.counterId) - numberFromId(b.counterId));
  }
  const role = kind === 'desk' ? 'loan-officer' : 'teller';
  return branch.staff
    .filter(
      (staff) =>
        staff.role === role &&
        staff.counterId !== null &&
        ((staff.status !== 'off-shift' &&
          staff.status !== 'no-counter' &&
          staff.status !== 'unpaid') ||
          staff.cashTrip !== undefined) &&
        !staff.fired,
    )
    .map((staff) => counterInfo(branch, staff.counterId as string))
    .filter((info): info is CounterInfo => info !== null && info.kind === kind)
    .sort((a, b) => numberFromId(a.counterId) - numberFromId(b.counterId));
}

function queueLoad(branch: Branch, counterId: string): number {
  return branch.customers.filter(
    (customer) => customer.counterId === counterId && customer.status !== 'leaving',
  ).length;
}
function chooseCounter(branch: Branch, counters: readonly CounterInfo[]): CounterInfo | null {
  let best: CounterInfo | null = null;
  let bestLoad = 0;
  for (const counter of counters) {
    const load = queueLoad(branch, counter.counterId);
    if (
      best === null ||
      load < bestLoad ||
      (load === bestLoad && numberFromId(counter.counterId) < numberFromId(best.counterId))
    ) {
      best = counter;
      bestLoad = load;
    }
  }
  return best;
}

function orderedQueueCustomers(branch: Branch, counterId: string): Customer[] {
  return branch.customers
    .filter((customer) => customer.counterId === counterId && customer.status !== 'leaving')
    .sort((a, b) => {
      const aq = a.queueOrdinal ?? Number.MAX_SAFE_INTEGER;
      const bq = b.queueOrdinal ?? Number.MAX_SAFE_INTEGER;
      if (aq !== bq) return aq - bq;
      if (a.arrivedTick !== b.arrivedTick) return a.arrivedTick - b.arrivedTick;
      return numberFromId(a.id) - numberFromId(b.id);
    });
}

function queuePosition(info: CounterInfo, index: number): TilePosition {
  return info.queueTiles[Math.min(index, info.queueTiles.length - 1)] ?? info.first;
}

function assignQueueOrdinal(world: World, customer: Customer): void {
  customer.queueOrdinal = world.nextCustomerQueueNumber;
  world.nextCustomerQueueNumber += 1;
}

function interruptService(customer: Customer): void {
  customer.serviceStartedTick = null;
  customer.serviceDurationTicks = null;
  if (customer.status === 'being-served') customer.status = 'queuing';
}

function beginLeaving(customer: Customer, world: World): void {
  if (customer.status === 'leaving') return;
  customer.status = 'leaving';
  customer.counterId = null;
  interruptService(customer);
  customer.leavingSinceTick = world.tick;
  customer.unstaffedSinceTick = null;
  customer.queueRouteFailedSinceTick = null;
  resetPath(customer);
}

function completeService(world: World, branch: Branch, customer: Customer): void {
  if (isLoanApplicant(customer)) {
    customer.served = true;
    world.loanFiguresToday.interviewed += 1;
    const officer =
      customer.counterId === null
        ? undefined
        : servingStaff(branch, customer.counterId, 'loan-officer');
    decideLoanApplication(
      world,
      customer.borrowerId,
      officer !== undefined && 'accuracy' in officer.ratings ? officer.ratings.accuracy : 50,
      customer.transactionAmount > 0 ? customer.transactionAmount : undefined,
    );
    beginLeaving(customer, world);
    return;
  }
  const refusalsBefore = world.customerFiguresToday.withdrawalsRefused;
  completeCustomerTransaction(world, branch, customer);
  if (world.customerFiguresToday.withdrawalsRefused > refusalsBefore) {
    adjustAccountMood(world, customer.accountId, -40);
  } else if (customer.waitedTicks <= 5) {
    adjustAccountMood(world, customer.accountId, 5);
  } else if (customer.waitedTicks > 10) {
    adjustAccountMood(world, customer.accountId, -5);
  }
  customer.served = true;
  world.customerFiguresToday.served += 1;
  world.customerFiguresToday.totalWaitMinutes += customer.waitedTicks;
  world.customerFiguresToday.averageWaitMinutes =
    world.customerFiguresToday.totalWaitMinutes / world.customerFiguresToday.served;
  beginLeaving(customer, world);
}

export function rollCustomerDailyFigures(world: World): void {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  if (minute !== 0) return;
  world.customerFiguresYesterday = { ...world.customerFiguresToday };
  world.customerFiguresToday = emptyCustomerDailyFigures();
  world.closingQueuePeakYesterday = Object.values(world.closingQueuePeaksToday).reduce(
    (peak, branchPeak) => Math.max(peak, branchPeak),
    0,
  );
  world.closingQueuePeaksToday = {};
  // The daily cash limit is per account per day: midnight starts a clean slate.
  for (const account of world.savingsAccounts) account.cashPaidTodayPence = 0;

  // Deposit movement history: roll today's tallies into the 7-day window.
  const todayNum = worldTimeAtTick(world.tick).day - 1;
  for (const product of ['savings', 'current'] as const) {
    const tally = world.town.depositMovementToday[product];
    world.town.depositMovementHistory.push({
      day: todayNum,
      product,
      opened: tally.opened,
      closed: tally.closed,
      paidInPence: tally.paidInPence,
      withdrawnPence: tally.withdrawnPence,
      closedPence: tally.closedPence,
    });
    tally.opened = 0;
    tally.closed = 0;
    tally.paidInPence = 0;
    tally.withdrawnPence = 0;
    tally.closedPence = 0;
  }
  const cutoff = todayNum - 6;
  world.town.depositMovementHistory = world.town.depositMovementHistory.filter(
    (entry) => entry.day >= cutoff,
  );
  for (const branch of world.branches) {
    branch.withdrawnHistoryPence.push(branch.withdrawnTodayPence);
    if (branch.withdrawnHistoryPence.length > 7) {
      branch.withdrawnHistoryPence.shift();
    }
    branch.withdrawnTodayPence = toMoney(0);
  }
  world.loanFiguresYesterday = { ...world.loanFiguresToday };
  world.loanFiguresToday = emptyLoanDailyFigures();
  world.lendingFiguresYesterday = { ...world.lendingFiguresToday };
  world.lendingFiguresToday = emptyLendingDailyFigures();
}

interface VisitSpec {
  visitType: Customer['visitType'];
  product: Customer['product'];
  accountId: string | null;
  borrowerId: string | null;
  residentId: string | null;
  person: Person;
  transactionType: Customer['transactionType'];
  transactionAmount: Customer['transactionAmount'];
}

function servingStaff(branch: Branch, counterId: string, role: 'teller' | 'loan-officer') {
  return branch.staff.find(
    (staff) =>
      staff.role === role &&
      staff.counterId === counterId &&
      staff.status === 'at-counter' &&
      staff.cashTrip === undefined &&
      !staff.fired,
  );
}

/**
 * Friendliness attaches as the integer average rating of tellers paid and not
 * fired today: the visible service atmosphere of the shift, rather than a
 * hidden per-interaction reroll. No extra randomness is consumed.
 */
function tellerShiftFriendliness(world: World, branch: Branch): number {
  const day = worldTimeAtTick(world.tick).day;
  const onDuty = branch.staff.filter(
    (staff) => staff.role === 'teller' && staff.paidDay === day && !staff.fired,
  );
  if (onDuty.length === 0) return 50;
  const total = onDuty.reduce(
    (sum, staff) => sum + ('friendliness' in staff.ratings ? staff.ratings.friendliness : 50),
    0,
  );
  return Math.floor(total / onDuty.length);
}

function patienceTicks(world: World, branch: Branch, visit: VisitSpec): number {
  let patience =
    visit.visitType === 'loan'
      ? LOAN_MIN_PATIENCE_TICKS + Math.floor(nextPrng(world.prng) * LOAN_PATIENCE_SPAN_TICKS)
      : CUSTOMER_MIN_PATIENCE_TICKS +
        Math.floor(nextPrng(world.prng) * CUSTOMER_PATIENCE_SPAN_TICKS);
  if (visit.visitType !== 'loan') {
    patience = scalePatienceTicks(patience, tellerShiftFriendliness(world, branch));
  }
  return visit.person.personality === 'impatient' ? Math.ceil(patience * 0.6) : patience;
}

type SpawnVisitFailure =
  'no-usable-workstation' | 'no-staffed-workstation' | 'no-place' | 'no-route';

function joinersInside(world: World): number {
  return world.branches.reduce(
    (total, branch) =>
      total +
      branch.customers.filter((customer) => customer.visitType === 'joiner' && !customer.served)
        .length,
    0,
  );
}

function joinerHasRoom(world: World): boolean {
  return world.savingsAccounts.length + joinersInside(world) < getSavingsAccountMaximum(world);
}

function freeWorkstations(branch: Branch, staffed: readonly CounterInfo[]): CounterInfo[] {
  return staffed.filter((info) => queueLoad(branch, info.counterId) < info.queueTiles.length);
}

function spawnVisit(world: World, branch: Branch, visit: VisitSpec): SpawnVisitFailure | null {
  const kind = visit.visitType === 'loan' ? 'desk' : 'counter';
  const usable = kind === 'desk' ? getUsableLoanDesks(branch) : getUsableCounters(branch);
  if (usable.length === 0) {
    recordTurnedAway(world, visit);
    return 'no-usable-workstation';
  }
  const staffed = spawnStaffedWorkstations(branch, kind);
  if (staffed.length === 0) {
    recordTurnedAway(world, visit);
    return 'no-staffed-workstation';
  }
  // Loan applicants need a free waiting place: one applicant per place,
  // counting those still walking to it. Counter queues are uncapped.
  const pool = kind === 'desk' ? freeWorkstations(branch, staffed) : [...staffed];
  const chosen = chooseCounter(branch, pool);
  if (chosen === null) {
    recordTurnedAway(world, visit);
    return 'no-place';
  }
  const access: MovementAccess = kind === 'desk' ? 'loan-applicant' : 'customer';
  // A loan applicant targets their own waiting place at the end of the line;
  // counter customers head for the front and are re-targeted as the queue moves.
  const placeIndex = kind === 'desk' ? queueLoad(branch, chosen.counterId) : 0;
  const target = kind === 'desk' ? queuePosition(chosen, placeIndex) : chosen.first;
  const spawnOptions: MovementOptions | undefined =
    kind === 'desk'
      ? {
          extraPassable: new Set(
            [applicantChairKey(branch, chosen.counterId)].filter(
              (chairKey): chairKey is string => chairKey !== null,
            ),
          ),
          enterableOfficeKeys: usableOfficeKeys(branch),
        }
      : undefined;
  // One reverse flood fill from the workstation gives every bottom-tile distance in a
  // single search; undirected movement makes these the entry route lengths.
  const pavement = usesPavement(branch);
  let start: TilePosition | undefined;
  let path: TilePosition[] | null;
  let arrivalEnd: 'north' | 'south' = 'south';
  let pavementRoute = true;
  if (pavement) {
    // High Street: spawn beyond a pavement end and walk in through the west
    // edge. With no open crossing the person still spawns — they gather at
    // the west edge, wait out their patience and give up rather than being
    // silently turned away.
    arrivalEnd = rollArrivalEnd(world);
    const choice = chooseArrivalCrossing(branch, target, access, arrivalEnd, spawnOptions);
    pavementRoute = choice !== null;
    start = spawnPosition(arrivalEnd, branch.grid.height);
    path = [];
  } else {
    const targetDistances = distancesFromPositions(branch, [target], access, spawnOptions);
    const starts = bottomGoals(branch);
    const shortest = Math.min(
      ...starts.map((s) => targetDistances.get(key(s)) ?? Number.POSITIVE_INFINITY),
    );
    const candidates = starts.filter((s) => {
      const distance = targetDistances.get(key(s));
      return distance !== undefined && distance <= shortest + CUSTOMER_ENTRY_EXTRA_STEPS;
    });
    start = candidates[Math.floor(nextPrng(world.prng) * Math.max(1, candidates.length))];
    path = start === undefined ? null : findPath(branch, start, target, access, spawnOptions);
    if (start === undefined || path === null) {
      recordTurnedAway(world, visit);
      return 'no-route';
    }
  }
  const customer: Customer = {
    id: `customer-${world.nextCustomerNumber}`,
    x: start.x,
    y: start.y,
    status: 'walking-in',
    counterId: chosen.counterId,
    arrivedTick: world.tick,
    queueOrdinal: null,
    waitedTicks: 0,
    patienceRemainingTicks: patienceTicks(world, branch, visit),
    serviceStartedTick: null,
    serviceDurationTicks: null,
    served: false,
    joinerLossCounted: false,
    visitType: visit.visitType,
    product: visit.product,
    accountId: visit.accountId,
    borrowerId: visit.borrowerId,
    residentId: visit.residentId,
    person: visit.person,
    transactionType: visit.transactionType,
    transactionAmount: visit.transactionAmount,
    path: path ?? [],
    pathTargetX: pavement && !pavementRoute ? null : target.x,
    pathTargetY: pavement && !pavementRoute ? null : target.y,
    pathLayoutRevision: branch.layoutRevision,
    arrivalEnd,
    departureEnd: null,
    routeFailedLayoutRevision: -1,
    routeFailedTargetX: null,
    routeFailedTargetY: null,
    leavingSinceTick: null,
    unstaffedSinceTick: null,
    queueRouteFailedSinceTick: null,
  };
  world.nextCustomerNumber += 1;
  branch.customers.push(customer);
  recordArrived(world, visit.visitType);
  return null;
}

function randomBranch(world: World, branches: readonly Branch[]): Branch | null {
  if (branches.length === 0) return null;
  return branches[Math.floor(nextPrng(world.prng) * branches.length)] ?? null;
}

function failedCounterVisit(
  world: World,
  visit: VisitSpec,
  failure: SpawnVisitFailure | null,
): void {
  if (failure === null) return;
  if (visit.visitType === 'joiner') world.customerFiguresToday.accountsLost += 1;
  // Shut doors are refusing to pay: a withdrawal visit that cannot reach a
  // staffed counter counts as refused (and turned away, like every failed
  // visit). Otherwise a bank could fire every teller mid-run and trap
  // deposits at no trust cost.
  if (
    (visit.transactionType === 'withdraw' || visit.transactionType === 'close') &&
    failure !== 'no-place'
  ) {
    world.customerFiguresToday.withdrawalsRefused += 1;
    // The same solvency standard as the service-time refusal: the payment is
    // missed when the bank's total cash could not have covered it, wherever
    // the attempt died. Without this a bank whose staff have all walked out
    // unpaid becomes insolvency-immune — no wages to miss, no services to
    // fail — which is exactly the trap the refusal counting itself exists to
    // prevent.
    if (getCashBalance(world) < visit.transactionAmount) noteMissedWithdrawal(world);
  }
}

function spawnCounterVisit(world: World, branch: Branch, visit: VisitSpec): void {
  failedCounterVisit(world, visit, spawnVisit(world, branch, visit));
}

function spawnPendingVisit(world: World, pending: World['town']['pendingVisits'][number]): void {
  if (pending.kind === 'joiner') {
    const branch = randomBranch(
      world,
      world.branches.filter((candidate) => candidate.opened && hasUsableVault(candidate)),
    );
    if (branch === null || !joinerHasRoom(world)) {
      world.customerFiguresToday.accountsLost += 1;
      return;
    }
    spawnCounterVisit(world, branch, {
      visitType: 'joiner',
      product: pending.product,
      accountId: null,
      borrowerId: null,
      residentId: pending.residentId,
      person: pending.person,
      transactionType: 'open',
      transactionAmount: firstDepositAmount(world, pending.product),
    });
    return;
  }

  const account = world.savingsAccounts.find((candidate) => candidate.id === pending.accountId);
  if (account === undefined) return;
  if (pending.kind === 'leaver' && !account.leaving) return;
  if (pending.kind === 'part-move') {
    // A part move is pointless once the account is leaving anyway, and impossible
    // once it is empty; otherwise it is an ordinary withdrawal visit carrying
    // the amount decided at midnight, capped at what is still there.
    if (account.leaving || account.balance <= 0) return;
    // The same overlap rule routine visits follow: while a customer for this
    // account is already in a branch, the part move does not set off. The
    // service-time cap is what actually prevents overdrawing; this keeps the
    // holder out of two queues at once. It consumes no randomness — the skip
    // happens before the branch draw — so games without the overlap are
    // bit-identical either way.
    if (
      world.branches.some((branch) =>
        branch.customers.some((customer) => customer.accountId === account.id),
      )
    )
      return;
    const branch = randomBranch(
      world,
      world.branches.filter((candidate) => candidate.opened),
    );
    if (branch === null) return;
    spawnCounterVisit(world, branch, {
      visitType: 'part-move',
      product: account.product,
      accountId: account.id,
      borrowerId: null,
      residentId: account.residentId,
      person: account.person,
      transactionType: 'withdraw',
      transactionAmount: toMoney(Math.min(pending.amountPence ?? 0, account.balance)),
    });
    return;
  }
  if (
    pending.kind === 'cash-draw' ||
    pending.kind === 'cash-payin' ||
    pending.kind === 'savings-withdrawal' ||
    pending.kind === 'saving-payin' ||
    pending.kind === 'drop-in' ||
    pending.kind === 'balance-check'
  ) {
    // A reasoned money visit: the amount was decided at midnight and is capped
    // again at what is still there — a leaver closure in between can only
    // shrink the balance. Pointless once the account is leaving or empty, and
    // never doubled up while the holder is already in a branch.
    if (account.leaving) return;
    const paysIn =
      pending.kind === 'cash-payin' ||
      pending.kind === 'saving-payin' ||
      pending.kind === 'drop-in' ||
      pending.kind === 'balance-check';
    if (!paysIn && account.balance <= 0) return;
    if (
      world.branches.some((branch) =>
        branch.customers.some((customer) => customer.accountId === account.id),
      )
    )
      return;
    const branch = randomBranch(
      world,
      world.branches.filter((candidate) => candidate.opened),
    );
    if (branch === null) return;
    spawnCounterVisit(world, branch, {
      visitType: pending.kind,
      product: account.product,
      accountId: account.id,
      borrowerId: null,
      residentId: account.residentId,
      person: account.person,
      transactionType: paysIn ? 'deposit' : 'withdraw',
      transactionAmount: paysIn
        ? toMoney(pending.kind === 'balance-check' ? 0 : (pending.amountPence ?? 0))
        : toMoney(Math.min(pending.amountPence ?? 0, account.balance)),
    });
    return;
  }
  const isCollection = pending.kind === 'collection';
  const booking = isCollection
    ? world.branches
        .flatMap((candidate) => candidate.withdrawalBookings)
        .find((candidate) => candidate.accountId === account.id)
    : undefined;
  const branch = isCollection
    ? world.branches.find((candidate) => candidate.id === booking?.branchId && candidate.opened)
    : randomBranch(
        world,
        world.branches.filter((candidate) => candidate.opened),
      );
  if (branch === null || branch === undefined) return;
  spawnCounterVisit(world, branch, {
    visitType: isCollection ? 'collection' : 'leaver',
    product: account.product,
    accountId: account.id,
    borrowerId: null,
    residentId: account.residentId,
    person: account.person,
    transactionType: isCollection && booking !== undefined && !booking.close ? 'withdraw' : 'close',
    transactionAmount:
      isCollection && booking !== undefined && !booking.close
        ? booking.amountPence
        : account.balance,
  });
}

/** Spawns bank-wide scheduled, routine and loan visits for one tick. */
export function spawnBankArrivals(world: World): void {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  if (minute < CUSTOMER_ARRIVAL_START_MINUTE || minute >= CUSTOMER_ARRIVAL_END_MINUTE) return;
  const openedBranches = world.branches.filter((branch) => branch.opened);
  const peak = minute >= CUSTOMER_PEAK_START_MINUTE && minute < CUSTOMER_PEAK_END_MINUTE;
  const timeMultiplier = peak ? 2 : 1;

  const due = world.town.pendingVisits.filter((visit) => visit.minute === minute);
  if (due.length > 0) {
    world.town.pendingVisits = world.town.pendingVisits.filter((visit) => visit.minute !== minute);
    for (const visit of due) spawnPendingVisit(world, visit);
  }

  // Prototype (second study): a part-time branch spawns no customers on its
  // closed days — the whole demand stream waits for an open day or is lost,
  // which is exactly what the ladder measurement is for.
  if (oneClockEconomy() && !oneClockBranchOpen(worldTimeAtTick(world.tick).day)) return;
  const dayMultiplier = visitDayMultiplier(world);
  // Population-driven loan demand: each in-market resident independently
  // decides whether today is the day they apply. Demand is uncertain because
  // flag composition is hidden, and finite because flag-holders deplete.
  // Register order is the canonical iteration order, and non-borrowers skip
  // before any draw, so filtering first would leave the sequence unchanged.
  // Population-driven loan demand: each in-market resident independently
  // decides whether today is the day they apply, then chooses a lender. The
  // roll itself is unconditional on the player's service — the town wants
  // loans whether or not you sell them — but choosing you only spawns a
  // visit when you actually offer personal loans; when your service is off
  // you are not in the choice set at all and the whole market goes to
  // Castlegate.
  {
    const perTickChanceBase =
      (BORROWER_DAILY_VISIT_PROBABILITY / CUSTOMER_ARRIVAL_WEIGHTED_MINUTES) *
      timeMultiplier *
      dayMultiplier;
    const loanedIds = new Set<string>();
    for (const loan of world.loans) {
      if (loan.borrowerId !== null) loanedIds.add(loan.borrowerId);
    }
    for (const loan of world.town.rival.loans) {
      loanedIds.add(loan.borrowerId);
    }
    const inBankIds = new Set<string>();
    for (const branch of world.branches) {
      for (const customer of branch.customers) {
        if (customer.borrowerId !== null) inBankIds.add(customer.borrowerId);
      }
    }
    const serviceSummary = townServiceSummary(world.town.serviceHistory);
    // The flag mirror lists exactly the flagged positions in register order,
    // so iterating it draws in precisely the order the whole-register scan
    // would — the scan's content without the scan's cost.
    for (const position of world.town.borrowerFlaggedPositions) {
      const resident = world.town.residents[position];
      if (resident === undefined) continue;
      if (inBankIds.has(resident.id)) continue;
      if (!isResidentInMarket(world, resident, loanedIds)) continue;
      // Prototype (second study): need arrives per borrower over years at a
      // livelihood-keyed annual rate instead of the compressed clock's flat
      // daily probability. Same single draw per eligible resident either
      // way — only the threshold it is compared against moves.
      const perTickChance = oneClockEconomy()
        ? ((ONE_CLOCK_NEED_PER_YEAR[resident.person.livelihood] ??
            ONE_CLOCK_NEED_FALLBACK_PER_YEAR) /
            365 /
            CUSTOMER_ARRIVAL_WEIGHTED_MINUTES) *
          timeMultiplier *
          dayMultiplier
        : perTickChanceBase;
      if (nextPrng(world.prng) >= perTickChance) continue;
      // The lender choice. When the player does not lend at all, everything
      // goes to the society without a draw — there is no choice to make.
      // Otherwise a fresh setback may send the resident straight to the
      // other bank; failing that the logit scores both banks. The setback is
      // consumed either way — it moves one application, not every one
      // forever.
      let lender: 'you' | 'castlegate';
      if (!world.services['personal-loans']) {
        lender = 'castlegate';
      } else {
        const setback = resident.lastLoanSetback;
        if (setback !== null) resident.lastLoanSetback = null;
        // Prototype (second study): when the fee-visibility lever is on, the
        // arrangement fee enters the borrower's cost of credit annualised
        // over the middle term — the comparison a real borrower makes when
        // the fee is printed next to the rate. Castlegate charges none.
        const yourComparisonBps =
          oneClockEconomy() && ONE_CLOCK_LEVERS.arrangementFeeInChoice
            ? world.loanRatesBps.low +
              oneClockAnnualisedFeeBps(ONE_CLOCK_LEVERS.arrangementFeeBps, 24)
            : world.loanRatesBps.low;
        lender = chooseLenderForDemand(
          world.lenderChoicePrng,
          {
            yourAdvertisedBps: yourComparisonBps,
            rivalAdvertisedBps: world.town.rivalLoanRatesBps.low,
            homeBank: resident.bank,
            personality: resident.person.personality,
            trust: world.town.trust,
            yourService: serviceSummary.service,
          },
          setback?.lender ?? null,
          LENDER_RETRY_CHANCE[resident.person.personality],
        );
      }
      if (lender === 'castlegate') {
        decideRivalLoanApplication(world, resident);
        continue;
      }
      const branch = randomBranch(world, openedBranches);
      if (branch === null) continue;
      spawnVisit(world, branch, {
        visitType: 'loan',
        product: null,
        accountId: null,
        borrowerId: resident.id,
        residentId: resident.id,
        person: resident.person,
        transactionType: 'none',
        transactionAmount: toMoney(
          populationAskPence(
            resident,
            world.localEconomy.condition,
            unitHash(world.seed, 41, residentNumber(resident), world.tick),
          ),
        ),
      });
    }
  }
}

function assignToWorkstation(customer: Customer, workstation: CounterInfo): void {
  customer.counterId = workstation.counterId;
  customer.unstaffedSinceTick = null;
  customer.status = 'walking-in';
  customer.queueRouteFailedSinceTick = null;
  customer.queueOrdinal = null;
  resetPath(customer);
}

function deskQueueIndex(branch: Branch, customer: Customer): number {
  if (customer.counterId === null) return -1;
  return orderedQueueCustomers(branch, customer.counterId).findIndex(
    (candidate) => candidate.id === customer.id,
  );
}

/** Reassigns loan applicants who lose their waiting place, enforcing one per place. */
function updateLoanAssignments(
  world: World,
  branch: Branch,
  candidates: readonly Customer[],
  staffedDesks: readonly CounterInfo[],
): void {
  const staffedIds = new Set(staffedDesks.map((desk) => desk.counterId));
  const usableDesks = getUsableLoanDesks(branch)
    .map(({ desk }) => counterInfo(branch, desk.id))
    .filter((info): info is CounterInfo => info !== null);

  for (const customer of candidates) {
    if (customer.status === 'leaving' || !isLoanApplicant(customer)) continue;
    const info = customer.counterId !== null ? counterInfo(branch, customer.counterId) : null;
    const staffed = info !== null && staffedIds.has(info.counterId);
    const index = info !== null ? deskQueueIndex(branch, customer) : -1;
    if (staffed && info !== null && index >= 0 && index < info.queueTiles.length) {
      customer.unstaffedSinceTick = null;
      continue;
    }

    // The applicant lost their place: layout change, a shrinking line, or the
    // officer leaving the desk. Detach before measuring line lengths elsewhere.
    interruptService(customer);
    const previousInfo = info;
    customer.counterId = null;

    const nextStaffed = chooseCounter(branch, freeWorkstations(branch, staffedDesks));
    if (nextStaffed !== null) {
      assignToWorkstation(customer, nextStaffed);
      continue;
    }
    if (staffedDesks.length > 0) {
      // Staffed desks exist but every place is taken.
      recordGaveUp(world, customer);
      beginLeaving(customer, world);
      continue;
    }

    // No desk is staffed: wait in a usable desk line, still one per place.
    let waiting = false;
    if (
      previousInfo !== null &&
      index >= 0 &&
      index < previousInfo.queueTiles.length &&
      usableDesks.some((desk) => desk.counterId === previousInfo.counterId)
    ) {
      customer.counterId = previousInfo.counterId;
      waiting = true;
    } else {
      const waitDesk = chooseCounter(branch, freeWorkstations(branch, usableDesks));
      if (waitDesk !== null) {
        assignToWorkstation(customer, waitDesk);
        waiting = true;
      }
    }
    if (!waiting) {
      // Nowhere unique to wait: no usable line has a free place.
      recordGaveUp(world, customer);
      beginLeaving(customer, world);
      continue;
    }
    if (customer.unstaffedSinceTick === null) customer.unstaffedSinceTick = world.tick;
    if (world.tick - customer.unstaffedSinceTick >= CUSTOMER_UNSTAFFED_WAIT_TICKS) {
      recordGaveUp(world, customer);
      beginLeaving(customer, world);
    }
  }
}

function updateAssignments(world: World, branch: Branch): void {
  const staffedCountersList = staffedWorkstations(branch, 'counter');
  const staffedDesks = staffedWorkstations(branch, 'desk');
  const staffedIds = {
    counter: new Set(staffedCountersList.map((counter) => counter.counterId)),
  };
  // Counters whose teller is away on a cash trip are paused, not abandoned:
  // the customer watched the teller walk off to the vault and can see they are
  // coming back, so the hopeless-queue clock does not run. Service still
  // interrupts — nothing progresses while the counter is physically empty —
  // and if the trip never completes the ordinary patience clock does the
  // giving up instead, which is the deadlock emerging honestly.
  const trippingCounterIds = new Set(
    branch.staff
      .filter((staff) => staff.cashTrip !== undefined && staff.counterId !== null && !staff.fired)
      .map((staff) => staff.counterId as string),
  );
  const candidates = [...branch.customers].sort((a, b) => {
    const aq = a.queueOrdinal ?? Number.MAX_SAFE_INTEGER;
    const bq = b.queueOrdinal ?? Number.MAX_SAFE_INTEGER;
    if (aq !== bq) return aq - bq;
    return numberFromId(a.id) - numberFromId(b.id);
  });
  for (const customer of candidates) {
    if (customer.status === 'leaving' || isLoanApplicant(customer)) continue;
    if (customer.counterId !== null && staffedIds.counter.has(customer.counterId)) {
      customer.unstaffedSinceTick = null;
      continue;
    }
    if (customer.counterId !== null && trippingCounterIds.has(customer.counterId)) {
      interruptService(customer);
      customer.unstaffedSinceTick = null;
      continue;
    }
    interruptService(customer);
    customer.counterId = null;
    const next = chooseCounter(branch, staffedCountersList);
    if (next !== null) {
      assignToWorkstation(customer, next);
    } else {
      if (customer.unstaffedSinceTick === null) customer.unstaffedSinceTick = world.tick;
      if (world.tick - customer.unstaffedSinceTick >= CUSTOMER_UNSTAFFED_WAIT_TICKS) {
        recordGaveUp(world, customer);
        beginLeaving(customer, world);
      }
    }
  }
  updateLoanAssignments(world, branch, candidates, staffedDesks);
}

function updateWaitingAndPatience(world: World, branch: Branch): void {
  for (const customer of branch.customers) {
    if (customer.status !== 'queuing' || customer.serviceStartedTick !== null) continue;
    customer.waitedTicks += 1;
    customer.patienceRemainingTicks -= 1;
    if (customer.patienceRemainingTicks <= 0) {
      recordGaveUp(world, customer);
      beginLeaving(customer, world);
    }
  }
}

/**
 * One off-plot pavement step for a walking-in customer on High Street. With a
 * route the person walks the corridor to their crossing and steps east onto
 * the plot; without one they gather at the inner pavement column nearest the
 * target row, wait out their patience and give up — counting down honestly
 * and re-checking for an opening every tick.
 */
function stepPavementArrivalFor(
  world: World,
  branch: Branch,
  customer: Customer,
  target: TilePosition,
  access: MovementAccess,
  options?: MovementOptions,
): void {
  const waiting = customer.pathTargetX === null;
  const choice = chooseArrivalCrossing(branch, target, access, customer.arrivalEnd, options);
  if (waiting && choice === null) {
    // No open crossing anywhere: walk to the waiting spot and wait there.
    const waitRow = Math.min(Math.max(target.y, 0), branch.grid.height - 1);
    if (customer.x === PAVEMENT_INNER_X && customer.y === waitRow) {
      customer.patienceRemainingTicks -= 1;
      if (customer.patienceRemainingTicks <= 0) {
        recordGaveUp(world, customer);
        beginLeaving(customer, world);
      }
      return;
    }
    if (customer.y !== waitRow) {
      customer.y += Math.sign(waitRow - customer.y);
    } else if (customer.x < PAVEMENT_INNER_X) {
      customer.x += 1;
    }
    return;
  }
  if (choice === null) {
    // The crossing was walled mid-walk: drop into accumulation mode.
    customer.pathTargetX = null;
    customer.pathTargetY = null;
    resetPath(customer);
    return;
  }
  if (waiting) {
    // An opening appeared: commit to walking in through it.
    customer.pathTargetX = target.x;
    customer.pathTargetY = target.y;
  }
  stepPavementArrival(customer, choice.crossing.y);
}

function updateQueuesAndService(world: World, branch: Branch): void {
  const staffedCountersList = staffedWorkstations(branch, 'counter');
  const staffedDesks = staffedWorkstations(branch, 'desk');
  const staffed = [...staffedCountersList, ...staffedDesks];
  const staffedIds = new Set(staffed.map((counter) => counter.counterId));
  // Loan applicants keep their places while a desk is unstaffed, so desk lines
  // move at every usable desk with applicants; only staffed ones serve.
  const activeDesks = getUsableLoanDesks(branch)
    .map(({ desk }) => counterInfo(branch, desk.id))
    .filter(
      (info): info is CounterInfo =>
        info !== null &&
        branch.customers.some(
          (customer) => customer.counterId === info.counterId && customer.status !== 'leaving',
        ),
    );
  // Counter queues move at every usable counter with customers, not just
  // staffed ones: a walking-in customer cannot see that the counter is empty,
  // so people keep walking to their queue place whether the teller is seated,
  // away on a cash trip, or simply absent — exactly like loan desks below.
  // Only staffed workstations serve, further down.
  const activeCounters = getUsableCounters(branch)
    .map(({ counter }) => counterInfo(branch, counter.id))
    .filter(
      (info): info is CounterInfo =>
        info !== null &&
        branch.customers.some(
          (customer) => customer.counterId === info.counterId && customer.status !== 'leaving',
        ),
    );
  const movementWorkstations = [...staffedCountersList];
  for (const counter of activeCounters) {
    if (!movementWorkstations.some((info) => info.counterId === counter.counterId)) {
      movementWorkstations.push(counter);
    }
  }
  for (const desk of activeDesks) {
    if (!movementWorkstations.some((info) => info.counterId === desk.counterId)) {
      movementWorkstations.push(desk);
    }
  }

  // Service is valid only for the customer first in the order at the first queue tile.
  for (const customer of branch.customers) {
    if (customer.status !== 'being-served' || customer.counterId === null) continue;
    if (!staffedIds.has(customer.counterId)) {
      interruptService(customer);
      continue;
    }
    const customers = orderedQueueCustomers(branch, customer.counterId);
    const info = staffed.find((counter) => counter.counterId === customer.counterId);
    const firstPosition = info === undefined ? null : queuePosition(info, 0);
    if (
      customers[0]?.id !== customer.id ||
      firstPosition === null ||
      customer.x !== firstPosition.x ||
      customer.y !== firstPosition.y
    ) {
      interruptService(customer);
    }
  }

  for (const info of movementWorkstations) {
    const customers = orderedQueueCustomers(branch, info.counterId);
    customers.forEach((customer, index) => {
      if (customer.status !== 'walking-in' && customer.status !== 'queuing') return;
      // Counter queues bunch at the end of the line; loan applicants never
      // share a place, so overflow applicants wait for reassignment instead.
      if (info.kind === 'desk' && index >= info.queueTiles.length) return;
      const target = queuePosition(info, index);
      if (inPavementWalk(branch, customer)) {
        stepPavementArrivalFor(
          world,
          branch,
          customer,
          target,
          customerAccess(customer),
          movementOptionsFor(branch, customer),
        );
        return;
      }
      moveToward(
        branch,
        customer,
        target,
        customerAccess(customer),
        movementOptionsFor(branch, customer),
      );
      if (customer.x === target.x && customer.y === target.y) {
        if (customer.queueOrdinal === null) assignQueueOrdinal(world, customer);
        customer.status = 'queuing';
        customer.queueRouteFailedSinceTick = null;
      } else {
        if (customer.queueOrdinal === null) customer.status = 'walking-in';
        if (routeFailureMatches(customer, branch, target)) {
          if (customer.queueRouteFailedSinceTick === null) {
            customer.queueRouteFailedSinceTick = world.tick;
          }
          if (world.tick - customer.queueRouteFailedSinceTick >= CUSTOMER_UNSTAFFED_WAIT_TICKS) {
            recordGaveUp(world, customer);
            beginLeaving(customer, world);
          }
        } else {
          customer.queueRouteFailedSinceTick = null;
        }
      }
    });

    // Only staffed workstations serve.
    if (!staffedIds.has(info.counterId)) continue;
    const orderedAfterMovement = orderedQueueCustomers(branch, info.counterId);
    const first = orderedAfterMovement[0];
    if (first === undefined || first.status === 'leaving') continue;
    const firstPosition = queuePosition(info, 0);
    const atFirst = first.x === firstPosition.x && first.y === firstPosition.y;
    if (!atFirst) {
      interruptService(first);
      continue;
    }
    if (first.queueOrdinal === null) assignQueueOrdinal(world, first);
    if (first.serviceStartedTick === null) {
      first.serviceStartedTick = world.tick;
      const loanService = isLoanApplicant(first);
      const baseDurationTicks = loanService
        ? LOAN_MIN_INTERVIEW_TICKS + Math.floor(nextPrng(world.prng) * LOAN_INTERVIEW_SPAN_TICKS)
        : CUSTOMER_MIN_SERVICE_TICKS +
          Math.floor(nextPrng(world.prng) * CUSTOMER_SERVICE_SPAN_TICKS);
      const server = servingStaff(branch, info.counterId, loanService ? 'loan-officer' : 'teller');
      first.serviceDurationTicks = scaleStaffDurationTicks(
        baseDurationTicks,
        server?.ratings.speed ?? 50,
      );
      first.status = 'being-served';
    }
    if (
      first.serviceDurationTicks !== null &&
      world.tick - first.serviceStartedTick >= first.serviceDurationTicks
    ) {
      completeService(world, branch, first);
    }
  }
}

function updateClosing(world: World, branch: Branch): void {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  if (minute < SHIFT_END_MINUTE) return;
  for (const customer of branch.customers) {
    if (customer.status !== 'leaving' && !customer.served) {
      if (isLoanApplicant(customer)) world.loanFiguresToday.unservedAtClosing += 1;
      else {
        world.customerFiguresToday.unservedAtClosing += 1;
        adjustAccountMood(world, customer.accountId, -25);
      }
      recordJoinerLost(world, customer);
      beginLeaving(customer, world);
    }
  }
}

/** Reconciles customer references and positions immediately after a layout-changing command. */
export function reconcileCustomersAfterLayoutChange(world: World, branch: Branch): void {
  for (const customer of branch.customers) {
    const workstationType = isLoanApplicant(customer) ? 'desk' : 'teller-counter';
    if (
      customer.counterId !== null &&
      !branch.items.some((item) => item.id === customer.counterId && item.type === workstationType)
    ) {
      customer.counterId = null;
      interruptService(customer);
      resetPath(customer);
    }
    if (customer.status === 'leaving' || customer.x < 0 || customer.y < 0) continue;
    if (isLoanApplicant(customer)) {
      const options = loanApplicantOptions(branch, customer);
      if (!customerTileWalkable(branch, customer.x, customer.y, false, true, options)) {
        // Sealed or blocked tile: no queue is reachable from here, so the only
        // sane resolution is to leave. Walls and items can never be placed on
        // occupied tiles, so exit pathing always escapes.
        if (!customer.served) recordGaveUp(world, customer);
        beginLeaving(customer, world);
        continue;
      }
      // On a chair that is not their own desk's front chair they may pass or
      // leave, but not wait: force re-pathing off it.
      if (!loanApplicantMayOccupy(branch, customer)) resetPath(customer);
      continue;
    }
    if (!customerTileWalkable(branch, customer.x, customer.y, false, false)) {
      if (!customer.served) recordGaveUp(world, customer);
      beginLeaving(customer, world);
    }
  }
  updateAssignments(world, branch);
}

/** Whether a loan applicant may stay on their current tile under the chair rules. */
function loanApplicantMayOccupy(branch: Branch, customer: Customer): boolean {
  const options = loanApplicantOptions(branch, customer);
  if (!customerTileWalkable(branch, customer.x, customer.y, false, true, options)) return false;
  const onChair = branch.items.some(
    (item) => item.type === 'chair' && item.x === customer.x && item.y === customer.y,
  );
  if (!onChair) return true;
  // On a chair: only their own desk's applicant chair is a valid waiting place.
  return (
    customer.counterId !== null && applicantChairKey(branch, customer.counterId) === key(customer)
  );
}

/** Advances customer arrivals, queues, service, patience and movement by one tick. */
export function processCustomersTick(world: World, branch: Branch): void {
  if (branch.customers.length > 0) {
    updateAssignments(world, branch);
    updateWaitingAndPatience(world, branch);
    updateClosing(world, branch);
    updateQueuesAndService(world, branch);
    for (const customer of [...branch.customers]) {
      if (customer.status === 'leaving' && (onPlot(customer) || inPavementWalk(branch, customer))) {
        moveOut(world, branch, customer);
      }
    }
    branch.customers = branch.customers.filter(
      (customer) => onPlot(customer) || inPavementWalk(branch, customer),
    );
  }
}

export function getQueuingCustomerCount(branch: Branch): number {
  return branch.customers.filter((customer) => customer.status === 'queuing').length;
}
