/**
 * Workstation topology derivation: which teller counters and loan desks are
 * usable, the chair each one owns, and the status explanations behind them.
 * Pure function of branch layout — no staff behaviour lives here. The results
 * are cached per layout revision, exactly as they were inside staff.ts.
 */
import { reachableMovementTiles } from './movement.js';
import { getRooms } from './rooms.js';
import type { ReadableGridState, TilePosition } from './grid.js';
import { itemTiles, type Branch, type Item } from './world.js';

/**
 * Everything workstation derivation reads, shaped readonly so render-side
 * callers holding a deeply immutable world can query without a cast — the same
 * contract `MovementWorld` and the rooms module's readable input already use.
 * The derivation genuinely never writes: its cache lives in a module-level
 * WeakMap keyed by object identity, not on the branch.
 */
export type WorkstationLayoutView = {
  grid: ReadableGridState;
  items: readonly Readonly<Item>[];
  layoutRevision: number;
};

export interface UsableCounter {
  counter: Item;
  chair: Item;
}

export interface UsableLoanDesk {
  desk: Item;
  /** The officer's chair: the front chair, on the side the desk faces toward. */
  chair: Item;
  /** The applicants' chair: the rear chair, behind the desk. */
  applicantChair: Item;
  /**
   * Waiting places in order: the rear (applicant) chair, then free office floor
   * tiles in a straight line beyond it, continuing opposite the facing direction.
   * The line stops at a wall, the room edge or any item.
   */
  places: TilePosition[];
  /**
   * Whether loan applicants can physically reach this desk through public
   * circulation. Derivation lists every desk staff can work at — officers seat
   * wherever their own chair is reachable — while `getUsableLoanDesks` filters
   * to the desks customers can actually use.
   */
  applicantReachable: boolean;
}

interface StaffDerived {
  revision: number;
  counters: UsableCounter[];
  loanDesks: UsableLoanDesk[];
  /** Chair tile keys claimed by usable workstations, mapped to the owning item id. */
  chairClaims: Map<string, string>;
}
const derivedCache = new WeakMap<WorkstationLayoutView, StaffDerived>();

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
export function derive(branch: WorkstationLayoutView): StaffDerived {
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
      // Entry potential is modeled inside the reachability flood itself: High
      // Street seeds assume the west edge can be crossed, so walling the bank
      // in does not silently turn workstations unusable — but interior
      // circulation requirements apply on every plot. A counter reachable only
      // through staff-only circulation does not work for customers.
      if (
        chair !== undefined &&
        roomKeys.has(key(customer)) &&
        roomKeys.has(key(chair)) &&
        customerReachable.has(key(customer)) &&
        reachable.has(key(chair))
      ) {
        counterCandidates.push({ counter, chair });
      }
    }
  }
  // Structurally valid desks determine which offices applicants may enter while
  // reachability is measured; full usability then requires the rear chair to be
  // reachable under the applicant chair rules.
  const offices = getRooms(branch).filter((room) => room.roomType === 'office' && room.valid);
  const itemKeys = new Set(
    branch.items.flatMap((item) => itemTiles(item).map((tile) => key(tile))),
  );
  const structural: Array<{
    desk: Item;
    chair: Item;
    applicantChair: Item;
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
      // The officer sits on the facing side — deeper in the office — and
      // applicants take the rear chair nearer the entrance side.
      structural.push({
        desk,
        chair: frontChair,
        applicantChair: rearChair,
        front,
        rear,
        roomKeys,
        direction,
      });
      for (const tile of room.tiles) enterableOfficeKeys.add(key(tile));
    }
  }
  // Desks passing every structural and reachability check, with the raw floor
  // tiles of their waiting line before line-claim truncation.
  const deskCandidates: Array<{
    desk: Item;
    chair: Item;
    applicantChair: Item;
    lineTiles: TilePosition[];
    applicantReachable: boolean;
  }> = [];
  for (const candidate of structural) {
    // The raw waiting line beyond the rear chair: free office floor tiles
    // continuing opposite the facing direction, stopping at a wall, the room
    // edge or any item (including chairs). Line-claim truncation happens below.
    const lineTiles: TilePosition[] = [];
    for (
      let stepIndex = 1;
      stepIndex < Math.max(branch.grid.width, branch.grid.height);
      stepIndex += 1
    ) {
      const position = {
        x: candidate.rear.x - candidate.direction.x * stepIndex,
        y: candidate.rear.y - candidate.direction.y * stepIndex,
      };
      if (!candidate.roomKeys.has(key(position))) break;
      const tile = branch.grid.tiles[position.y * branch.grid.width + position.x];
      if (tile?.structure !== 'none' || tile.floor !== 'indoor') break;
      if (itemKeys.has(key(position))) break;
      lineTiles.push(position);
    }
    const applicantOptions = {
      extraPassable: new Set([key(candidate.rear)]),
      enterableOfficeKeys,
    };
    const rearReachable = reachableMovementTiles(branch, 'loan-applicant', applicantOptions).has(
      key(candidate.rear),
    );
    // Staffability depends only on the officer's own access: staff circulation
    // is not zoning-restricted, so an officer can work a desk applicants cannot
    // reach. Applicant reachability is annotated rather than gated, and
    // `getUsableLoanDesks` filters on it — the customer-facing truth.
    if (reachable.has(key(candidate.front))) {
      deskCandidates.push({
        desk: candidate.desk,
        chair: candidate.chair,
        applicantChair: candidate.applicantChair,
        lineTiles,
        applicantReachable: rearReachable,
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
      chairs: [candidate.chair, candidate.applicantChair],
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
    const places: TilePosition[] = [
      { x: candidate.applicantChair.x, y: candidate.applicantChair.y },
    ];
    for (const position of candidate.lineTiles) {
      if (claimedLineTiles.has(key(position))) break;
      places.push(position);
      claimedLineTiles.add(key(position));
    }
    loanDesks.push({
      desk: candidate.desk,
      chair: candidate.chair,
      applicantChair: candidate.applicantChair,
      places,
      applicantReachable: candidate.applicantReachable,
    });
  }

  const derived = { revision: branch.layoutRevision, counters, loanDesks, chairClaims };
  derivedCache.set(branch, derived);
  return derived;
}

export function getUsableCounters(branch: WorkstationLayoutView): readonly UsableCounter[] {
  return derive(branch).counters;
}

export function getUsableLoanDesks(branch: WorkstationLayoutView): readonly UsableLoanDesk[] {
  return derive(branch).loanDesks.filter((candidate) => candidate.applicantReachable);
}

/** Explains why an office desk does or does not work as a loan desk, for hover text. */
export function loanDeskStatus(
  branch: WorkstationLayoutView,
  desk: Item,
): { usable: boolean; reasons: string[] } {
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
  const derivedDesk = derived.loanDesks.find((candidate) => candidate.desk.id === desk.id);
  if (derivedDesk !== undefined) {
    if (derivedDesk.applicantReachable) return { usable: true, reasons };
    // Staff can work the desk but applicants cannot arrive. Distinguish a
    // physically walled-in rear chair from the circulation case: staff access
    // passes through unzoned enclosed floor, so a rear chair staff can reach
    // but applicants cannot is a public-circulation failure — zoning is the fix.
    if (reachableMovementTiles(branch).has(key(rear))) {
      reasons.push(
        'customers cannot reach it through public circulation — zone a public route to the office',
      );
    } else {
      reasons.push('chair behind the desk is not reachable at all');
    }
    return { usable: false, reasons };
  }
  const chairInUse = [rearChair as Item, frontChair as Item].some((chair) => {
    const owner = derived.chairClaims.get(key(chair));
    return owner !== undefined && owner !== desk.id;
  });
  if (chairInUse) reasons.push('its chair is already in use');
  if (!reachableMovementTiles(branch).has(key(front))) {
    reasons.push('chair in front of the desk is not reachable by staff');
  }
  if (reasons.length === 0) reasons.push('chair behind the desk is not reachable by customers');
  return { usable: false, reasons };
}

/** Explains why a banking-hall counter does or does not work, for hover text. */
export function tellerCounterStatus(
  branch: WorkstationLayoutView,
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
export function loanDeskPlaceCount(branch: WorkstationLayoutView, desk: Item): number {
  return (
    derive(branch).loanDesks.find((candidate) => candidate.desk.id === desk.id)?.places.length ?? 0
  );
}

export function getStaffedCounterCount(branch: Branch): number {
  return branch.staff.filter(
    (staff) => staff.role === 'teller' && staff.counterId !== null && staff.status === 'at-counter',
  ).length;
}
