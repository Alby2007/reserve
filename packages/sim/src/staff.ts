import {
  EXIT_TIMEOUT_TICKS,
  SHIFT_END_MINUTE,
  SHIFT_START_MINUTE,
  TELLER_DAILY_WAGE_PENCE,
} from './constants.js';
import type { SimEvent } from './events.js';
import type { TilePosition } from './grid.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import { toMoney } from './money.js';
import { findPath, reachableMovementTiles } from './movement.js';
import { nextPrng } from './prng.js';
import { getRooms } from './rooms.js';
import { worldTimeAtTick } from './time.js';
import type { Item, StaffMember, World } from './world.js';

const NAMES = ['Alice', 'Beatrice', 'Clara', 'Dorothy', 'Edith', 'Florence', 'Grace', 'Hazel'];
const OFF_PLOT = { x: -1, y: -1 };

export interface UsableCounter {
  counter: Item;
  chair: Item;
}

interface StaffDerived {
  revision: number;
  counters: UsableCounter[];
}
interface EntryFailure {
  revision: number;
  chairId: string;
}
interface MovementFailure {
  revision: number;
  targetX: number;
  targetY: number;
}
const derivedCache = new WeakMap<World, StaffDerived>();
const entryFailureCache = new WeakMap<World, Map<string, EntryFailure>>();
const movementFailureCache = new WeakMap<World, Map<string, MovementFailure>>();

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
  const counters: UsableCounter[] = [];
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
        reachable.has(key(customer)) &&
        reachable.has(key(staffSide))
      ) {
        counters.push({ counter, chair });
      }
    }
  }
  const derived = { revision: world.layoutRevision, counters };
  derivedCache.set(world, derived);
  return derived;
}

export function getUsableCounters(world: World): readonly UsableCounter[] {
  return derive(world).counters;
}

export function getStaffedCounterCount(world: World): number {
  return world.staff.filter((staff) => staff.counterId !== null && !staff.fired).length;
}

function assignCounters(world: World): void {
  const counters = derive(world).counters;
  const tellers = world.staff
    .filter((staff) => !staff.fired)
    .sort((a, b) => numberFromId(a.id) - numberFromId(b.id));
  for (const staff of world.staff) {
    if (staff.fired) staff.counterId = null;
  }
  tellers.forEach((staff, index) => {
    staff.counterId = counters[index]?.counter.id ?? null;
  });
}

function payTeller(world: World, staff: StaffMember, events: SimEvent[]): void {
  const result = postTransaction(world.ledger, world.tick, `Wages for ${staff.name}`, [
    { accountId: ACCOUNT_IDS.wages, amount: toMoney(TELLER_DAILY_WAGE_PENCE) },
    { accountId: ACCOUNT_IDS.cash, amount: toMoney(-TELLER_DAILY_WAGE_PENCE) },
  ]);
  if (result.ok) {
    staff.paidDay = currentDay(world);
    staff.status = staff.counterId === null ? 'no-counter' : 'walking-in';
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

function movementFailures(world: World): Map<string, MovementFailure> {
  let failures = movementFailureCache.get(world);
  if (failures === undefined) {
    failures = new Map();
    movementFailureCache.set(world, failures);
  }
  return failures;
}

function moveToward(world: World, staff: StaffMember, target: TilePosition): boolean {
  if (staff.x === target.x && staff.y === target.y) {
    resetPath(staff);
    return true;
  }
  const failures = movementFailures(world);
  const failure = failures.get(staff.id);
  if (
    failure?.revision === world.layoutRevision &&
    failure.targetX === target.x &&
    failure.targetY === target.y
  ) {
    return false;
  }
  const sameTarget = staff.pathTargetX === target.x && staff.pathTargetY === target.y;
  if (!sameTarget || staff.pathLayoutRevision !== world.layoutRevision) {
    const path = findPath(world, staff, target);
    staff.pathTargetX = target.x;
    staff.pathTargetY = target.y;
    staff.pathLayoutRevision = world.layoutRevision;
    if (path === null) {
      staff.path = [];
      failures.set(staff.id, {
        revision: world.layoutRevision,
        targetX: target.x,
        targetY: target.y,
      });
      return false;
    }
    staff.path = path;
    failures.delete(staff.id);
  }
  const next = staff.path.shift();
  if (next === undefined) return staff.x === target.x && staff.y === target.y;
  staff.x = next.x;
  staff.y = next.y;
  const arrived = staff.x === target.x && staff.y === target.y;
  if (arrived) resetPath(staff);
  return arrived;
}

function exitTarget(world: World): TilePosition | null {
  const y = world.grid.height - 1;
  for (let x = 0; x < world.grid.width; x += 1) {
    const tile = world.grid.tiles[y * world.grid.width + x];
    const blocking = world.items.some(
      (item) => item.type !== 'chair' && item.x === x && item.y === y,
    );
    if (tile?.structure !== 'wall' && !blocking) return { x, y };
  }
  return null;
}

function moveOut(world: World, staff: StaffMember): void {
  if (!onPlot(staff)) return;
  if (staff.leavingSinceTick === null) staff.leavingSinceTick = world.tick;
  const target = exitTarget(world);
  if (target !== null) moveToward(world, staff, target);
  const trapped =
    target === null ||
    (staff.pathTargetX === target.x &&
      staff.pathTargetY === target.y &&
      movementFailures(world).get(staff.id)?.revision === world.layoutRevision);
  if (trapped && world.tick - staff.leavingSinceTick >= EXIT_TIMEOUT_TICKS) {
    staff.x = OFF_PLOT.x;
    staff.y = OFF_PLOT.y;
    resetPath(staff);
    return;
  }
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
  assignCounters(world);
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

  for (const staff of [...world.staff]) {
    if (staff.status === 'leaving' || staff.fired) {
      staff.status = 'leaving';
      moveOut(world, staff);
      if (!onPlot(staff)) {
        if (staff.fired) world.staff = world.staff.filter((candidate) => candidate.id !== staff.id);
        else staff.status = 'off-shift';
      }
      continue;
    }
    if (!inShift(world) || staff.paidDay !== day) {
      if (onPlot(staff)) {
        staff.status = 'leaving';
        staff.leavingSinceTick = world.tick;
      }
      continue;
    }
    const counter = derive(world).counters.find(
      (candidate) => candidate.counter.id === staff.counterId,
    );
    if (counter === undefined) {
      if (onPlot(staff)) {
        staff.status = 'leaving';
        staff.leavingSinceTick = world.tick;
      } else staff.status = 'no-counter';
      continue;
    }
    if (!onPlot(staff)) {
      let failures = entryFailureCache.get(world);
      if (failures === undefined) {
        failures = new Map();
        entryFailureCache.set(world, failures);
      }
      const failure = failures.get(staff.id);
      const knownFailure =
        failure?.revision === world.layoutRevision && failure.chairId === counter.chair.id;
      if (!knownFailure) {
        let entered = false;
        for (const start of bottomGoals(world)) {
          const path = findPath(world, start, counter.chair);
          if (path !== null) {
            staff.x = start.x;
            staff.y = start.y;
            staff.path = path;
            staff.pathTargetX = counter.chair.x;
            staff.pathTargetY = counter.chair.y;
            staff.pathLayoutRevision = world.layoutRevision;
            staff.status = 'walking-in';
            failures.delete(staff.id);
            entered = true;
            break;
          }
        }
        if (!entered) {
          failures.set(staff.id, { revision: world.layoutRevision, chairId: counter.chair.id });
        }
      }
      continue;
    }
    const arrived = moveToward(world, staff, counter.chair);
    staff.status = arrived ? 'at-counter' : 'walking-in';
  }
  return events;
}

export function createTeller(world: World): StaffMember {
  const index = Math.floor(nextPrng(world.prng) * NAMES.length) % NAMES.length;
  return {
    id: `staff-${world.nextStaffNumber}`,
    role: 'teller',
    name: NAMES[index] ?? 'Alice',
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

export function payHiredTellerIfNeeded(world: World, staff: StaffMember): SimEvent[] {
  const events: SimEvent[] = [];
  assignCounters(world);
  if (inShift(world)) payTeller(world, staff, events);
  return events;
}
