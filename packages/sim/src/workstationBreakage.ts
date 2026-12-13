/**
 * Read-only workstation breakage query: given the world and a build command,
 * which teller counters and loan desks work now and would not work afterwards,
 * and why. The answer warns the player before they pay for a placement that
 * stops a working workstation — the command itself stays allowed.
 *
 * The after-layout is computed on a throwaway copy of the branch: the plan's
 * tile mutations, item placements and removals are applied to the copy and the
 * ordinary workstation derivation runs there. Nothing in the real world is
 * touched, and because the copy is a fresh object the layout-revision caches
 * in movement, rooms and workstations simply recompute against it — nothing
 * stale can leak back. The module is a leaf: it reads the command plan but no
 * module imports it except the public surface.
 */
import { planCommand, type CommandPlan } from './commands.js';
import { tileIndex } from './grid.js';
import {
  getUsableCounters,
  getUsableLoanDesks,
  loanDeskStatus,
  tellerCounterStatus,
  type WorkstationLayoutView,
} from './workstations.js';
import type { Branch, Item, World } from './world.js';

/** The command types whose plans can change a layout. Anything else never breaks a workstation. */
const LAYOUT_COMMAND_TYPES = new Set([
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
]);

export interface WorkstationBreakage {
  kind: 'counter' | 'desk';
  /** The affected item in the real branch — never the copy — so callers can outline it. */
  item: Item;
  /** Why it does not work afterwards, in the status functions' own words. */
  reasons: string[];
}

/**
 * A deep-enough copy of the branch for layout derivation: tiles are copied
 * because mutations write into them; item objects are shared because the plan
 * only ever adds or removes whole items, never edits one. Everything else the
 * derivation reads (grid dimensions, revision) comes along with the spread.
 */
function copyBranchForPlan(branch: Branch): Branch {
  return {
    ...branch,
    grid: {
      ...branch.grid,
      tiles: branch.grid.tiles.map((tile) => ({ ...tile })),
    },
    items: [...branch.items],
  };
}

// The query runs while the pointer moves, so the expensive part — the branch
// copy plus the before/after workstation derivations — is memoised per branch,
// keyed by layout revision and the exact command. The plan itself is cheap
// validation work the preview already pays for in the quote, so it is planned
// fresh every call: only successful plans reach the cache, because a refused
// plan depends on state the key does not capture (cash, who is standing where)
// and the red refusal preview masks the warning in that case anyway.
interface CacheEntry {
  revision: number;
  commandKey: string;
  result: WorkstationBreakage[];
}
const breakageCache = new WeakMap<Branch, CacheEntry>();

type PlanOk = Extract<CommandPlan, { ok: true }>;

/**
 * Counters and loan desks that work now but would not work after the command,
 * with the reason in the status functions' own words. Empty when the command
 * is refused, is not a layout command, or breaks nothing. The counter or desk
 * the command itself removes is never reported — selling a counter's chair
 * reports the counter; selling the counter reports nothing.
 */
export function workstationBreakageAfter(world: World, command: unknown): WorkstationBreakage[] {
  if (
    typeof command !== 'object' ||
    command === null ||
    !('type' in command) ||
    !LAYOUT_COMMAND_TYPES.has(String(command.type))
  ) {
    return [];
  }
  const plan = planCommand(world, command);
  if (!plan.ok) return [];
  const branch = plan.branch;
  if (branch === undefined) return [];
  const commandKey = JSON.stringify(command);
  const cached = breakageCache.get(branch);
  if (
    cached !== undefined &&
    cached.revision === branch.layoutRevision &&
    cached.commandKey === commandKey
  ) {
    return cached.result;
  }
  const result = breakageAgainstPlan(plan, branch);
  breakageCache.set(branch, {
    revision: branch.layoutRevision,
    commandKey,
    result,
  });
  return result;
}

function breakageAgainstPlan(plan: PlanOk, branch: Branch): WorkstationBreakage[] {
  const beforeCounters = new Set(getUsableCounters(branch).map((usable) => usable.counter.id));
  const beforeDesks = new Set(getUsableLoanDesks(branch).map((usable) => usable.desk.id));
  if (beforeCounters.size === 0 && beforeDesks.size === 0) return [];

  const removedIds = new Set(plan.itemRemovalIds);
  const copy = copyBranchForPlan(branch);
  for (const mutation of plan.mutations) {
    const tile = copy.grid.tiles[tileIndex(copy.grid, mutation.x, mutation.y)];
    if (tile === undefined) continue;
    tile.floor = mutation.floor;
    tile.foundation = mutation.foundation;
    tile.structure = mutation.structure;
    tile.bookValue = mutation.bookValue;
    tile.zone = mutation.zone;
    if (mutation.doorOrientation !== undefined) {
      tile.doorOrientation = mutation.doorOrientation;
    } else {
      delete tile.doorOrientation;
    }
  }
  copy.items = copy.items.filter((item) => !removedIds.has(item.id));
  for (const item of plan.itemPlacements) copy.items.push({ ...item });
  copy.layoutRevision += 1;

  const afterCounters = new Set(getUsableCounters(copy).map((usable) => usable.counter.id));
  const afterDesks = new Set(getUsableLoanDesks(copy).map((usable) => usable.desk.id));
  const breakages: WorkstationBreakage[] = [];
  for (const item of branch.items) {
    if (removedIds.has(item.id)) continue;
    if (
      item.type === 'teller-counter' &&
      beforeCounters.has(item.id) &&
      !afterCounters.has(item.id)
    ) {
      breakages.push({
        kind: 'counter',
        item,
        reasons: copyReasons(copy, item, 'counter'),
      });
    }
    if (item.type === 'desk' && beforeDesks.has(item.id) && !afterDesks.has(item.id)) {
      breakages.push({
        kind: 'desk',
        item,
        reasons: copyReasons(copy, item, 'desk'),
      });
    }
  }
  return breakages;
}

/** The after-state reason in the status functions' own words, measured on the copy. */
function copyReasons(copy: Branch, item: Item, kind: 'counter' | 'desk'): string[] {
  const copyItem = copy.items.find((candidate) => candidate.id === item.id);
  if (copyItem === undefined) return ['not reachable'];
  const status =
    kind === 'counter' ? tellerCounterStatus(copy, copyItem) : loanDeskStatus(copy, copyItem);
  return status.reasons.length > 0 ? status.reasons : ['not reachable'];
}

export interface BrokenWorkstations {
  counters: Item[];
  desks: Item[];
}

/**
 * Every teller counter or desk in the branch that does not currently work —
 * whether something broke it or it was never finished. The persistent marker
 * and the header count read this; it is cheap because the derivation behind it
 * is already cached per layout revision.
 */
export function brokenWorkstations(branch: WorkstationLayoutView): BrokenWorkstations {
  const usableCounters = new Set(getUsableCounters(branch).map((usable) => usable.counter.id));
  const usableDesks = new Set(getUsableLoanDesks(branch).map((usable) => usable.desk.id));
  const counters: Item[] = [];
  const desks: Item[] = [];
  for (const item of branch.items) {
    if (item.type === 'teller-counter' && !usableCounters.has(item.id)) counters.push(item);
    if (item.type === 'desk' && !usableDesks.has(item.id)) desks.push(item);
  }
  return { counters, desks };
}

/** Cursor-text noun for a breakage list: the shared kind, or the generic word when mixed. */
export function breakageNoun(breakages: readonly WorkstationBreakage[]): string {
  const plural = breakages.length !== 1;
  const kinds = new Set(breakages.map((breakage) => breakage.kind));
  if (kinds.size > 1) return 'workstations';
  const kind = breakages[0]?.kind;
  if (kind === 'counter') return plural ? 'counters' : 'counter';
  if (kind === 'desk') return plural ? 'loan desks' : 'loan desk';
  return plural ? 'workstations' : 'workstation';
}
