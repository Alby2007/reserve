import {
  EXIT_TIMEOUT_TICKS,
  LOAN_OFFICER_DAILY_WAGE_PENCE,
  SHIFT_END_MINUTE,
  SHIFT_START_MINUTE,
  STAFF_QUIT_UNPAID_DAYS,
  TELLER_DAILY_WAGE_PENCE,
} from './constants.js';
import type { SimEvent } from './events.js';
import type { TilePosition } from './grid.js';
import { paymentEntries } from './banking.js';
import { noteMissedWage } from './insolvency.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import {
  counterCashCapacity,
  counterCashMidBand,
  fetchTripAmount,
  drawerRefillNeedPence,
  overflowTripAmount,
  processCashTrip,
  reconcileAbortedTrip,
  startCashTrip,
} from './tellerCash.js';
import type { Money } from './money.js';
import { distancesFromPositions, findPath, findPathToPositions } from './movement.js';
import {
  chooseArrivalCrossing,
  chooseDepartureCrossing,
  endRow,
  inPavementWalk,
  isSentinel,
  rollDepartureEnd,
  spawnPosition,
  stepPavementArrival,
  stepPavementDeparture,
  usesPavement,
  PAVEMENT_INNER_X,
} from './pavement.js';
import { nextPrng } from './prng.js';
import {
  baselineStaffProfile,
  STAFF_NAMES,
  staffWagePence,
  type StaffProfile,
} from './staffProfile.js';
import { worldTimeAtTick } from './time.js';
import { derive } from './workstations.js';
import {
  itemTiles,
  type Branch,
  type StaffMember,
  type StaffRole,
  type World,
  getVaultCashBalance,
  getDeskCashBalance,
} from './world.js';
import { oneClockBranchOpen, oneClockEconomy } from './oneClock.js';

const OFF_PLOT = { x: -1, y: -1 };

function key(position: TilePosition): string {
  return `${position.x},${position.y}`;
}
function numberFromId(id: string): number {
  return Number(id.split('-')[1] ?? 0);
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

function reconcileRoleWorkstations(
  world: World,
  branch: Branch,
  role: StaffRole,
  workstationIds: readonly string[],
): void {
  const usableIds = new Set(workstationIds);
  const day = currentDay(world);
  const eligible = (staff: StaffMember): boolean =>
    !staff.fired && staff.paidDay === day && staff.role === role;

  for (const staff of branch.staff) {
    if (staff.role !== role) continue;
    if (!eligible(staff) || (staff.counterId !== null && !usableIds.has(staff.counterId))) {
      if (staff.counterId !== null && staff.status === 'at-counter') staff.status = 'walking-in';
      staff.counterId = null;
    }
  }

  const held = new Set(
    branch.staff.map((staff) => staff.counterId).filter((id): id is string => id !== null),
  );
  const freeWorkstations = workstationIds.filter((id) => !held.has(id));
  const unassigned = branch.staff
    .filter((staff) => eligible(staff) && staff.counterId === null)
    .sort((a, b) => numberFromId(a.id) - numberFromId(b.id));
  unassigned.forEach((staff, index) => {
    const nextCounterId = freeWorkstations[index] ?? null;
    if (staff.counterId !== nextCounterId && staff.status === 'at-counter')
      staff.status = 'walking-in';
    staff.counterId = nextCounterId;
  });
}

export function reconcileStaffCounters(world: World, branch: Branch): void {
  const derived = derive(branch);
  reconcileRoleWorkstations(
    world,
    branch,
    'teller',
    derived.counters.map(({ counter }) => counter.id),
  );
  reconcileRoleWorkstations(
    world,
    branch,
    'loan-officer',
    derived.loanDesks.map(({ desk }) => desk.id),
  );
}

export function staffDailyWage(role: StaffRole): number {
  return role === 'loan-officer' ? LOAN_OFFICER_DAILY_WAGE_PENCE : TELLER_DAILY_WAGE_PENCE;
}

/** Unpaid staff are off the plot at shift start, so they simply leave the roster. */
function quitUnpaid(branch: Branch, staff: StaffMember, tick: number, events: SimEvent[]): void {
  events.push({
    type: 'staff.quit',
    tick,
    staffId: staff.id,
    staffName: staff.name,
    unpaidDays: staff.unpaidDays,
  });
  if (staff.x < 0) {
    branch.staff = branch.staff.filter((candidate) => candidate.id !== staff.id);
    return;
  }
  staff.fired = true;
  staff.counterId = null;
  staff.status = 'leaving';
  staff.leavingSinceTick = tick;
}

function payTeller(world: World, branch: Branch, staff: StaffMember, events: SimEvent[]): void {
  if (staff.dailyWagePence === 0) {
    // One-clock measurement lever only: a zero-cost staffing step pays no
    // wage at all. The ledger cannot post a zero-amount payment (it collapses
    // to a single entry), which would otherwise read as an unpaid morning and
    // quit the staff member — treating the day as paid is the lever's intent.
    // The default game never produces a zero wage.
    staff.unpaidDays = 0;
    staff.paidDay = currentDay(world);
    staff.status = 'walking-in';
    return;
  }
  const result = postTransaction(world.ledger, world.tick, `Wages for ${staff.name}`, [
    ...paymentEntries(world, branch, ACCOUNT_IDS.wages, staff.dailyWagePence),
  ]);
  if (result.ok) {
    staff.unpaidDays = 0;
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
    staff.unpaidDays += 1;
    noteMissedWage(world);
    events.push({
      type: 'staff.unpaid',
      tick: world.tick,
      staffId: staff.id,
      staffName: staff.name,
    });
    if (staff.unpaidDays >= STAFF_QUIT_UNPAID_DAYS) quitUnpaid(branch, staff, world.tick, events);
  }
}

function bottomGoals(branch: Branch): TilePosition[] {
  return Array.from({ length: branch.grid.width }, (_, x) => ({ x, y: branch.grid.height - 1 }));
}

function resetPath(staff: StaffMember): void {
  staff.path = [];
  staff.pathTargetX = null;
  staff.pathTargetY = null;
  staff.pathLayoutRevision = -1;
}

function moveToward(branch: Branch, staff: StaffMember, target: TilePosition): boolean {
  if (staff.x === target.x && staff.y === target.y) {
    resetPath(staff);
    return true;
  }
  const sameTarget = staff.pathTargetX === target.x && staff.pathTargetY === target.y;
  if (
    !sameTarget ||
    staff.pathLayoutRevision !== branch.layoutRevision ||
    staff.path.length === 0
  ) {
    const path = findPath(branch, staff, target);
    staff.pathTargetX = target.x;
    staff.pathTargetY = target.y;
    staff.pathLayoutRevision = branch.layoutRevision;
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

function bottomEdgePassable(branch: Branch, position: TilePosition): boolean {
  const tile = branch.grid.tiles[position.y * branch.grid.width + position.x];
  const blocking = branch.items.some(
    (item) =>
      item.type !== 'chair' &&
      itemTiles(item).some((tile) => tile.x === position.x && tile.y === position.y),
  );
  return tile?.structure !== 'wall' && !blocking;
}

function shortestEntry(
  branch: Branch,
  chair: TilePosition,
): { start: TilePosition; path: TilePosition[] } | null {
  const distances = distancesFromPositions(branch, [chair], 'staff');
  const starts = bottomGoals(branch).filter((start) => bottomEdgePassable(branch, start));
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
  const path = findPath(branch, bestStart, chair);
  return path === null ? null : { start: bestStart, path };
}

function moveOutPavement(world: World, branch: Branch, staff: StaffMember): void {
  if (isSentinel(staff)) return;
  if (staff.departureEnd === null) {
    staff.departureEnd = rollDepartureEnd(world, staff.arrivalEnd);
  }
  const exitY = endRow(staff.departureEnd, branch.grid.height);
  if (inPavementWalk(branch, staff)) {
    if (stepPavementDeparture(staff, exitY, branch.grid.height)) {
      staff.x = OFF_PLOT.x;
      staff.y = OFF_PLOT.y;
      resetPath(staff);
    }
    return;
  }
  if (!onPlot(staff)) return;
  if (staff.leavingSinceTick === null) staff.leavingSinceTick = world.tick;
  const choice = chooseDepartureCrossing(branch, staff, 'staff', staff.departureEnd);
  if (choice === null) {
    if (world.tick - staff.leavingSinceTick >= EXIT_TIMEOUT_TICKS) {
      staff.x = OFF_PLOT.x;
      staff.y = OFF_PLOT.y;
      resetPath(staff);
    }
    return;
  }
  if (staff.x === choice.crossing.x && staff.y === choice.crossing.y) {
    staff.x = PAVEMENT_INNER_X;
    resetPath(staff);
    return;
  }
  moveToward(branch, staff, choice.crossing);
}

function moveOut(world: World, branch: Branch, staff: StaffMember): void {
  if (usesPavement(branch)) {
    moveOutPavement(world, branch, staff);
    return;
  }
  if (!onPlot(staff)) return;
  if (staff.leavingSinceTick === null) staff.leavingSinceTick = world.tick;
  if (staff.y === branch.grid.height - 1) {
    staff.x = OFF_PLOT.x;
    staff.y = OFF_PLOT.y;
    resetPath(staff);
    return;
  }

  const storedBottomTarget =
    staff.pathTargetY === branch.grid.height - 1 &&
    staff.pathTargetX !== null &&
    staff.pathLayoutRevision === branch.layoutRevision &&
    staff.path.length > 0;
  let target: TilePosition | null = storedBottomTarget
    ? { x: staff.pathTargetX as number, y: branch.grid.height - 1 }
    : null;
  if (target === null) {
    const path = findPathToPositions(branch, staff, bottomGoals(branch));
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
  if (target !== null) moveToward(branch, staff, target);
  if (staff.y === branch.grid.height - 1) {
    staff.x = OFF_PLOT.x;
    staff.y = OFF_PLOT.y;
    resetPath(staff);
  }
}

/** Advances staff schedules and movement by one already-incremented tick. */
export function processStaffTick(world: World, branch: Branch): SimEvent[] {
  if (branch.staff.length === 0) return [];
  const events: SimEvent[] = [];
  const minute = minuteOfDay(world);
  const day = currentDay(world);

  // Prototype (second study): a part-time branch neither pays nor works its
  // staff on closed days — unpaid-day accrual does not apply because the
  // employment is part-time, not because the bank failed to pay.
  const staffDayOpen = !oneClockEconomy() || oneClockBranchOpen(day);
  if (minute === SHIFT_START_MINUTE && staffDayOpen) {
    for (const staff of branch.staff) {
      if (!staff.fired && staff.paidDay !== day) payTeller(world, branch, staff, events);
    }
  }
  if (minute === SHIFT_END_MINUTE) {
    for (const staff of branch.staff) {
      if (onPlot(staff) || inPavementWalk(branch, staff)) {
        // End of day emptying: a seated teller with cash in the desk ferries it
        // all to the vault before leaving for the night — the trip runs first
        // and the walk home begins when it completes.
        if (
          staff.role === 'teller' &&
          staff.counterId !== null &&
          staff.cashTrip === undefined &&
          !staff.fired
        ) {
          const deskCash = getDeskCashBalance(world, staff.counterId);
          if (deskCash > 0) {
            startCashTrip(world, branch, staff, 'evening-empty', deskCash);
          }
        }
        staff.status = 'leaving';
        staff.leavingSinceTick = world.tick;
      } else if (!staff.fired && staff.status !== 'unpaid') {
        staff.status = 'off-shift';
      }
    }
  }

  reconcileStaffCounters(world, branch);

  for (const staff of [...branch.staff]) {
    const paidToday = staff.paidDay === day;
    const canWork = inShift(world) && paidToday && !staff.fired;
    const derived = derive(branch);
    const counter =
      staff.role === 'loan-officer'
        ? derived.loanDesks.find((candidate) => candidate.desk.id === staff.counterId)
        : derived.counters.find((candidate) => candidate.counter.id === staff.counterId);

    // Active cash trips consume the teller entirely — the counter is
    // unstaffed exactly as when they leave for any reason. Trips outrank
    // leaving: the walk home begins once the trip completes.
    if (staff.cashTrip !== undefined) {
      if (staff.fired) {
        // Firing mid-trip: carried cash posts back to source so the ledger
        // never strands it — the explicit rule, honestly reported.
        reconcileAbortedTrip(world, branch, staff);
      } else if (processCashTrip(world, branch, staff)) {
        continue;
      }
    }

    if (staff.status === 'leaving' || staff.fired) {
      const canReturn = canWork && counter !== undefined && !staff.fired;
      if (!canReturn) {
        staff.status = 'leaving';
        moveOut(world, branch, staff);
        // Leaving is complete only at the sentinel: on High Street the whole
        // pavement walk happens off-plot, so a positional check would strand
        // leavers mid-corridor.
        if (isSentinel(staff)) {
          if (staff.fired)
            branch.staff = branch.staff.filter((candidate) => candidate.id !== staff.id);
          else staff.status = 'off-shift';
        }
        continue;
      }
      staff.leavingSinceTick = null;
    }

    if (!canWork) {
      if (onPlot(staff) || inPavementWalk(branch, staff)) {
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
      if (usesPavement(branch)) {
        if (inPavementWalk(branch, staff)) {
          // Mid pavement walk: step towards today's cheapest crossing. If the
          // way in is walled the teller waits at the inner pavement edge by
          // their workstation row and re-checks every tick — employees do not
          // give up, but they never silently fail either.
          const choice = chooseArrivalCrossing(branch, counter.chair, 'staff', staff.arrivalEnd);
          if (choice !== null) {
            stepPavementArrival(staff, choice.crossing.y);
          } else {
            const waitRow = Math.min(Math.max(counter.chair.y, 0), branch.grid.height - 1);
            if (staff.y !== waitRow) {
              staff.y += Math.sign(waitRow - staff.y);
            } else if (staff.x < PAVEMENT_INNER_X) {
              staff.x += 1;
            }
          }
          continue;
        }
        // Each morning's arrival re-rolls the end 50/50; the day's departure
        // then remembers it 90/10. Edge of Town never reaches this roll, so
        // its PRNG sequencing is untouched.
        staff.arrivalEnd = nextPrng(world.prng) < 0.5 ? 'north' : 'south';
        staff.departureEnd = null;
        // Staff walk the pavement even when no crossing exists yet: they wait
        // at the inner edge trying to get in rather than silently not arriving.
        const start = spawnPosition(staff.arrivalEnd, branch.grid.height);
        staff.x = start.x;
        staff.y = start.y;
        resetPath(staff);
        staff.status = 'walking-in';
        continue;
      }
      const entry = shortestEntry(branch, counter.chair);
      if (entry !== null) {
        staff.x = entry.start.x;
        staff.y = entry.start.y;
        staff.path = entry.path;
        staff.pathTargetX = counter.chair.x;
        staff.pathTargetY = counter.chair.y;
        staff.pathLayoutRevision = branch.layoutRevision;
        staff.status = 'walking-in';
      }
      continue;
    }
    const wasWalkingIn = staff.status === 'walking-in';
    const arrived = moveToward(branch, staff, counter.chair);
    staff.status = arrived ? 'at-counter' : 'walking-in';

    // Seated teller triggers, all guarded by having no active trip:
    // - Fetch (continuous): a customer being served whose withdrawal exceeds
    //   the desk cash sends the teller for the difference plus restoration to
    //   mid-band — the payout completes and the desk settles mid-band.
    // - Overflow (continuous): deposits pushing the desk to capacity send
    //   everything above mid-band to the vault; restoring only to the float
    //   would prime the very next fetch (the ping-pong defect).
    // - Morning refill (transition only): a desk below float when the teller
    //   first sits down is refilled to mid-band. Mid-day below-float
    //   operation is normal and never triggers a refill — that is exactly why
    //   the morning rule exists. Trip returns never retrigger because both
    //   fetch and overflow arithmetic land the desk precisely on mid-band,
    //   strictly above the float trigger.
    if (arrived && staff.role === 'teller' && staff.cashTrip === undefined) {
      const counterId = staff.counterId;
      if (counterId !== null) {
        const deskCash = getDeskCashBalance(world, counterId);
        const capacity = counterCashCapacity(branch, counterId);
        const midBand = counterCashMidBand(branch, counterId);
        const servedCustomer = branch.customers.find(
          (customer) => customer.counterId === counterId && customer.status === 'being-served',
        );
        const notice = branch.noticeThreshold;
        // The daily cash limit caps what the counter will actually hand over,
        // and it applies before notice: the fetch decision must use the capped
        // amount, or the teller walks off for cash the customer cannot take
        // (or for a withdrawal that will only be booked).
        const servedAccount =
          servedCustomer?.accountId != null
            ? world.savingsAccounts.find((account) => account.id === servedCustomer.accountId)
            : undefined;
        const cappedAmount =
          servedCustomer !== undefined &&
          world.dailyCashLimit.enabled &&
          servedAccount !== undefined &&
          (servedCustomer.transactionType === 'withdraw' ||
            servedCustomer.transactionType === 'close')
            ? Math.min(
                servedCustomer.transactionAmount,
                Math.max(0, world.dailyCashLimit.limitPence - servedAccount.cashPaidTodayPence),
              )
            : (servedCustomer?.transactionAmount ?? 0);
        const willBeBooked =
          servedCustomer !== undefined &&
          notice.enabled &&
          servedCustomer.visitType !== 'collection' &&
          cappedAmount >= notice.thresholdPence &&
          servedCustomer.accountId !== null &&
          branch.withdrawalBookings.every(
            (booking) => booking.accountId !== servedCustomer.accountId,
          );
        if (
          servedCustomer !== undefined &&
          (servedCustomer.transactionType === 'withdraw' ||
            servedCustomer.transactionType === 'close') &&
          cappedAmount > deskCash &&
          !willBeBooked &&
          getVaultCashBalance(world, branch) > 0
        ) {
          // Fetching only makes sense while the vault holds anything at all:
          // an empty vault means the withdrawal simply cannot be paid, and a
          // teller walking back and forth for nothing is not emergence, it is
          // farce — the refusal completes honestly instead. Partial draws
          // still make progress, so this never softens the real deadlocks.
          const fetchAmount = fetchTripAmount(cappedAmount, deskCash, midBand);
          startCashTrip(world, branch, staff, 'fetch', fetchAmount);
        } else if (deskCash >= capacity) {
          startCashTrip(world, branch, staff, 'overflow', overflowTripAmount(deskCash, midBand));
        } else if (
          wasWalkingIn &&
          drawerRefillNeedPence(world, branch, counterId) > 0 &&
          // An empty vault makes the refill pointless: the teller would walk
          // there and back carrying nothing, reseat below the float, and the
          // walking-in transition would dispatch the same empty-handed trip
          // again — the all-day ping-pong of the empty-vault deadlock. The
          // honest start to the day is simply sitting at the counter; organic
          // deposits bootstrap the vault through overflow trips instead.
          getVaultCashBalance(world, branch) > 0
        ) {
          startCashTrip(
            world,
            branch,
            staff,
            'morning-refill',
            drawerRefillNeedPence(world, branch, counterId),
          );
        }
      }
    }
  }
  return events;
}

export function createStaffMember(
  world: World,
  branch: Branch,
  role: StaffRole,
  profile: StaffProfile = baselineStaffProfile(role),
  fixedIdentity?: { name: string; look: number; dailyWagePence: Money },
): StaffMember {
  let name: string;
  if (fixedIdentity !== undefined) {
    name = fixedIdentity.name;
  } else {
    const usedNames = new Set(branch.staff.map((staff) => staff.name));
    const choices = STAFF_NAMES.filter((staffName) => !usedNames.has(staffName));
    const pool = choices.length > 0 ? choices : STAFF_NAMES;
    const index = Math.floor(nextPrng(world.prng) * pool.length) % pool.length;
    name = pool[index] ?? 'Alice';
  }
  return {
    id: `staff-${world.nextStaffNumber}`,
    role,
    name,
    rarity: profile.rarity,
    ratings: { ...profile.ratings },
    dailyWagePence: fixedIdentity?.dailyWagePence ?? staffWagePence(role, profile),
    look: fixedIdentity?.look ?? 0,
    x: OFF_PLOT.x,
    y: OFF_PLOT.y,
    status: 'off-shift',
    counterId: null,
    paidDay: null,
    unpaidDays: 0,
    path: [],
    pathTargetX: null,
    pathTargetY: null,
    pathLayoutRevision: -1,
    leavingSinceTick: null,
    fired: false,
    // Rolled lazily at the first High Street pavement spawn so Edge of Town
    // replays keep their exact PRNG sequencing; 'south' is the unused default.
    arrivalEnd: 'south',
    departureEnd: null,
  };
}

export function payHiredStaffIfNeeded(
  world: World,
  branch: Branch,
  staff: StaffMember,
): SimEvent[] {
  const events: SimEvent[] = [];
  if (inShift(world)) payTeller(world, branch, staff, events);
  reconcileStaffCounters(world, branch);
  return events;
}
