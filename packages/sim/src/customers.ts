import {
  CUSTOMER_ARRIVAL_END_MINUTE,
  CUSTOMER_ARRIVAL_START_MINUTE,
  CUSTOMER_ARRIVAL_WEIGHTED_MINUTES,
  APPLICANT_BASE_DAILY_VISITS,
  APPLICANT_MIN_RATE_MULTIPLIER,
  APPLICANT_MAX_RATE_MULTIPLIER,
  HOLDER_DAILY_VISIT_CHANCE,
  CUSTOMER_ENTRY_EXTRA_STEPS,
  CUSTOMER_MIN_PATIENCE_TICKS,
  CUSTOMER_MIN_SERVICE_TICKS,
  CUSTOMER_PATIENCE_SPAN_TICKS,
  CUSTOMER_PEAK_END_MINUTE,
  CUSTOMER_PEAK_START_MINUTE,
  CUSTOMER_SERVICE_SPAN_TICKS,
  CUSTOMER_UNSTAFFED_WAIT_TICKS,
  EXIT_TIMEOUT_TICKS,
  LOAN_APPLICANT_BASE_DAILY_VISITS,
  LOAN_INTERVIEW_SPAN_TICKS,
  LOAN_MIN_INTERVIEW_TICKS,
  LOAN_MIN_PATIENCE_TICKS,
  LOAN_PATIENCE_SPAN_TICKS,
  SHIFT_END_MINUTE,
} from './constants.js';
import {
  applicantAmount,
  completeCustomerTransaction,
  getSavingsAccountMaximum,
  hasUsableVault,
  holderTransaction,
} from './banking.js';
import type { TilePosition } from './grid.js';
import {
  customerTileWalkable,
  distancesFromPositions,
  findPath,
  findPathToPositions,
  type MovementAccess,
} from './movement.js';
import { nextPrng } from './prng.js';
import { getRooms } from './rooms.js';
import { getUsableCounters, getUsableLoanDesks } from './staff.js';
import { worldTimeAtTick } from './time.js';
import type { World } from './world.js';
import { emptyCustomerDailyFigures, emptyLoanDailyFigures, type Customer } from './world.js';

function key(position: TilePosition): string {
  return `${position.x},${position.y}`;
}
function toMoneyZero(): Customer['transactionAmount'] {
  return 0 as Customer['transactionAmount'];
}
function numberFromId(id: string): number {
  return Number(id.split('-')[1] ?? 0);
}
function bottomGoals(world: World): TilePosition[] {
  return Array.from({ length: world.grid.width }, (_, x) => ({ x, y: world.grid.height - 1 }));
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
  world: World,
  target: TilePosition | null,
): boolean {
  return (
    customer.routeFailedLayoutRevision === world.layoutRevision &&
    customer.routeFailedTargetX === (target?.x ?? null) &&
    customer.routeFailedTargetY === (target?.y ?? null)
  );
}
function recordRouteFailure(customer: Customer, world: World, target: TilePosition | null): void {
  customer.routeFailedLayoutRevision = world.layoutRevision;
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

function customerAccess(customer: Customer, leaving = false): MovementAccess {
  return isLoanApplicant(customer)
    ? leaving
      ? 'loan-applicant-exit'
      : 'loan-applicant'
    : leaving
      ? 'customer-exit'
      : 'customer';
}

function recordGaveUp(world: World, customer: Customer): void {
  if (isLoanApplicant(customer)) world.loanFiguresToday.gaveUp += 1;
  else world.customerFiguresToday.gaveUp += 1;
}

function recordTurnedAway(world: World, visitType: Customer['visitType']): void {
  if (visitType === 'loan') world.loanFiguresToday.turnedAway += 1;
  else world.customerFiguresToday.turnedAway += 1;
}

function recordArrived(world: World, visitType: Customer['visitType']): void {
  if (visitType === 'loan') world.loanFiguresToday.arrived += 1;
  else world.customerFiguresToday.arrived += 1;
}

function moveToward(
  world: World,
  customer: Customer,
  target: TilePosition,
  access: MovementAccess = 'customer',
): boolean {
  if (customer.x === target.x && customer.y === target.y) {
    resetPath(customer);
    return true;
  }
  const sameTarget = customer.pathTargetX === target.x && customer.pathTargetY === target.y;
  if (
    !sameTarget ||
    customer.pathLayoutRevision !== world.layoutRevision ||
    customer.path.length === 0
  ) {
    if (routeFailureMatches(customer, world, target)) return false;
    const path = findPath(world, customer, target, access);
    customer.pathTargetX = target.x;
    customer.pathTargetY = target.y;
    customer.pathLayoutRevision = world.layoutRevision;
    if (path === null) {
      customer.path = [];
      recordRouteFailure(customer, world, target);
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

function moveOut(world: World, customer: Customer): void {
  if (!onPlot(customer)) return;
  if (customer.leavingSinceTick === null) customer.leavingSinceTick = world.tick;
  if (customer.y === world.grid.height - 1) {
    customer.x = -1;
    customer.y = -1;
    resetPath(customer);
    return;
  }
  const storedTarget =
    customer.pathTargetY === world.grid.height - 1 &&
    customer.pathTargetX !== null &&
    customer.pathLayoutRevision === world.layoutRevision &&
    customer.path.length > 0;
  let target = storedTarget
    ? { x: customer.pathTargetX as number, y: world.grid.height - 1 }
    : null;
  if (target === null) {
    let path: TilePosition[] | null = null;
    if (!routeFailureMatches(customer, world, null)) {
      path = findPathToPositions(
        world,
        customer,
        bottomGoals(world),
        customerAccess(customer, true),
      );
      if (path === null) recordRouteFailure(customer, world, null);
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
  if (target !== null) moveToward(world, customer, target, customerAccess(customer, true));
  if (customer.y === world.grid.height - 1) {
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
  World,
  { revision: number; entries: Map<string, CounterInfo | null> }
>();

function counterInfo(world: World, counterId: string): CounterInfo | null {
  let cache = counterInfoCache.get(world);
  if (cache?.revision !== world.layoutRevision) {
    cache = { revision: world.layoutRevision, entries: new Map() };
    counterInfoCache.set(world, cache);
  }
  if (cache.entries.has(counterId)) return cache.entries.get(counterId) ?? null;
  const result = counterInfoUncached(world, counterId) ?? deskInfoUncached(world, counterId);
  cache.entries.set(counterId, result);
  return result;
}

function deskInfoUncached(world: World, deskId: string): CounterInfo | null {
  const usable = getUsableLoanDesks(world).find(({ desk }) => desk.id === deskId);
  if (usable === undefined) return null;
  const direction = facingOffset(usable.desk.facing);
  const first = { x: usable.desk.x + direction.x, y: usable.desk.y + direction.y };
  const deskKey = key(usable.desk);
  const room = getRooms(world).find(
    (candidate) =>
      candidate.roomType === 'office' && candidate.tiles.some((tile) => key(tile) === deskKey),
  );
  if (room === undefined) return null;
  const roomKeys = new Set(room.tiles.map(key));
  const queueTiles: TilePosition[] = [];
  for (let step = 0; step < Math.max(world.grid.width, world.grid.height); step += 1) {
    const position = { x: first.x + direction.x * step, y: first.y + direction.y * step };
    if (!roomKeys.has(key(position))) break;
    if (!customerTileWalkable(world, position.x, position.y, false, true)) break;
    queueTiles.push(position);
  }
  if (queueTiles.length === 0) return null;
  return { counterId: deskId, kind: 'desk', counter: usable.desk, first, direction, queueTiles };
}

function counterInfoUncached(world: World, counterId: string): CounterInfo | null {
  const usable = getUsableCounters(world).find(({ counter }) => counter.id === counterId);
  if (usable === undefined) return null;
  const direction = facingOffset(usable.counter.facing);
  const first = { x: usable.counter.x + direction.x, y: usable.counter.y + direction.y };
  const counterKey = key(usable.counter);
  const room = getRooms(world).find(
    (candidate) =>
      candidate.roomType === 'banking-hall' &&
      candidate.tiles.some((tile) => key(tile) === counterKey),
  );
  if (room === undefined) return null;
  const roomKeys = new Set(room.tiles.map(key));
  const queueTiles: TilePosition[] = [];
  for (let step = 0; step < Math.max(world.grid.width, world.grid.height); step += 1) {
    const position = { x: first.x + direction.x * step, y: first.y + direction.y * step };
    if (!roomKeys.has(key(position))) break;
    if (!customerTileWalkable(world, position.x, position.y, false)) break;
    queueTiles.push(position);
  }
  if (queueTiles.length === 0) return null;
  return { counterId, kind: 'counter', counter: usable.counter, first, direction, queueTiles };
}

function staffedWorkstations(world: World, kind: 'counter' | 'desk'): CounterInfo[] {
  const role = kind === 'desk' ? 'loan-officer' : 'teller';
  return world.staff
    .filter(
      (staff) =>
        staff.role === role &&
        staff.counterId !== null &&
        staff.status === 'at-counter' &&
        !staff.fired,
    )
    .map((staff) => counterInfo(world, staff.counterId as string))
    .filter((info): info is CounterInfo => info !== null && info.kind === kind)
    .sort((a, b) => numberFromId(a.counterId) - numberFromId(b.counterId));
}

function staffedCounters(world: World): CounterInfo[] {
  return staffedWorkstations(world, 'counter');
}

function queueLoad(world: World, counterId: string): number {
  return world.customers.filter(
    (customer) => customer.counterId === counterId && customer.status !== 'leaving',
  ).length;
}
function chooseCounter(world: World, counters: readonly CounterInfo[]): CounterInfo | null {
  let best: CounterInfo | null = null;
  let bestLoad = 0;
  for (const counter of counters) {
    const load = queueLoad(world, counter.counterId);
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

function orderedQueueCustomers(world: World, counterId: string): Customer[] {
  return world.customers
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

function completeService(world: World, customer: Customer): void {
  if (isLoanApplicant(customer)) {
    customer.served = true;
    world.loanFiguresToday.interviewed += 1;
    beginLeaving(customer, world);
    return;
  }
  completeCustomerTransaction(world, customer);
  customer.served = true;
  world.customerFiguresToday.served += 1;
  world.customerFiguresToday.totalWaitMinutes += customer.waitedTicks;
  world.customerFiguresToday.averageWaitMinutes =
    world.customerFiguresToday.totalWaitMinutes / world.customerFiguresToday.served;
  beginLeaving(customer, world);
}

function updateDailyRollover(world: World): void {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  if (minute !== 0) return;
  world.customerFiguresYesterday = { ...world.customerFiguresToday };
  world.customerFiguresToday = emptyCustomerDailyFigures();
  world.loanFiguresYesterday = { ...world.loanFiguresToday };
  world.loanFiguresToday = emptyLoanDailyFigures();
}

interface VisitSpec {
  visitType: Customer['visitType'];
  accountId: string | null;
  transactionType: Customer['transactionType'];
  transactionAmount: Customer['transactionAmount'];
}

function applicantsInside(world: World): number {
  return world.customers.filter(
    (customer) => customer.visitType === 'applicant' && !customer.served,
  ).length;
}

function applicantRateMultiplier(world: World): number {
  const unclamped = world.savingsRateBps / 200;
  return Math.min(
    APPLICANT_MAX_RATE_MULTIPLIER,
    Math.max(APPLICANT_MIN_RATE_MULTIPLIER, unclamped),
  );
}

function applicantHasRoom(world: World): boolean {
  return world.savingsAccounts.length + applicantsInside(world) < getSavingsAccountMaximum(world);
}

function spawnVisit(world: World, visit: VisitSpec): void {
  const kind = visit.visitType === 'loan' ? 'desk' : 'counter';
  const usable = kind === 'desk' ? getUsableLoanDesks(world) : getUsableCounters(world);
  if (usable.length === 0) return;
  const staffed = staffedWorkstations(world, kind);
  if (staffed.length === 0) {
    recordTurnedAway(world, visit.visitType);
    return;
  }
  const chosen = chooseCounter(world, staffed);
  if (chosen === null) {
    recordTurnedAway(world, visit.visitType);
    return;
  }
  const access: MovementAccess = kind === 'desk' ? 'loan-applicant' : 'customer';
  // One reverse flood fill from the workstation gives every bottom-tile distance in a
  // single search; undirected movement makes these the entry route lengths.
  const targetDistances = distancesFromPositions(world, [chosen.first], access);
  const starts = bottomGoals(world);
  const shortest = Math.min(
    ...starts.map((start) => targetDistances.get(key(start)) ?? Number.POSITIVE_INFINITY),
  );
  const candidates = starts.filter((start) => {
    const distance = targetDistances.get(key(start));
    return distance !== undefined && distance <= shortest + CUSTOMER_ENTRY_EXTRA_STEPS;
  });
  const start = candidates[Math.floor(nextPrng(world.prng) * Math.max(1, candidates.length))];
  if (start === undefined) {
    recordTurnedAway(world, visit.visitType);
    return;
  }
  const path = findPath(world, start, chosen.first, access);
  if (path === null) {
    recordTurnedAway(world, visit.visitType);
    return;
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
    patienceRemainingTicks:
      visit.visitType === 'loan'
        ? LOAN_MIN_PATIENCE_TICKS + Math.floor(nextPrng(world.prng) * LOAN_PATIENCE_SPAN_TICKS)
        : CUSTOMER_MIN_PATIENCE_TICKS +
          Math.floor(nextPrng(world.prng) * CUSTOMER_PATIENCE_SPAN_TICKS),
    serviceStartedTick: null,
    serviceDurationTicks: null,
    served: false,
    visitType: visit.visitType,
    accountId: visit.accountId,
    transactionType: visit.transactionType,
    transactionAmount: visit.transactionAmount,
    path,
    pathTargetX: chosen.first.x,
    pathTargetY: chosen.first.y,
    pathLayoutRevision: world.layoutRevision,
    routeFailedLayoutRevision: -1,
    routeFailedTargetX: null,
    routeFailedTargetY: null,
    leavingSinceTick: null,
    unstaffedSinceTick: null,
    queueRouteFailedSinceTick: null,
  };
  world.nextCustomerNumber += 1;
  world.customers.push(customer);
  recordArrived(world, visit.visitType);
}

function spawnArrivals(world: World): void {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  if (minute < CUSTOMER_ARRIVAL_START_MINUTE || minute >= CUSTOMER_ARRIVAL_END_MINUTE) return;
  const peak = minute >= CUSTOMER_PEAK_START_MINUTE && minute < CUSTOMER_PEAK_END_MINUTE;
  const timeMultiplier = peak ? 2 : 1;

  const applicantExpected = APPLICANT_BASE_DAILY_VISITS * applicantRateMultiplier(world);
  const applicantChance = (applicantExpected / CUSTOMER_ARRIVAL_WEIGHTED_MINUTES) * timeMultiplier;
  if (nextPrng(world.prng) < applicantChance) {
    if (hasUsableVault(world) && applicantHasRoom(world)) {
      spawnVisit(world, {
        visitType: 'applicant',
        accountId: null,
        transactionType: 'open',
        transactionAmount: applicantAmount(world),
      });
    } else {
      world.customerFiguresToday.accountsLost += 1;
    }
  }

  const loanChance =
    (LOAN_APPLICANT_BASE_DAILY_VISITS / CUSTOMER_ARRIVAL_WEIGHTED_MINUTES) * timeMultiplier;
  if (nextPrng(world.prng) < loanChance) {
    spawnVisit(world, {
      visitType: 'loan',
      accountId: null,
      transactionType: 'none',
      transactionAmount: toMoneyZero(),
    });
  }

  const holderChance =
    (HOLDER_DAILY_VISIT_CHANCE / CUSTOMER_ARRIVAL_WEIGHTED_MINUTES) * timeMultiplier;
  for (const account of [...world.savingsAccounts]) {
    if (world.customers.some((customer) => customer.accountId === account.id)) continue;
    if (nextPrng(world.prng) >= holderChance) continue;
    const transaction = holderTransaction(world, account.balance);
    spawnVisit(world, {
      visitType: 'holder',
      accountId: account.id,
      transactionType: transaction.type,
      transactionAmount: transaction.amount,
    });
  }
}

function updateAssignments(world: World): void {
  const staffedCountersList = staffedWorkstations(world, 'counter');
  const staffedDesks = staffedWorkstations(world, 'desk');
  const staffedIds = {
    counter: new Set(staffedCountersList.map((counter) => counter.counterId)),
    desk: new Set(staffedDesks.map((desk) => desk.counterId)),
  };
  const candidates = [...world.customers].sort((a, b) => {
    const aq = a.queueOrdinal ?? Number.MAX_SAFE_INTEGER;
    const bq = b.queueOrdinal ?? Number.MAX_SAFE_INTEGER;
    if (aq !== bq) return aq - bq;
    return numberFromId(a.id) - numberFromId(b.id);
  });
  for (const customer of candidates) {
    if (customer.status === 'leaving') continue;
    const kind = isLoanApplicant(customer) ? 'desk' : 'counter';
    if (customer.counterId !== null && staffedIds[kind].has(customer.counterId)) {
      customer.unstaffedSinceTick = null;
      continue;
    }
    interruptService(customer);
    customer.counterId = null;
    const next = chooseCounter(world, kind === 'desk' ? staffedDesks : staffedCountersList);
    if (next !== null) {
      customer.counterId = next.counterId;
      customer.unstaffedSinceTick = null;
      customer.status = 'walking-in';
      customer.queueRouteFailedSinceTick = null;
      customer.queueOrdinal = null;
      resetPath(customer);
    } else {
      if (customer.unstaffedSinceTick === null) customer.unstaffedSinceTick = world.tick;
      if (world.tick - customer.unstaffedSinceTick >= CUSTOMER_UNSTAFFED_WAIT_TICKS) {
        recordGaveUp(world, customer);
        beginLeaving(customer, world);
      }
    }
  }
}

function updateWaitingAndPatience(world: World): void {
  for (const customer of world.customers) {
    if (customer.status !== 'queuing' || customer.serviceStartedTick !== null) continue;
    customer.waitedTicks += 1;
    customer.patienceRemainingTicks -= 1;
    if (customer.patienceRemainingTicks <= 0) {
      recordGaveUp(world, customer);
      beginLeaving(customer, world);
    }
  }
}

function updateQueuesAndService(world: World): void {
  const staffed = [...staffedWorkstations(world, 'counter'), ...staffedWorkstations(world, 'desk')];
  const staffedIds = new Set(staffed.map((counter) => counter.counterId));

  // Service is valid only for the customer first in the order at the first queue tile.
  for (const customer of world.customers) {
    if (customer.status !== 'being-served' || customer.counterId === null) continue;
    if (!staffedIds.has(customer.counterId)) {
      interruptService(customer);
      continue;
    }
    const customers = orderedQueueCustomers(world, customer.counterId);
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

  for (const info of staffed) {
    const customers = orderedQueueCustomers(world, info.counterId);
    customers.forEach((customer, index) => {
      if (customer.status !== 'walking-in' && customer.status !== 'queuing') return;
      const target = queuePosition(info, index);
      moveToward(world, customer, target, customerAccess(customer));
      if (customer.x === target.x && customer.y === target.y) {
        if (customer.queueOrdinal === null) assignQueueOrdinal(world, customer);
        customer.status = 'queuing';
        customer.queueRouteFailedSinceTick = null;
      } else {
        if (customer.queueOrdinal === null) customer.status = 'walking-in';
        if (routeFailureMatches(customer, world, target)) {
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

    const orderedAfterMovement = orderedQueueCustomers(world, info.counterId);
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
      first.serviceDurationTicks = isLoanApplicant(first)
        ? LOAN_MIN_INTERVIEW_TICKS + Math.floor(nextPrng(world.prng) * LOAN_INTERVIEW_SPAN_TICKS)
        : CUSTOMER_MIN_SERVICE_TICKS +
          Math.floor(nextPrng(world.prng) * CUSTOMER_SERVICE_SPAN_TICKS);
      first.status = 'being-served';
    }
    if (
      first.serviceDurationTicks !== null &&
      world.tick - first.serviceStartedTick >= first.serviceDurationTicks
    ) {
      completeService(world, first);
    }
  }
}

function updateClosing(world: World): void {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  if (minute < SHIFT_END_MINUTE) return;
  for (const customer of world.customers) {
    if (customer.status !== 'leaving' && !customer.served) {
      if (!isLoanApplicant(customer)) world.customerFiguresToday.unservedAtClosing += 1;
      beginLeaving(customer, world);
    }
  }
}

/** Reconciles customer references and positions immediately after a layout-changing command. */
export function reconcileCustomersAfterLayoutChange(world: World): void {
  for (const customer of world.customers) {
    const workstationType = isLoanApplicant(customer) ? 'desk' : 'teller-counter';
    if (
      customer.counterId !== null &&
      !world.items.some((item) => item.id === customer.counterId && item.type === workstationType)
    ) {
      customer.counterId = null;
      interruptService(customer);
      resetPath(customer);
    }
    if (
      customer.status !== 'leaving' &&
      customer.x >= 0 &&
      customer.y >= 0 &&
      !customerTileWalkable(world, customer.x, customer.y, false, isLoanApplicant(customer))
    ) {
      if (!customer.served) recordGaveUp(world, customer);
      beginLeaving(customer, world);
    }
  }
  updateAssignments(world);
}

/** Advances customer arrivals, queues, service, patience and movement by one tick. */
export function processCustomersTick(world: World): void {
  updateDailyRollover(world);
  if (world.customers.length > 0) {
    updateAssignments(world);
    updateWaitingAndPatience(world);
    updateClosing(world);
    updateQueuesAndService(world);
    for (const customer of [...world.customers]) {
      if (customer.status === 'leaving' && onPlot(customer)) moveOut(world, customer);
    }
    world.customers = world.customers.filter((customer) => onPlot(customer));
  }
  spawnArrivals(world);
}

export function getQueuingCustomerCount(world: World): number {
  return world.customers.filter((customer) => customer.status === 'queuing').length;
}
