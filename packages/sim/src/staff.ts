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
  counterCashCapacity,
  counterCashFloat,
  getDeskCashBalance,
  processCashTrip,
  reconcileAbortedTrip,
  startCashTrip,
} from './tellerCash.js';
import {
  distancesFromPositions,
  findPath,
  findPathToPositions,
  reachableMovementTiles,
} from './movement.js';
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
import { getRooms } from './rooms.js';
import { worldTimeAtTick } from './time.js';
import {
  itemTiles,
  type Branch,
  type Item,
  type StaffMember,
  type StaffRole,
  type World,
  getVaultCashBalance,
} from './world.js';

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
  /**
   * Waiting places in order: the front chair, then free office floor tiles in a
   * straight line beyond it. The line stops at a wall, the room edge or any item.
   */
  places: TilePosition[];
}

interface StaffDerived {
  revision: number;
  counters: UsableCounter[];
  loanDesks: UsableLoanDesk[];
  /** Chair tile keys claimed by usable workstations, mapped to the owning item id. */
  chairClaims: Map<string, string>;
}
const derivedCache = new WeakMap<Branch, StaffDerived>();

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
// A teller counter faces its staff side: customers interact from the side
// opposite the facing direction, and the staffing chair sits one tile into
// the faced side of either footprint tile.
function counterCustomerOffset(facing: Item['facing']): TilePosition {
  const offset = facingOffset(facing);
  return { x: -offset.x, y: -offset.y };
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

function derive(branch: Branch): StaffDerived {
  const cached = derivedCache.get(branch);
  if (cached?.revision === branch.layoutRevision) return cached;
  const reachable = reachableMovementTiles(branch);
  const customerReachable = reachableMovementTiles(branch, 'customer');
  const counterCandidates: UsableCounter[] = [];
  const counters: UsableCounter[] = [];
  const loanDesks: UsableLoanDesk[] = [];
  for (const room of getRooms(branch)) {
    if (room.roomType !== 'banking-hall' || !room.valid) continue;
    const roomKeys = new Set(room.tiles.map(key));
    const roomCounters = branch.items
      .filter((item) => item.type === 'teller-counter' && roomKeys.has(key(item)))
      .sort((a, b) => numberFromId(a.id) - numberFromId(b.id));
    for (const counter of roomCounters) {
      const customerOffset = counterCustomerOffset(counter.facing);
      const customer = { x: counter.x + customerOffset.x, y: counter.y + customerOffset.y };
      // A chair behind either footprint tile satisfies the workstation; the
      // teller stands at the chair wherever it is.
      const chair = branch.items.find(
        (item) =>
          item.type === 'chair' &&
          itemTiles(counter).some(
            (tile) => item.x === tile.x - customerOffset.x && item.y === tile.y - customerOffset.y,
          ),
      );
      // High Street drops the entry-reachability gates: people outside cannot
      // know the way in is blocked, so unusable-through-walling must surface as
      // visible pavement accumulation, not silent turn-aways. Interior and
      // structural requirements still apply everywhere.
      if (
        chair !== undefined &&
        roomKeys.has(key(customer)) &&
        roomKeys.has(key(chair)) &&
        (branch.plotId === 'high-street' ||
          (customerReachable.has(key(customer)) && reachable.has(key(chair))))
      ) {
        counterCandidates.push({ counter, chair });
      }
    }
  }
  // Structurally valid desks determine which offices applicants may enter while
  // reachability is measured; full usability then requires the front chair to be
  // reachable under the applicant chair rules.
  const offices = getRooms(branch).filter((room) => room.roomType === 'office' && room.valid);
  const itemKeys = new Set(
    branch.items.flatMap((item) => itemTiles(item).map((tile) => key(tile))),
  );
  const structural: Array<{
    desk: Item;
    chair: Item;
    frontChair: Item;
    front: TilePosition;
    rear: TilePosition;
    roomKeys: Set<string>;
    direction: TilePosition;
  }> = [];
  const enterableOfficeKeys = new Set<string>();
  for (const room of offices) {
    const roomKeys = new Set(room.tiles.map(key));
    const roomDesks = branch.items
      .filter(
        (item) => item.type === 'desk' && itemTiles(item).every((tile) => roomKeys.has(key(tile))),
      )
      .sort((a, b) => numberFromId(a.id) - numberFromId(b.id));
    for (const desk of roomDesks) {
      const direction = facingOffset(desk.facing);
      const front = { x: desk.x + direction.x, y: desk.y + direction.y };
      const rear = { x: desk.x - direction.x, y: desk.y - direction.y };
      const frontChair = branch.items.find(
        (item) => item.type === 'chair' && item.x === front.x && item.y === front.y,
      );
      const rearChair = branch.items.find(
        (item) => item.type === 'chair' && item.x === rear.x && item.y === rear.y,
      );
      if (frontChair === undefined || rearChair === undefined) continue;
      structural.push({ desk, chair: rearChair, frontChair, front, rear, roomKeys, direction });
      for (const tile of room.tiles) enterableOfficeKeys.add(key(tile));
    }
  }
  // Desks passing every structural and reachability check, with the raw floor
  // tiles of their waiting line before line-claim truncation.
  const deskCandidates: Array<{
    desk: Item;
    chair: Item;
    frontChair: Item;
    lineTiles: TilePosition[];
  }> = [];
  for (const candidate of structural) {
    // The raw waiting line beyond the front chair: free office floor tiles
    // straight ahead, stopping at a wall, the room edge or any item
    // (including chairs). Line-claim truncation happens below.
    const lineTiles: TilePosition[] = [];
    for (
      let stepIndex = 1;
      stepIndex < Math.max(branch.grid.width, branch.grid.height);
      stepIndex += 1
    ) {
      const position = {
        x: candidate.front.x + candidate.direction.x * stepIndex,
        y: candidate.front.y + candidate.direction.y * stepIndex,
      };
      if (!candidate.roomKeys.has(key(position))) break;
      const tile = branch.grid.tiles[position.y * branch.grid.width + position.x];
      if (tile?.structure !== 'none' || tile.floor !== 'indoor') break;
      if (itemKeys.has(key(position))) break;
      lineTiles.push(position);
    }
    const applicantOptions = {
      extraPassable: new Set([key(candidate.front)]),
      enterableOfficeKeys,
    };
    const frontReachable = reachableMovementTiles(branch, 'loan-applicant', applicantOptions).has(
      key(candidate.front),
    );
    if (branch.plotId === 'high-street' || (reachable.has(key(candidate.rear)) && frontReachable)) {
      deskCandidates.push({
        desk: candidate.desk,
        chair: candidate.chair,
        frontChair: candidate.frontChair,
        lineTiles,
      });
    }
  }

  // One seat, one workstation: a chair serves at most one counter or desk in
  // any capacity. Among candidates that would otherwise work, the one placed
  // first keeps the chair; the other is not usable.
  const chairClaims = new Map<string, string>();
  const orderedCandidates = [
    ...counterCandidates.map((candidate) => ({
      kind: 'counter' as const,
      item: candidate.counter,
      chairs: [candidate.chair],
      candidate,
    })),
    ...deskCandidates.map((candidate) => ({
      kind: 'desk' as const,
      item: candidate.desk,
      chairs: [candidate.chair, candidate.frontChair],
      candidate,
    })),
  ].sort((a, b) => numberFromId(a.item.id) - numberFromId(b.item.id));
  const usableDeskCandidates: typeof deskCandidates = [];
  for (const candidate of orderedCandidates) {
    const chairTiles = candidate.chairs.map((chair) => key(chair));
    if (chairTiles.some((tile) => chairClaims.has(tile))) continue;
    for (const chair of candidate.chairs) chairClaims.set(key(chair), candidate.item.id);
    if (candidate.kind === 'counter') counters.push(candidate.candidate);
    else usableDeskCandidates.push(candidate.candidate);
  }

  // A floor tile belongs to at most one desk's waiting line. Lines are claimed
  // in placement order and stop before a tile an earlier line claimed.
  const claimedLineTiles = new Set<string>();
  for (const candidate of [...usableDeskCandidates].sort(
    (a, b) => numberFromId(a.desk.id) - numberFromId(b.desk.id),
  )) {
    const places: TilePosition[] = [{ x: candidate.frontChair.x, y: candidate.frontChair.y }];
    for (const position of candidate.lineTiles) {
      if (claimedLineTiles.has(key(position))) break;
      places.push(position);
      claimedLineTiles.add(key(position));
    }
    loanDesks.push({
      desk: candidate.desk,
      chair: candidate.chair,
      frontChair: candidate.frontChair,
      places,
    });
  }

  const derived = { revision: branch.layoutRevision, counters, loanDesks, chairClaims };
  derivedCache.set(branch, derived);
  return derived;
}

export function getUsableCounters(branch: Branch): readonly UsableCounter[] {
  return derive(branch).counters;
}

export function getUsableLoanDesks(branch: Branch): readonly UsableLoanDesk[] {
  return derive(branch).loanDesks;
}

/** Explains why an office desk does or does not work as a loan desk, for hover text. */
export function loanDeskStatus(branch: Branch, desk: Item): { usable: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const deskKey = key(desk);
  const office = getRooms(branch).find(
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
  const frontChair = branch.items.find(
    (item) => item.type === 'chair' && item.x === front.x && item.y === front.y,
  );
  const rearChair = branch.items.find(
    (item) => item.type === 'chair' && item.x === rear.x && item.y === rear.y,
  );
  if (rearChair === undefined) reasons.push('no chair behind the desk');
  if (frontChair === undefined) reasons.push('no chair in front of the desk');
  if (reasons.length > 0) return { usable: false, reasons };
  const derived = derive(branch);
  const usableDesk = derived.loanDesks.find((candidate) => candidate.desk.id === desk.id);
  if (usableDesk === undefined) {
    const chairInUse = [rearChair as Item, frontChair as Item].some((chair) => {
      const owner = derived.chairClaims.get(key(chair));
      return owner !== undefined && owner !== desk.id;
    });
    if (chairInUse) reasons.push('its chair is already in use');
    if (!reachableMovementTiles(branch).has(key(rear))) {
      reasons.push('chair behind the desk is not reachable by staff');
    }
    if (reasons.length === 0) reasons.push('chair in front is not reachable by customers');
    return { usable: false, reasons };
  }
  return { usable: true, reasons };
}

/** Explains why a banking-hall counter does or does not work, for hover text. */
export function tellerCounterStatus(
  branch: Branch,
  counter: Item,
): { usable: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const counterKey = key(counter);
  const hall = getRooms(branch).find(
    (room) =>
      room.roomType === 'banking-hall' && room.tiles.some((tile) => key(tile) === counterKey),
  );
  if (hall === undefined) {
    reasons.push('not in a banking hall');
  } else if (!hall.valid) {
    reasons.push('banking hall is not valid');
  }
  const customerOffset = counterCustomerOffset(counter.facing);
  const customer = { x: counter.x + customerOffset.x, y: counter.y + customerOffset.y };
  const chair = branch.items.find(
    (item) =>
      item.type === 'chair' &&
      itemTiles(counter).some(
        (tile) => item.x === tile.x - customerOffset.x && item.y === tile.y - customerOffset.y,
      ),
  );
  if (chair === undefined) {
    reasons.push('no chair behind the counter');
    return { usable: false, reasons };
  }
  const staffSide = { x: chair.x, y: chair.y };
  const derived = derive(branch);
  if (!derived.counters.some((candidate) => candidate.counter.id === counter.id)) {
    const owner = derived.chairClaims.get(key(chair));
    if (owner !== undefined && owner !== counter.id) reasons.push('its chair is already in use');
    if (hall !== undefined && !hall.tiles.some((tile) => key(tile) === key(customer))) {
      reasons.push('customer side is outside the banking hall');
    }
    if (!reachableMovementTiles(branch).has(key(staffSide))) {
      reasons.push('chair behind the counter is not reachable by staff');
    }
    if (!reachableMovementTiles(branch, 'customer').has(key(customer))) {
      reasons.push('customer side is not reachable by customers');
    }
    if (reasons.length === 0) reasons.push('not reachable');
    return { usable: false, reasons };
  }
  return { usable: true, reasons };
}

/** Number of waiting places at a usable loan desk, for hover text. */
export function loanDeskPlaceCount(branch: Branch, desk: Item): number {
  return (
    derive(branch).loanDesks.find((candidate) => candidate.desk.id === desk.id)?.places.length ?? 0
  );
}

export function getStaffedCounterCount(branch: Branch): number {
  return branch.staff.filter(
    (staff) => staff.role === 'teller' && staff.counterId !== null && staff.status === 'at-counter',
  ).length;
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

function payTeller(world: World, branch: Branch, staff: StaffMember, events: SimEvent[]): void {
  const result = postTransaction(world.ledger, world.tick, `Wages for ${staff.name}`, [
    ...paymentEntries(world, branch, ACCOUNT_IDS.wages, staffDailyWage(staff.role)),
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

  if (minute === SHIFT_START_MINUTE) {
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
    //   the desk cash sends the teller for the difference plus the refill to
    //   minimum — the arithmetic the user signed off.
    // - Overflow (continuous): deposits pushing the desk to capacity send
    //   everything above the float to the vault; the float is never ferried.
    // - Morning refill (transition only): a desk below float when the teller
    //   first sits down is refilled to the minimum. Mid-day below-float
    //   operation is normal and never triggers a refill — that is exactly why
    //   the morning rule exists. Trip returns never retrigger because both
    //   fetch and overflow arithmetic land the desk precisely on the float.
    if (arrived && staff.role === 'teller' && staff.cashTrip === undefined) {
      const counterId = staff.counterId;
      if (counterId !== null) {
        const deskCash = getDeskCashBalance(world, counterId);
        const float = counterCashFloat(branch, counterId);
        const capacity = counterCashCapacity(branch, counterId);
        const servedCustomer = branch.customers.find(
          (customer) => customer.counterId === counterId && customer.status === 'being-served',
        );
        if (
          servedCustomer !== undefined &&
          (servedCustomer.transactionType === 'withdraw' ||
            servedCustomer.transactionType === 'close') &&
          servedCustomer.transactionAmount > deskCash &&
          getVaultCashBalance(world, branch) > 0
        ) {
          // Fetching only makes sense while the vault holds anything at all:
          // an empty vault means the withdrawal simply cannot be paid, and a
          // teller walking back and forth for nothing is not emergence, it is
          // farce — the refusal completes honestly instead. Partial draws
          // still make progress, so this never softens the real deadlocks.
          const fetchAmount = servedCustomer.transactionAmount - deskCash + float;
          startCashTrip(world, branch, staff, 'fetch', fetchAmount);
        } else if (deskCash >= capacity) {
          startCashTrip(world, branch, staff, 'overflow', deskCash - float);
        } else if (
          wasWalkingIn &&
          deskCash < float &&
          // An empty vault makes the refill pointless: the teller would walk
          // there and back carrying nothing, reseat below the float, and the
          // walking-in transition would dispatch the same empty-handed trip
          // again — the all-day ping-pong of the empty-vault deadlock. The
          // honest start to the day is simply sitting at the counter; organic
          // deposits bootstrap the vault through overflow trips instead.
          getVaultCashBalance(world, branch) > 0
        ) {
          startCashTrip(world, branch, staff, 'morning-refill', float - deskCash);
        }
      }
    }
  }
  return events;
}

export function createStaffMember(world: World, branch: Branch, role: StaffRole): StaffMember {
  const usedNames = new Set(branch.staff.map((staff) => staff.name));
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
