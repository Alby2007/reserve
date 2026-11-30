import {
  EXIT_TIMEOUT_TICKS,
  LOAN_OFFICER_DAILY_WAGE_PENCE,
  SHIFT_END_MINUTE,
  SHIFT_START_MINUTE,
  TELLER_DAILY_WAGE_PENCE,
} from './constants.js';
import type { SimEvent } from './events.js';
import type { TilePosition } from './grid.js';
import { paymentEntries } from './banking.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import {
  distancesFromPositions,
  findPath,
  findPathToPositions,
  reachableMovementTiles,
} from './movement.js';
import { nextPrng } from './prng.js';
import { getRooms } from './rooms.js';
import { worldTimeAtTick } from './time.js';
import type { Item, StaffMember, StaffRole, World } from './world.js';

const NAMES = ['Alice', 'Beatrice', 'Clara', 'Dorothy', 'Edith', 'Florence', 'Grace', 'Hazel'];
const OFF_PLOT = { x: -1, y: -1 };

export interface UsableCounter {
  counter: Item;
  chair: Item;
}

export interface UsableLoanDesk {
  desk: Item;
  chair: Item;
  frontChair: Item;
}

interface StaffDerived {
  revision: number;
  counters: UsableCounter[];
  loanDesks: UsableLoanDesk[];
}
const derivedCache = new WeakMap<World, StaffDerived>();

function key(position: TilePosition): string {
  return `${position.x},${position.y}`;
}
function numberFromId(id: string): number {
  return Number(id.split('-')[1] ?? 0);
}
function facingOffset(facing: Item['facing']): TilePosition {
  if (facing === 'north') return { x: 0, y: -1 };
  if (facing === 'south') return { x: 0, y: 1 };
  if (facing === 'east') return { x: 1, y: 0 };
  return { x: -1, y: 0 };
}
function onPlot(staff: StaffMember): boolean {
  return staff.x >= 0 && staff.y >= 0;
}
function currentDay(world: World): number {
  return worldTimeAtTick(world.tick).day;
}
function minuteOfDay(world: World): number {
  return worldTimeAtTick(world.tick).minuteOfDay;
}
function inShift(world: World): boolean {
  const minute = minuteOfDay(world);
  return minute >= SHIFT_START_MINUTE && minute < SHIFT_END_MINUTE;
}

function derive(world: World): StaffDerived {
  const cached = derivedCache.get(world);
  if (cached?.revision === world.layoutRevision) return cached;
  const reachable = reachableMovementTiles(world);
  const customerReachable = reachableMovementTiles(world, 'customer');
  const loanCustomerReachable = reachableMovementTiles(world, 'loan-applicant');
  const counters: UsableCounter[] = [];
  const loanDesks: UsableLoanDesk[] = [];
  for (const room of getRooms(world)) {
    if (room.roomType !== 'banking-hall' || !room.valid) continue;
    const roomKeys = new Set(room.tiles.map(key));
    const roomCounters = world.items
      .filter((item) => item.type === 'teller-counter' && roomKeys.has(key(item)))
      .sort((a, b) => numberFromId(a.id) - numberFromId(b.id));
    for (const counter of roomCounters) {
      const customerOffset = facingOffset(counter.facing);
      const customer = { x: counter.x + customerOffset.x, y: counter.y + customerOffset.y };
      const staffSide = { x: counter.x - customerOffset.x, y: counter.y - customerOffset.y };
      const chair = world.items.find(
        (item) => item.type === 'chair' && item.x === staffSide.x && item.y === staffSide.y,
      );
      if (
        chair !== undefined &&
        roomKeys.has(key(customer)) &&
        roomKeys.has(key(staffSide)) &&
        customerReachable.has(key(customer)) &&
        reachable.has(key(staffSide))
      ) {
        counters.push({ counter, chair });
      }
    }
  }
  for (const room of getRooms(world)) {
    if (room.roomType !== 'office' || !room.valid) continue;
    const roomKeys = new Set(room.tiles.map(key));
    const roomDesks = world.items
      .filter((item) => item.type === 'desk' && roomKeys.has(key(item)))
      .sort((a, b) => numberFromId(a.id) - numberFromId(b.id));
    for (const desk of roomDesks) {
      const frontOffset = facingOffset(desk.facing);
      const front = { x: desk.x + frontOffset.x, y: desk.y + frontOffset.y };
      const rear = { x: desk.x - frontOffset.x, y: desk.y - frontOffset.y };
      const frontChair = world.items.find(
        (item) => item.type === 'chair' && item.x === front.x && item.y === front.y,
      );
      const rearChair = world.items.find(
        (item) => item.type === 'chair' && item.x === rear.x && item.y === rear.y,
      );
      if (
        frontChair !== undefined &&
        rearChair !== undefined &&
        reachable.has(key(rear)) &&
        loanCustomerReachable.has(key(front))
      ) {
        loanDesks.push({ desk, chair: rearChair, frontChair });
      }
    }
  }
  const derived = { revision: world.layoutRevision, counters, loanDesks };
  derivedCache.set(world, derived);
  return derived;
}

export function getUsableCounters(world: World): readonly UsableCounter[] {
  return derive(world).counters;
}

export function getUsableLoanDesks(world: World): readonly UsableLoanDesk[] {
  return derive(world).loanDesks;
}

/** Explains why an office desk does or does not work as a loan desk, for hover text. */
export function loanDeskStatus(world: World, desk: Item): { usable: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const deskKey = key(desk);
  const office = getRooms(world).find(
    (room) => room.roomType === 'office' && room.tiles.some((tile) => key(tile) === deskKey),
  );
  if (office === undefined) {
    reasons.push('not in an office');
  } else if (!office.valid) {
    reasons.push('office is not valid');
  }
  const frontOffset = facingOffset(desk.facing);
  const front = { x: desk.x + frontOffset.x, y: desk.y + frontOffset.y };
  const rear = { x: desk.x - frontOffset.x, y: desk.y - frontOffset.y };
  const frontChair = world.items.find(
    (item) => item.type === 'chair' && item.x === front.x && item.y === front.y,
  );
  const rearChair = world.items.find(
    (item) => item.type === 'chair' && item.x === rear.x && item.y === rear.y,
  );
  if (rearChair === undefined) reasons.push('no chair behind the desk');
  if (frontChair === undefined) reasons.push('no chair in front of the desk');
  if (reasons.length > 0) return { usable: false, reasons };
  const usable = derive(world).loanDesks.some((candidate) => candidate.desk.id === desk.id);
  if (!usable) {
    if (!reachableMovementTiles(world).has(key(rear))) {
      reasons.push('chair behind the desk is not reachable by staff');
    }
    if (!reachableMovementTiles(world, 'loan-applicant').has(key(front))) {
      reasons.push('chair in front is not reachable by customers');
    }
    if (reasons.length === 0) reasons.push('not reachable');
  }
  return { usable, reasons };
}

export function getStaffedCounterCount(world: World): number {
  return world.staff.filter(
    (staff) => staff.role === 'teller' && staff.counterId !== null && staff.status === 'at-counter',
  ).length;
}

function reconcileRoleWorkstations(
  world: World,
  role: StaffRole,
  workstationIds: readonly string[],
): void {
  const usableIds = new Set(workstationIds);
  const day = currentDay(world);
  const eligible = (staff: StaffMember): boolean =>
    !staff.fired && staff.paidDay === day && staff.role === role;

  for (const staff of world.staff) {
    if (staff.role !== role) continue;
    if (!eligible(staff) || (staff.counterId !== null && !usableIds.has(staff.counterId))) {
      if (staff.counterId !== null && staff.status === 'at-counter') staff.status = 'walking-in';
      staff.counterId = null;
    }
  }

  const held = new Set(
    world.staff.map((staff) => staff.counterId).filter((id): id is string => id !== null),
  );
  const freeWorkstations = workstationIds.filter((id) => !held.has(id));
  const unassigned = world.staff
    .filter((staff) => eligible(staff) && staff.counterId === null)
    .sort((a, b) => numberFromId(a.id) - numberFromId(b.id));
  unassigned.forEach((staff, index) => {
    const nextCounterId = freeWorkstations[index] ?? null;
    if (staff.counterId !== nextCounterId && staff.status === 'at-counter')
      staff.status = 'walking-in';
    staff.counterId = nextCounterId;
  });
}

export function reconcileStaffCounters(world: World): void {
  const derived = derive(world);
  reconcileRoleWorkstations(
    world,
    'teller',
    derived.counters.map(({ counter }) => counter.id),
  );
  reconcileRoleWorkstations(
    world,
    'loan-officer',
    derived.loanDesks.map(({ desk }) => desk.id),
  );
}

export function staffDailyWage(role: StaffRole): number {
  return role === 'loan-officer' ? LOAN_OFFICER_DAILY_WAGE_PENCE : TELLER_DAILY_WAGE_PENCE;
}

function payTeller(world: World, staff: StaffMember, events: SimEvent[]): void {
  const result = postTransaction(world.ledger, world.tick, `Wages for ${staff.name}`, [
    ...paymentEntries(world, ACCOUNT_IDS.wages, staffDailyWage(staff.role)),
  ]);
  if (result.ok) {
    staff.paidDay = currentDay(world);
    staff.status = 'walking-in';
    events.push({
      type: 'ledger.transaction-posted',
      tick: world.tick,
      transactionId: result.transaction.id,
      description: result.transaction.description,
    });
  } else {
    staff.status = 'unpaid';
    events.push({
      type: 'staff.unpaid',
      tick: world.tick,
      staffId: staff.id,
      staffName: staff.name,
    });
  }
}

function bottomGoals(world: World): TilePosition[] {
  return Array.from({ length: world.grid.width }, (_, x) => ({ x, y: world.grid.height - 1 }));
}

function resetPath(staff: StaffMember): void {
  staff.path = [];
  staff.pathTargetX = null;
  staff.pathTargetY = null;
  staff.pathLayoutRevision = -1;
}

function moveToward(world: World, staff: StaffMember, target: TilePosition): boolean {
  if (staff.x === target.x && staff.y === target.y) {
    resetPath(staff);
    return true;
  }
  const sameTarget = staff.pathTargetX === target.x && staff.pathTargetY === target.y;
  if (!sameTarget || staff.pathLayoutRevision !== world.layoutRevision || staff.path.length === 0) {
    const path = findPath(world, staff, target);
    staff.pathTargetX = target.x;
    staff.pathTargetY = target.y;
    staff.pathLayoutRevision = world.layoutRevision;
    if (path === null) {
      staff.path = [];
      return false;
    }
    staff.path = path;
  }
  const next = staff.path.shift();
  if (next === undefined) return staff.x === target.x && staff.y === target.y;
  staff.x = next.x;
  staff.y = next.y;
  const arrived = staff.x === target.x && staff.y === target.y;
  if (arrived) resetPath(staff);
  return arrived;
}

function bottomEdgePassable(world: World, position: TilePosition): boolean {
  const tile = world.grid.tiles[position.y * world.grid.width + position.x];
  const blocking = world.items.some(
    (item) => item.type !== 'chair' && item.x === position.x && item.y === position.y,
  );
  return tile?.structure !== 'wall' && !blocking;
}

function shortestEntry(
  world: World,
  chair: TilePosition,
): { start: TilePosition; path: TilePosition[] } | null {
  const distances = distancesFromPositions(world, [chair], 'staff');
  const starts = bottomGoals(world).filter((start) => bottomEdgePassable(world, start));
  let bestStart: TilePosition | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const start of starts) {
    const distance = distances.get(key(start));
    if (distance !== undefined && distance < bestDistance) {
      bestDistance = distance;
      bestStart = start;
    }
  }
  if (bestStart === null) return null;
  const path = findPath(world, bestStart, chair);
  return path === null ? null : { start: bestStart, path };
}

function moveOut(world: World, staff: StaffMember): void {
  if (!onPlot(staff)) return;
  if (staff.leavingSinceTick === null) staff.leavingSinceTick = world.tick;
  if (staff.y === world.grid.height - 1) {
    staff.x = OFF_PLOT.x;
    staff.y = OFF_PLOT.y;
    resetPath(staff);
    return;
  }

  const storedBottomTarget =
    staff.pathTargetY === world.grid.height - 1 &&
    staff.pathTargetX !== null &&
    staff.pathLayoutRevision === world.layoutRevision &&
    staff.path.length > 0;
  let target: TilePosition | null = storedBottomTarget
    ? { x: staff.pathTargetX as number, y: world.grid.height - 1 }
    : null;
  if (target === null) {
    const path = findPathToPositions(world, staff, bottomGoals(world));
    if (path === null) {
      if (world.tick - staff.leavingSinceTick >= EXIT_TIMEOUT_TICKS) {
        staff.x = OFF_PLOT.x;
        staff.y = OFF_PLOT.y;
        resetPath(staff);
      }
      return;
    }
    target = path[path.length - 1] ?? null;
  }
  if (target !== null) moveToward(world, staff, target);
  if (staff.y === world.grid.height - 1) {
    staff.x = OFF_PLOT.x;
    staff.y = OFF_PLOT.y;
    resetPath(staff);
  }
}

/** Advances staff schedules and movement by one already-incremented tick. */
export function processStaffTick(world: World): SimEvent[] {
  if (world.staff.length === 0) return [];
  const events: SimEvent[] = [];
  const minute = minuteOfDay(world);
  const day = currentDay(world);

  if (minute === SHIFT_START_MINUTE) {
    for (const staff of world.staff) {
      if (!staff.fired && staff.paidDay !== day) payTeller(world, staff, events);
    }
  }
  if (minute === SHIFT_END_MINUTE) {
    for (const staff of world.staff) {
      if (onPlot(staff)) {
        staff.status = 'leaving';
        staff.leavingSinceTick = world.tick;
      } else if (!staff.fired && staff.status !== 'unpaid') {
        staff.status = 'off-shift';
      }
    }
  }

  reconcileStaffCounters(world);

  for (const staff of [...world.staff]) {
    const paidToday = staff.paidDay === day;
    const canWork = inShift(world) && paidToday && !staff.fired;
    const derived = derive(world);
    const counter =
      staff.role === 'loan-officer'
        ? derived.loanDesks.find((candidate) => candidate.desk.id === staff.counterId)
        : derived.counters.find((candidate) => candidate.counter.id === staff.counterId);

    if (staff.status === 'leaving' || staff.fired) {
      const canReturn = canWork && counter !== undefined && !staff.fired;
      if (!canReturn) {
        staff.status = 'leaving';
        moveOut(world, staff);
        if (!onPlot(staff)) {
          if (staff.fired)
            world.staff = world.staff.filter((candidate) => candidate.id !== staff.id);
          else staff.status = 'off-shift';
        }
        continue;
      }
      staff.leavingSinceTick = null;
    }

    if (!canWork) {
      if (onPlot(staff)) {
        staff.status = 'leaving';
        staff.leavingSinceTick = world.tick;
      }
      continue;
    }
    if (counter === undefined) {
      if (onPlot(staff)) {
        staff.status = 'leaving';
        staff.leavingSinceTick = world.tick;
      } else staff.status = 'no-counter';
      continue;
    }
    if (!onPlot(staff)) {
      const entry = shortestEntry(world, counter.chair);
      if (entry !== null) {
        staff.x = entry.start.x;
        staff.y = entry.start.y;
        staff.path = entry.path;
        staff.pathTargetX = counter.chair.x;
        staff.pathTargetY = counter.chair.y;
        staff.pathLayoutRevision = world.layoutRevision;
        staff.status = 'walking-in';
      }
      continue;
    }
    const arrived = moveToward(world, staff, counter.chair);
    staff.status = arrived ? 'at-counter' : 'walking-in';
  }
  return events;
}

export function createStaffMember(world: World, role: StaffRole): StaffMember {
  const usedNames = new Set(world.staff.map((staff) => staff.name));
  const choices = NAMES.filter((name) => !usedNames.has(name));
  const pool = choices.length > 0 ? choices : NAMES;
  const index = Math.floor(nextPrng(world.prng) * pool.length) % pool.length;
  return {
    id: `staff-${world.nextStaffNumber}`,
    role,
    name: pool[index] ?? 'Alice',
    x: OFF_PLOT.x,
    y: OFF_PLOT.y,
    status: 'off-shift',
    counterId: null,
    paidDay: null,
    path: [],
    pathTargetX: null,
    pathTargetY: null,
    pathLayoutRevision: -1,
    leavingSinceTick: null,
    fired: false,
  };
}

export function payHiredStaffIfNeeded(world: World, staff: StaffMember): SimEvent[] {
  const events: SimEvent[] = [];
  if (inShift(world)) payTeller(world, staff, events);
  reconcileStaffCounters(world);
  return events;
}
