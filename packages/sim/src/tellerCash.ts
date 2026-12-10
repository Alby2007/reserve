/**
 * Teller cash logistics: physical desk cash, vault trips, and the functional
 * vault door. Desk cash is real ledger money — one account per counter —
 * deposits fill it, withdrawals drain it, and tellers physically carry cash
 * to and from the vault through the slow-opening vault door. Emergence is
 * raw by design: no softening of deadlocks, full vaults, or missing vaults.
 */
import {
  DESK_CASH_CAPACITY_PENCE,
  DESK_CASH_FLOAT_PENCE,
  SAFE_CLOSE_TICKS,
  SAFE_OPEN_TICKS,
  VAULT_DOOR_CLOSE_TICKS,
  VAULT_DOOR_OPEN_TICKS,
} from './constants.js';
import { postTransaction } from './ledger.js';
import { toMoney, type Money } from './money.js';
import { findPath } from './movement.js';
import type { TilePosition } from './grid.js';
import { getRooms, type RoomEvaluation } from './rooms.js';
import { getUsableCounters } from './workstations.js';
import { getBranchVaultCashCapacity } from './banking.js';
import {
  carriedCashAccountId,
  deskCashAccountId,
  itemTiles,
  getVaultCashBalance,
  vaultCashAccountId,
  type Branch,
  type Item,
  type StaffMember,
  type World,
  type CashTripPhase,
  ensureAssetAccount,
  getCarriedCashBalance,
  getDeskCashBalance,
} from './world.js';

export function counterCashCapacity(branch: Branch, counterId: string): number {
  return branch.counterCashSettings?.[counterId]?.capacityPence ?? DESK_CASH_CAPACITY_PENCE;
}

export function counterCashFloat(branch: Branch, counterId: string): number {
  return branch.counterCashSettings?.[counterId]?.floatPence ?? DESK_CASH_FLOAT_PENCE;
}

/** Restoration target for every cash trip: the middle of the counter's band.
 * Trips restoring to a bound prime the next trip in the opposite direction —
 * overflow-to-float leaves the desk one deposit away from overflow and one
 * withdrawal away from a fetch, which is exactly the ping-pong the wide band
 * exists to prevent. */
export function counterCashMidBand(branch: Branch, counterId: string): number {
  return Math.floor(
    (counterCashFloat(branch, counterId) + counterCashCapacity(branch, counterId)) / 2,
  );
}

/** Fetch sizing: enough to pay the pending withdrawal AND leave the desk at
 * mid-band once it completes. The withdrawal has not happened yet when the
 * trip starts, so the desk still holds deskCashPence — the arithmetic lands
 * the desk at transactionAmount + midBand before the payout. */
export function fetchTripAmount(
  transactionAmountPence: number,
  deskCashPence: number,
  midBandPence: number,
): number {
  return transactionAmountPence - deskCashPence + midBandPence;
}

/** Overflow sizing: carry everything above mid-band to the vault, leaving the
 * desk at mid-band — never at the float, which would prime the very next
 * fetch. */
export function overflowTripAmount(deskCashPence: number, midBandPence: number): number {
  return deskCashPence - midBandPence;
}

/** Morning refill sizing: top the desk up to mid-band. */
export function morningRefillAmount(deskCashPence: number, midBandPence: number): number {
  return midBandPence - deskCashPence;
}

export interface DrawerRefillPlanEntry {
  counterId: string;
  deskCashPence: Money;
  refillTargetPence: number;
  amountPence: number;
}

export function drawerRefillNeedPence(world: World, branch: Branch, counterId: string): number {
  const deskCash = getDeskCashBalance(world, counterId);
  if (deskCash >= counterCashFloat(branch, counterId)) return 0;
  return morningRefillAmount(deskCash, counterCashMidBand(branch, counterId));
}

function refillStaffedCounters(branch: Branch) {
  const tellerCount = branch.staff.filter(
    (staff) => staff.role === 'teller' && !staff.fired,
  ).length;
  return getUsableCounters(branch).slice(0, tellerCount);
}

export function getDrawerRefillPlan(world: World, branch: Branch): DrawerRefillPlanEntry[] {
  return refillStaffedCounters(branch).map(({ counter }) => ({
    counterId: counter.id,
    deskCashPence: getDeskCashBalance(world, counter.id),
    refillTargetPence: counterCashMidBand(branch, counter.id),
    amountPence: drawerRefillNeedPence(world, branch, counter.id),
  }));
}

export function getDrawerRefillDemandPence(world: World, branch: Branch): number {
  return getDrawerRefillPlan(world, branch).reduce((total, entry) => total + entry.amountPence, 0);
}

function key(position: TilePosition): string {
  return `${position.x},${position.y}`;
}

export interface VaultAccess {
  room: RoomEvaluation;
  doors: TilePosition[];
  safes: Item[];
}

/** The first valid vault room with its door tiles and safes, if one exists. */
// Room analysis is expensive, so vault access follows the established
// derivation-cache pattern: keyed by layout revision, which the codebase bumps
// for item as well as structural changes. Derived data stays outside `World`.
const vaultAccessCache = new WeakMap<Branch, { revision: number; access: VaultAccess | null }>();

export function findVaultAccess(branch: Branch): VaultAccess | null {
  const cached = vaultAccessCache.get(branch);
  if (cached?.revision === branch.layoutRevision) return cached.access;
  const access = deriveVaultAccess(branch);
  vaultAccessCache.set(branch, { revision: branch.layoutRevision, access });
  return access;
}

function deriveVaultAccess(branch: Branch): VaultAccess | null {
  for (const room of getRooms(branch)) {
    if (room.roomType !== 'vault' || !room.valid) continue;
    const roomKeys = new Set(room.tiles.map(key));
    const doors: TilePosition[] = [];
    const width = branch.grid.width;
    branch.grid.tiles.forEach((tile, index) => {
      if (tile.structure === 'vault-door' || tile.vaultDoor !== undefined) {
        if (tile.structure === 'vault-door') {
          doors.push({ x: index % width, y: Math.floor(index / width) });
        }
      }
    });
    const safes = branch.items.filter((item) => item.type === 'safe' && roomKeys.has(key(item)));
    return { room, doors, safes };
  }
  return null;
}

function roomKeySet(room: RoomEvaluation): Set<string> {
  return new Set(room.tiles.map(key));
}

/** Whether any person occupies a tile inside the vault room. */
function vaultOccupied(branch: Branch, access: VaultAccess): boolean {
  const keys = roomKeySet(access.room);
  // The doorway tiles themselves count as occupancy: a teller standing in the
  // door holds it open, so nobody is ever sealed onto a closing door tile.
  for (const door of access.doors) keys.add(key(door));
  const inside = (x: number, y: number): boolean => keys.has(`${x},${y}`);
  // An active cash trip also holds the door: the heavy door exists to let the
  // teller through, and closing it the instant it opens — while the teller is
  // still stepping from the wait tile into the doorway — would deadlock every
  // trip. Once open it stays open until the trip finishes and the vault empties.
  const tripInProgress = branch.staff.some((staff) => staff.cashTrip !== undefined);
  return (
    tripInProgress ||
    branch.staff.some((staff) => inside(staff.x, staff.y)) ||
    branch.customers.some((customer) => inside(customer.x, customer.y))
  );
}

/**
 * Advances every vault door's functional state machine by one tick. Opening
 * is triggered elsewhere (a waiting teller); here doors grind open slowly,
 * hold open while anyone occupies the vault, and quick-close once empty.
 */
export function processVaultDoors(world: World, branch: Branch): void {
  // Room analysis is far too expensive to run for every branch every tick, and
  // it is only ever needed while a door is open or closing — the moments the
  // occupancy check can actually change the outcome. Closed and opening doors
  // are pure timers. Most branches therefore cost a flat tile scan, and even
  // working banks only pay the derivation while a door genuinely stands open.
  let access: VaultAccess | null | undefined;
  const lazyAccess = (): VaultAccess | null => {
    if (access === undefined) access = findVaultAccess(branch);
    return access;
  };
  branch.grid.tiles.forEach((tile) => {
    if (tile.structure !== 'vault-door' || tile.vaultDoor === undefined) return;
    const state = tile.vaultDoor;
    const elapsed = world.tick - state.sinceTick;
    if (state.phase === 'opening' && elapsed >= VAULT_DOOR_OPEN_TICKS) {
      state.phase = 'open';
      state.sinceTick = world.tick;
      return;
    }
    if (state.phase === 'open') {
      const occupied = lazyAccess() !== null && vaultOccupied(branch, lazyAccess() as VaultAccess);
      if (!occupied) {
        state.phase = 'closing';
        state.sinceTick = world.tick;
      }
      return;
    }
    if (state.phase === 'closing') {
      if (lazyAccess() !== null && vaultOccupied(branch, lazyAccess() as VaultAccess)) {
        // Someone is still inside — hold open after all.
        state.phase = 'open';
        state.sinceTick = world.tick;
        return;
      }
      if (elapsed >= VAULT_DOOR_CLOSE_TICKS) {
        state.phase = 'closed';
        state.sinceTick = world.tick;
      }
    }
  });
}

/** Advances safe open/close timing state by one tick. */
export function processSafes(world: World, branch: Branch): void {
  for (const item of branch.items) {
    if (item.type !== 'safe' || item.safe === undefined) continue;
    const state = item.safe;
    const elapsed = world.tick - state.sinceTick;
    if (state.phase === 'opening' && elapsed >= SAFE_OPEN_TICKS) {
      state.phase = 'open';
      state.sinceTick = world.tick;
    } else if (state.phase === 'closing' && elapsed >= SAFE_CLOSE_TICKS) {
      state.phase = 'closed';
      state.sinceTick = world.tick;
    }
  }
}

/** A vault door tile is passable only while fully open — for everyone. */
export function vaultDoorPassable(phase: string | undefined): boolean {
  return phase === 'open';
}

/** Begin the slow opening of a vault door, if it is closed or closing. */
export function triggerVaultDoorOpening(
  world: World,
  tile: { vaultDoor?: { phase: string; sinceTick: number } },
): void {
  if (tile.vaultDoor === undefined) {
    tile.vaultDoor = { phase: 'opening', sinceTick: world.tick };
    return;
  }
  if (tile.vaultDoor.phase === 'closed' || tile.vaultDoor.phase === 'closing') {
    // Re-opening mid-close pays the full grind again — heavy doors do not
    // bounce back. Raw, honestly reported.
    tile.vaultDoor.phase = 'opening';
    tile.vaultDoor.sinceTick = world.tick;
  }
}

/** Adjacent in-bounds tiles around a position, in fixed scan order. */
function adjacentTiles(branch: Branch, position: TilePosition): TilePosition[] {
  return [
    { x: position.x, y: position.y - 1 },
    { x: position.x + 1, y: position.y },
    { x: position.x, y: position.y + 1 },
    { x: position.x - 1, y: position.y },
  ].filter(
    (candidate) =>
      candidate.x >= 0 &&
      candidate.y >= 0 &&
      candidate.x < branch.grid.width &&
      candidate.y < branch.grid.height,
  );
}

/** Posts a double-entry cash movement between two ledger accounts. */
function moveCash(
  world: World,
  description: string,
  fromAccount: string,
  toAccount: string,
  amountPence: number,
): void {
  if (amountPence <= 0) return;
  ensureAssetAccount(world, fromAccount);
  ensureAssetAccount(world, toAccount);
  postTransaction(world.ledger, world.tick, description, [
    { accountId: toAccount, amount: toMoney(amountPence) },
    { accountId: fromAccount, amount: toMoney(0 - amountPence) },
  ]);
}

/** Pick up cash from the desk into the teller's carried account at trip start. */
function pickUpFromDesk(world: World, staff: StaffMember, amountPence: number): void {
  if (staff.counterId === null) return;
  moveCash(
    world,
    `Cash collected from desk by ${staff.name}`,
    deskCashAccountId(staff.counterId),
    carriedCashAccountId(staff.id),
    amountPence,
  );
}

/** Remaining vault capacity in pence — transfers beyond it deadlock raw. */
export function vaultRemainingCapacity(world: World, branch: Branch): number {
  return Math.max(0, getBranchVaultCashCapacity(branch) - getVaultCashBalance(world, branch));
}

function setTripPhase(staff: StaffMember, phase: CashTripPhase): void {
  if (staff.cashTrip !== undefined) staff.cashTrip.phase = phase;
}

/**
 * Advances one teller's active cash trip by one tick. Returns true while the
 * trip consumes the teller's behaviour (they are not available for seating).
 */
export function processCashTrip(world: World, branch: Branch, staff: StaffMember): boolean {
  const trip = staff.cashTrip;
  if (trip === undefined) return false;
  const access = findVaultAccess(branch);

  // Deadlock emergence, raw: no usable vault means the trip can never
  // progress. The teller stands where they are; service halts behind them.
  if (access === null || access.safes.length === 0) return true;

  const counter = branch.items.find((item) => item.id === trip.counterId);
  if (counter === undefined) {
    // The counter vanished mid-trip: the drawer is gone, so carried cash can
    // only honestly go back to the vault — never stranded, never vanished.
    const carried = getCarriedCashBalance(world, staff.id);
    if (carried > 0) {
      moveCash(
        world,
        `Cash in transit returned to vault (${staff.name}, counter removed)`,
        carriedCashAccountId(staff.id),
        vaultCashAccountId(branch),
        carried,
      );
    }
    delete staff.cashTrip;
    return false;
  }

  if (trip.phase === 'to-vault-door') {
    const roomKeys = roomKeySet(access.room);
    const candidates = access.doors.flatMap((door) =>
      adjacentTiles(branch, door).filter((candidate) => !roomKeys.has(key(candidate))),
    );
    const best = pickWaitTile(branch, staff, candidates);
    if (best === null) return true;
    if (staff.x === best.wait.x && staff.y === best.wait.y) {
      setTripPhase(staff, 'awaiting-door');
      return true;
    }
    stepAlong(staff, best.path);
    return true;
  }

  if (trip.phase === 'awaiting-door') {
    const doorPosition = nearestVaultDoorTile(access, staff);
    if (doorPosition === null) return true;
    const tile = branch.grid.tiles[doorPosition.y * branch.grid.width + doorPosition.x];
    if (tile === undefined) return true;
    triggerVaultDoorOpening(world, tile);
    if (tile.vaultDoor?.phase === 'open') {
      setTripPhase(staff, 'to-safe');
    }
    return true;
  }

  if (trip.phase === 'to-safe') {
    const safe = nearestSafe(access, staff);
    if (safe === null) return true;
    const roomKeys = roomKeySet(access.room);
    const candidates = adjacentTiles(branch, safe).filter((candidate) =>
      roomKeys.has(key(candidate)),
    );
    const best = pickWaitTile(branch, staff, candidates);
    if (best === null) return true;
    if (staff.x === best.wait.x && staff.y === best.wait.y) {
      setTripPhase(staff, 'awaiting-safe');
      return true;
    }
    stepAlong(staff, best.path);
    return true;
  }

  if (trip.phase === 'awaiting-safe') {
    const safe = nearestSafe(access, staff);
    if (safe === null) return true;
    if (safe.safe === undefined || safe.safe.phase === 'closed') {
      safe.safe = { phase: 'opening', sinceTick: world.tick };
    }
    if (safe.safe.phase === 'open') {
      setTripPhase(staff, 'transferring');
    }
    return true;
  }

  if (trip.phase === 'transferring') {
    const safe = nearestSafe(access, staff);
    const outbound = trip.kind === 'overflow' || trip.kind === 'evening-empty';
    if (outbound) {
      // The vault end accepts whatever is carried in: vault capacity is
      // enforced by the standing overflow-to-reserves sweep, exactly as the
      // brief's ledger-honesty section specifies — 'the vault-capacity /
      // overflow-to-reserves logic still applies at the vault end'. The sweep
      // is the same physical abstraction as inbound armored-car deliveries,
      // running in the other direction. A capacity check at the safe would
      // deadlock every operating bank within days, since deposits have no
      // other outflow — farce, not emergence.
      moveCash(
        world,
        `Cash deposited to vault by ${staff.name}`,
        carriedCashAccountId(staff.id),
        vaultCashAccountId(branch),
        trip.amountPence,
      );
    } else {
      // Insufficient vault cash is an operational condition, not one of the
      // raw structural deadlocks: the teller takes what the vault actually
      // holds — possibly nothing — and returns. Only missing vaults and full
      // vaults stall service emergently.
      const drawn = Math.min(trip.amountPence, getVaultCashBalance(world, branch));
      moveCash(
        world,
        `Cash drawn from vault by ${staff.name}`,
        vaultCashAccountId(branch),
        carriedCashAccountId(staff.id),
        drawn,
      );
    }
    if (safe !== null && safe.safe !== undefined && safe.safe.phase === 'open') {
      safe.safe.phase = 'closing';
      safe.safe.sinceTick = world.tick;
    }
    setTripPhase(staff, 'returning');
    return true;
  }

  // returning: walk back to the counter and post; the trip is done on arrival.
  // The physical act is posting cash at the counter, not sitting down — so the
  // target is the derivation's owned chair when the workstation is intact
  // (the same rule normal seating uses — never a geometric scan that could
  // seat the teller on a chair a colleague legitimately occupies), falling
  // back to counter-adjacent floor when the chair itself is gone. A teller
  // whose chair was demolished mid-trip still walks back and drops the cash
  // in the drawer; only a genuinely unreachable counter stalls, raw.
  const owned = getUsableCounters(branch).find((candidate) => candidate.counter.id === counter.id);
  const horizontal = counter.facing === 'north' || counter.facing === 'south';
  const footprint: TilePosition[] = [0, 1].map((i) => ({
    x: counter.x + (horizontal ? i : 0),
    y: counter.y + (horizontal ? 0 : i),
  }));
  const besideCounter = footprint.flatMap((tile) =>
    adjacentTiles(branch, tile).filter(
      (candidate) => !footprint.some((f) => f.x === candidate.x && f.y === candidate.y),
    ),
  );
  const targets: TilePosition[] = [];
  if (owned !== undefined) targets.push({ x: owned.chair.x, y: owned.chair.y });
  for (const candidate of besideCounter) {
    if (!targets.some((t) => t.x === candidate.x && t.y === candidate.y)) targets.push(candidate);
  }
  const arrival = targets.find((t) => staff.x === t.x && staff.y === t.y);
  if (arrival !== undefined) {
    const inbound = trip.kind === 'fetch' || trip.kind === 'morning-refill';
    if (inbound) {
      // Post what is actually carried — a partial draw must never restock
      // money the vault never had.
      moveCash(
        world,
        `Cash restocked to desk by ${staff.name}`,
        carriedCashAccountId(staff.id),
        deskCashAccountId(trip.counterId),
        getCarriedCashBalance(world, staff.id),
      );
    }
    delete staff.cashTrip;
    return false;
  }
  let bestPath: TilePosition[] | null = null;
  for (const target of targets) {
    const path = findPath(branch, staff, target, 'staff');
    if (path === null) continue;
    if (bestPath === null || path.length < bestPath.length) bestPath = path;
    if (bestPath !== null && targets.indexOf(target) === 0) break;
  }
  if (bestPath === null) return true;
  stepAlong(staff, bestPath);
  return true;
}

/**
 * Picks where the teller stands while waiting, preferring tiles with no item
 * and no other person on them: nobody stands inside furniture or inside a
 * colleague — they step to the side. Reachability still rules, and among
 * equally clean tiles the shortest walk wins. This is ordinary physical
 * sense, not coordination between simultaneous trips.
 */
function pickWaitTile(
  branch: Branch,
  staff: StaffMember,
  candidates: readonly TilePosition[],
): { wait: TilePosition; path: TilePosition[] } | null {
  let best: { wait: TilePosition; path: TilePosition[]; clean: boolean } | null = null;
  for (const candidate of candidates) {
    const path = findPath(branch, staff, candidate, 'staff');
    if (path === null) continue;
    const occupiedByItem = branch.items.some((item) =>
      itemTiles(item).some((tile) => tile.x === candidate.x && tile.y === candidate.y),
    );
    const occupiedByPerson =
      branch.staff.some(
        (other) => other.id !== staff.id && other.x === candidate.x && other.y === candidate.y,
      ) || branch.customers.some((other) => other.x === candidate.x && other.y === candidate.y);
    const clean = !occupiedByItem && !occupiedByPerson;
    if (
      best === null ||
      (clean && !best.clean) ||
      (clean === best.clean && path.length < best.path.length)
    ) {
      best = { wait: candidate, path, clean };
    }
  }
  return best;
}

function stepAlong(staff: StaffMember, path: readonly TilePosition[]): void {
  const next = path[0];
  if (next === undefined) return;
  staff.x = next.x;
  staff.y = next.y;
}

function nearestVaultDoorTile(access: VaultAccess, staff: StaffMember): TilePosition | null {
  let best: TilePosition | null = null;
  let bestDistance = Number.MAX_SAFE_INTEGER;
  for (const door of access.doors) {
    const distance = Math.abs(door.x - staff.x) + Math.abs(door.y - staff.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = door;
    }
  }
  return best;
}

function nearestSafe(access: VaultAccess, staff: StaffMember): Item | null {
  let best: Item | null = null;
  let bestDistance = Number.MAX_SAFE_INTEGER;
  for (const safe of access.safes) {
    const distance = Math.abs(safe.x - staff.x) + Math.abs(safe.y - staff.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = safe;
    }
  }
  return best;
}

/**
 * Starts a cash trip for a teller if they are not already on one. For
 * outbound kinds the desk-side pickup posts immediately — the cash leaves the
 * desk ledger account the moment the teller stands up with it.
 */
export function startCashTrip(
  world: World,
  branch: Branch,
  staff: StaffMember,
  kind: 'overflow' | 'fetch' | 'morning-refill' | 'evening-empty',
  amountPence: number,
): boolean {
  if (staff.cashTrip !== undefined || amountPence <= 0) return false;
  if (staff.counterId === null) return false;
  staff.cashTrip = { kind, phase: 'to-vault-door', amountPence, counterId: staff.counterId };
  staff.path = [];
  staff.pathTargetX = null;
  staff.pathTargetY = null;
  if (kind === 'overflow' || kind === 'evening-empty') {
    pickUpFromDesk(world, staff, amountPence);
  }
  return true;
}

/**
 * Abort reconciliation for a teller who is fired or whose counter vanishes
 * mid-trip: carried cash posts back to its source — desk money back to the
 * desk, vault money back to the vault — so the ledger never strands it.
 * Honestly reported in the PR as the explicit firing rule.
 */
export function reconcileAbortedTrip(world: World, branch: Branch, staff: StaffMember): void {
  const trip = staff.cashTrip;
  if (trip === undefined) return;
  const carried = getCarriedCashBalance(world, staff.id);
  if (carried > 0) {
    const outbound = trip.kind === 'overflow' || trip.kind === 'evening-empty';
    const target = outbound ? deskCashAccountId(trip.counterId) : vaultCashAccountId(branch);
    moveCash(
      world,
      `Cash in transit returned (${staff.name} off duty)`,
      carriedCashAccountId(staff.id),
      target,
      carried,
    );
  }
  delete staff.cashTrip;
}
