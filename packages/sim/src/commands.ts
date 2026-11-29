import { DOOR_COST_PREMIUM_PENCE, FLOOR_COST_PENCE, WALL_COST_PENCE } from './constants.js';
import type { CommandRejectedEvent, SimEvent } from './events.js';
import { isInBounds, tileIndex, type TilePosition } from './grid.js';
import { ACCOUNT_IDS, postTransaction, type LedgerEntry } from './ledger.js';
import { formatMoney, isMoneyValue, toMoney, type Money } from './money.js';
import { getCashBalance, type FloorKind, type StructureKind, type World } from './world.js';

export interface DebugSpendCommand {
  type: 'debug.spend';
  amount: number;
}

export interface BuildFoundationCommand {
  type: 'build.foundation';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BuildFloorCommand {
  type: 'build.floor';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BuildWallCommand {
  type: 'build.wall';
  from: TilePosition;
  to: TilePosition;
}

export interface BuildDoorCommand {
  type: 'build.door';
  x: number;
  y: number;
}

export interface BuildDemolishCommand {
  type: 'build.demolish';
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Command =
  | DebugSpendCommand
  | BuildFoundationCommand
  | BuildFloorCommand
  | BuildWallCommand
  | BuildDoorCommand
  | BuildDemolishCommand;

export type CommandQuote =
  | { ok: true; cost: Money; refund: Money; affectedTiles: TilePosition[] }
  | { ok: false; reason: string };

interface TileMutation extends TilePosition {
  floor: FloorKind;
  structure: StructureKind;
  bookValue: Money;
}

type CommandPlan =
  | {
      ok: true;
      commandType: string;
      description: string;
      cost: Money;
      refund: Money;
      affectedTiles: TilePosition[];
      mutations: TileMutation[];
      entries: LedgerEntry[];
    }
  | { ok: false; commandType: string; reason: string };

function rejection(world: World, commandType: string, reason: string): CommandRejectedEvent {
  return { type: 'command.rejected', tick: world.tick, commandType, reason };
}

function commandTypeOf(command: unknown): string {
  if (typeof command !== 'object' || command === null || !('type' in command)) {
    return 'unknown';
  }

  const type = command.type;
  return typeof type === 'string' ? type : 'unknown';
}

function isNonNegativeSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
}

function isPositiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function validPosition(position: TilePosition): boolean {
  return isNonNegativeSafeInteger(position.x) && isNonNegativeSafeInteger(position.y);
}

function rectangleIsInBounds(
  world: World,
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  return (
    isNonNegativeSafeInteger(x) &&
    isNonNegativeSafeInteger(y) &&
    isPositiveSafeInteger(width) &&
    isPositiveSafeInteger(height) &&
    x + width <= world.grid.width &&
    y + height <= world.grid.height
  );
}

function mutationAt(
  world: World,
  mutations: Map<string, TileMutation>,
  x: number,
  y: number,
): { tileFloor: FloorKind; tileStructure: StructureKind; bookValue: Money } {
  const key = `${x},${y}`;
  const existing = mutations.get(key);
  if (existing !== undefined) {
    return {
      tileFloor: existing.floor,
      tileStructure: existing.structure,
      bookValue: existing.bookValue,
    };
  }

  const tile = world.grid.tiles[tileIndex(world.grid, x, y)];
  return {
    tileFloor: tile?.floor ?? 'ground',
    tileStructure: tile?.structure ?? 'none',
    bookValue: tile?.bookValue ?? toMoney(0),
  };
}

function recordMutation(
  world: World,
  mutations: Map<string, TileMutation>,
  x: number,
  y: number,
  floor: FloorKind,
  structure: StructureKind,
  addedBookValue: number,
): void {
  const current = mutationAt(world, mutations, x, y);
  mutations.set(`${x},${y}`, {
    x,
    y,
    floor,
    structure,
    bookValue: toMoney(current.bookValue + addedBookValue),
  });
}

function finishConstructionPlan(
  world: World,
  commandType: string,
  description: string,
  costValue: number,
  mutations: Map<string, TileMutation>,
  noOpReason: string,
): CommandPlan {
  const changed = [...mutations.values()].sort(
    (first, second) => first.y - second.y || first.x - second.x,
  );
  if (changed.length === 0) {
    return { ok: false, commandType, reason: noOpReason };
  }

  if (!Number.isSafeInteger(costValue) || costValue <= 0) {
    return { ok: false, commandType, reason: 'construction cost must be a positive safe integer' };
  }

  const cash = getCashBalance(world);
  if (costValue > cash) {
    return {
      ok: false,
      commandType,
      reason: `insufficient cash: cost is ${formatMoney(toMoney(costValue))} but only ${formatMoney(toMoney(cash))} is available`,
    };
  }

  const cost = toMoney(costValue);
  return {
    ok: true,
    commandType,
    description,
    cost,
    refund: toMoney(0),
    affectedTiles: changed.map(({ x, y }) => ({ x, y })),
    mutations: changed,
    entries: [
      { accountId: ACCOUNT_IDS.premises, amount: cost },
      { accountId: ACCOUNT_IDS.cash, amount: toMoney(0 - cost) },
    ],
  };
}

function planDebugSpend(world: World, command: DebugSpendCommand): CommandPlan {
  const commandType = command.type;
  if (!isMoneyValue(command.amount) || command.amount <= 0) {
    return {
      ok: false,
      commandType,
      reason: 'spend amount must be a positive integer number of pence',
    };
  }

  const cash = getCashBalance(world);
  if (command.amount > cash) {
    return {
      ok: false,
      commandType,
      reason: `insufficient cash: cost is ${formatMoney(toMoney(command.amount))} but only ${formatMoney(toMoney(cash))} is available`,
    };
  }

  const amount = toMoney(command.amount);
  return {
    ok: true,
    commandType,
    description: 'Debug spend',
    cost: amount,
    refund: toMoney(0),
    affectedTiles: [],
    mutations: [],
    entries: [
      { accountId: ACCOUNT_IDS.miscellaneousExpense, amount },
      { accountId: ACCOUNT_IDS.cash, amount: toMoney(0 - amount) },
    ],
  };
}

function planFoundation(world: World, command: BuildFoundationCommand): CommandPlan {
  const commandType = command.type;
  if (!isPositiveSafeInteger(command.width) || !isPositiveSafeInteger(command.height)) {
    return { ok: false, commandType, reason: 'foundation dimensions must be positive integers' };
  }
  if (command.width < 3 || command.height < 3) {
    return { ok: false, commandType, reason: 'foundation must be at least 3 x 3' };
  }
  if (!rectangleIsInBounds(world, command.x, command.y, command.width, command.height)) {
    return { ok: false, commandType, reason: 'foundation rectangle is out of bounds' };
  }

  const mutations = new Map<string, TileMutation>();
  let cost = 0;

  for (let y = command.y; y < command.y + command.height; y += 1) {
    for (let x = command.x; x < command.x + command.width; x += 1) {
      const tile = world.grid.tiles[tileIndex(world.grid, x, y)];
      if (tile === undefined) {
        return { ok: false, commandType, reason: 'foundation rectangle is out of bounds' };
      }

      const perimeter =
        x === command.x ||
        y === command.y ||
        x === command.x + command.width - 1 ||
        y === command.y + command.height - 1;

      if (perimeter && tile.structure === 'none') {
        recordMutation(world, mutations, x, y, tile.floor, 'wall', WALL_COST_PENCE);
        cost += WALL_COST_PENCE;
      } else if (!perimeter && tile.structure === 'none' && tile.floor === 'ground') {
        recordMutation(world, mutations, x, y, 'indoor', 'none', FLOOR_COST_PENCE);
        cost += FLOOR_COST_PENCE;
      }
    }
  }

  return finishConstructionPlan(
    world,
    commandType,
    'Build foundation',
    cost,
    mutations,
    'foundation would not change any tiles',
  );
}

function planFloor(world: World, command: BuildFloorCommand): CommandPlan {
  const commandType = command.type;
  if (!isPositiveSafeInteger(command.width) || !isPositiveSafeInteger(command.height)) {
    return { ok: false, commandType, reason: 'floor dimensions must be positive integers' };
  }
  if (!rectangleIsInBounds(world, command.x, command.y, command.width, command.height)) {
    return { ok: false, commandType, reason: 'floor rectangle is out of bounds' };
  }

  const mutations = new Map<string, TileMutation>();
  let cost = 0;

  for (let y = command.y; y < command.y + command.height; y += 1) {
    for (let x = command.x; x < command.x + command.width; x += 1) {
      const tile = world.grid.tiles[tileIndex(world.grid, x, y)];
      if (tile === undefined) {
        return { ok: false, commandType, reason: 'floor rectangle is out of bounds' };
      }

      if (tile.floor === 'ground' && tile.structure === 'none') {
        recordMutation(world, mutations, x, y, 'indoor', 'none', FLOOR_COST_PENCE);
        cost += FLOOR_COST_PENCE;
      }
    }
  }

  return finishConstructionPlan(
    world,
    commandType,
    'Build floor',
    cost,
    mutations,
    'floor rectangle would not change any tiles',
  );
}

function planWall(world: World, command: BuildWallCommand): CommandPlan {
  const commandType = command.type;
  if (!validPosition(command.from) || !validPosition(command.to)) {
    return { ok: false, commandType, reason: 'wall endpoints must be non-negative integer tiles' };
  }
  if (
    !isInBounds(world.grid, command.from.x, command.from.y) ||
    !isInBounds(world.grid, command.to.x, command.to.y)
  ) {
    return { ok: false, commandType, reason: 'wall line is out of bounds' };
  }

  const horizontal = command.from.y === command.to.y;
  const vertical = command.from.x === command.to.x;
  if (!horizontal && !vertical) {
    return { ok: false, commandType, reason: 'wall line must be horizontal or vertical' };
  }

  const mutations = new Map<string, TileMutation>();
  let cost = 0;
  const positions: TilePosition[] = [];

  if (horizontal) {
    const y = command.from.y;
    const start = Math.min(command.from.x, command.to.x);
    const end = Math.max(command.from.x, command.to.x);
    for (let x = start; x <= end; x += 1) {
      positions.push({ x, y });
    }
  } else {
    const x = command.from.x;
    const start = Math.min(command.from.y, command.to.y);
    const end = Math.max(command.from.y, command.to.y);
    for (let y = start; y <= end; y += 1) {
      positions.push({ x, y });
    }
  }

  for (const position of positions) {
    const tile = world.grid.tiles[tileIndex(world.grid, position.x, position.y)];
    if (tile?.structure === 'none') {
      recordMutation(world, mutations, position.x, position.y, tile.floor, 'wall', WALL_COST_PENCE);
      cost += WALL_COST_PENCE;
    }
  }

  return finishConstructionPlan(
    world,
    commandType,
    'Build wall',
    cost,
    mutations,
    'wall line would not change any tiles',
  );
}

function structureAt(world: World, x: number, y: number): StructureKind {
  if (!isInBounds(world.grid, x, y)) {
    return 'none';
  }

  return world.grid.tiles[tileIndex(world.grid, x, y)]?.structure ?? 'none';
}

function isSupportStructure(structure: StructureKind): boolean {
  return structure === 'wall' || structure === 'door';
}

function planDoor(world: World, command: BuildDoorCommand): CommandPlan {
  const commandType = command.type;
  if (!isNonNegativeSafeInteger(command.x) || !isNonNegativeSafeInteger(command.y)) {
    return { ok: false, commandType, reason: 'door position must be a non-negative integer tile' };
  }
  if (!isInBounds(world.grid, command.x, command.y)) {
    return { ok: false, commandType, reason: 'door position is out of bounds' };
  }

  const tile = world.grid.tiles[tileIndex(world.grid, command.x, command.y)];
  if (tile?.structure === 'door') {
    return { ok: false, commandType, reason: 'tile already holds a door' };
  }
  if (tile?.structure !== 'wall') {
    return { ok: false, commandType, reason: 'doors can only be placed on wall tiles' };
  }

  const north = structureAt(world, command.x, command.y - 1);
  const south = structureAt(world, command.x, command.y + 1);
  const east = structureAt(world, command.x + 1, command.y);
  const west = structureAt(world, command.x - 1, command.y);
  const verticalSupport =
    isSupportStructure(north) &&
    isSupportStructure(south) &&
    !isSupportStructure(east) &&
    !isSupportStructure(west);
  const horizontalSupport =
    isSupportStructure(east) &&
    isSupportStructure(west) &&
    !isSupportStructure(north) &&
    !isSupportStructure(south);

  if (!verticalSupport && !horizontalSupport) {
    return {
      ok: false,
      commandType,
      reason: 'door requires wall or door neighbours on two opposite sides only',
    };
  }

  const mutations = new Map<string, TileMutation>();
  recordMutation(
    world,
    mutations,
    command.x,
    command.y,
    tile.floor,
    'door',
    DOOR_COST_PREMIUM_PENCE,
  );

  return finishConstructionPlan(
    world,
    commandType,
    'Build door',
    DOOR_COST_PREMIUM_PENCE,
    mutations,
    'door would not change any tiles',
  );
}

function planDemolish(world: World, command: BuildDemolishCommand): CommandPlan {
  const commandType = command.type;
  if (!isPositiveSafeInteger(command.width) || !isPositiveSafeInteger(command.height)) {
    return { ok: false, commandType, reason: 'demolition dimensions must be positive integers' };
  }
  if (!rectangleIsInBounds(world, command.x, command.y, command.width, command.height)) {
    return { ok: false, commandType, reason: 'demolition rectangle is out of bounds' };
  }

  const mutations = new Map<string, TileMutation>();
  let removedBookValue = 0;

  for (let y = command.y; y < command.y + command.height; y += 1) {
    for (let x = command.x; x < command.x + command.width; x += 1) {
      const tile = world.grid.tiles[tileIndex(world.grid, x, y)];
      if (tile === undefined) {
        return { ok: false, commandType, reason: 'demolition rectangle is out of bounds' };
      }

      if (tile.floor !== 'ground' || tile.structure !== 'none' || tile.bookValue !== 0) {
        removedBookValue += tile.bookValue;
        mutations.set(`${x},${y}`, {
          x,
          y,
          floor: 'ground',
          structure: 'none',
          bookValue: toMoney(0),
        });
      }
    }
  }

  const changed = [...mutations.values()].sort(
    (first, second) => first.y - second.y || first.x - second.x,
  );
  if (changed.length === 0) {
    return { ok: false, commandType, reason: 'demolition would not change any tiles' };
  }
  if (!Number.isSafeInteger(removedBookValue) || removedBookValue < 0) {
    return { ok: false, commandType, reason: 'removed book value must be a safe integer' };
  }

  const removed = toMoney(removedBookValue);
  const refund = toMoney(Math.floor(removedBookValue / 2));
  const writeOff = toMoney(removedBookValue - refund);

  return {
    ok: true,
    commandType,
    description: 'Demolish construction',
    cost: toMoney(0),
    refund,
    affectedTiles: changed.map(({ x, y }) => ({ x, y })),
    mutations: changed,
    entries: [
      { accountId: ACCOUNT_IDS.cash, amount: refund },
      { accountId: ACCOUNT_IDS.premises, amount: toMoney(0 - removed) },
      { accountId: ACCOUNT_IDS.writeOffs, amount: writeOff },
    ],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function malformed(commandType: string): CommandPlan {
  return { ok: false, commandType, reason: `malformed command: ${commandType}` };
}

function hasRectangleShape(command: Record<string, unknown>): boolean {
  return 'x' in command && 'y' in command && 'width' in command && 'height' in command;
}

function hasPositionShape(value: unknown): boolean {
  return isRecord(value) && 'x' in value && 'y' in value;
}

function planCommand(world: World, command: unknown): CommandPlan {
  const commandType = commandTypeOf(command);
  if (!isRecord(command) || typeof command['type'] !== 'string') {
    return { ok: false, commandType, reason: `unknown command: ${commandType}` };
  }

  switch (command['type']) {
    case 'debug.spend':
      if (!('amount' in command)) {
        return malformed(commandType);
      }
      return planDebugSpend(world, command as unknown as DebugSpendCommand);
    case 'build.foundation':
      if (!hasRectangleShape(command)) {
        return malformed(commandType);
      }
      return planFoundation(world, command as unknown as BuildFoundationCommand);
    case 'build.floor':
      if (!hasRectangleShape(command)) {
        return malformed(commandType);
      }
      return planFloor(world, command as unknown as BuildFloorCommand);
    case 'build.wall':
      if (!hasPositionShape(command['from']) || !hasPositionShape(command['to'])) {
        return malformed(commandType);
      }
      return planWall(world, command as unknown as BuildWallCommand);
    case 'build.door':
      if (!('x' in command) || !('y' in command)) {
        return malformed(commandType);
      }
      return planDoor(world, command as unknown as BuildDoorCommand);
    case 'build.demolish':
      if (!hasRectangleShape(command)) {
        return malformed(commandType);
      }
      return planDemolish(world, command as unknown as BuildDemolishCommand);
    default:
      return { ok: false, commandType, reason: `unknown command: ${commandType}` };
  }
}

export function quoteCommand(world: World, command: unknown): CommandQuote {
  const plan = planCommand(world, command);
  if (!plan.ok) {
    return { ok: false, reason: plan.reason };
  }

  return {
    ok: true,
    cost: plan.cost,
    refund: plan.refund,
    affectedTiles: plan.affectedTiles.map((position) => ({ ...position })),
  };
}

export function applyCommand(world: World, command: unknown): SimEvent[] {
  const plan = planCommand(world, command);
  if (!plan.ok) {
    return [rejection(world, plan.commandType, plan.reason)];
  }

  const result = postTransaction(world.ledger, world.tick, plan.description, plan.entries);
  if (!result.ok) {
    return [rejection(world, plan.commandType, result.reason)];
  }

  for (const mutation of plan.mutations) {
    const tile = world.grid.tiles[tileIndex(world.grid, mutation.x, mutation.y)];
    if (tile !== undefined) {
      tile.floor = mutation.floor;
      tile.structure = mutation.structure;
      tile.bookValue = mutation.bookValue;
    }
  }

  const events: SimEvent[] = [
    {
      type: 'ledger.transaction-posted',
      tick: world.tick,
      transactionId: result.transaction.id,
      description: result.transaction.description,
    },
  ];

  if (plan.affectedTiles.length > 0) {
    events.push({
      type: 'world.tiles-changed',
      tick: world.tick,
      tiles: plan.affectedTiles.map((position) => ({ ...position })),
    });
  }

  events.push({ type: 'command.accepted', tick: world.tick, commandType: plan.commandType });
  return events;
}
