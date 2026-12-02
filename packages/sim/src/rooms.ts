import { VAULT_CAPACITY_PER_SAFE_PENCE } from './constants.js';
import {
  compareTilePositions,
  getEnclosedAreas,
  isInBounds,
  tileIndex,
  type ReadableGridState,
  type TilePosition,
} from './grid.js';
import { toMoney, type Money } from './money.js';
import { reachableMovementTiles } from './movement.js';
import { ROOM_MINIMUM_INTERIOR_TILES, requirementDefinitionsFor } from './roomRequirements.js';
import type { EnclosedArea } from './grid.js';
import { itemTiles, type Item, type ItemFacing, type ItemType, type RoomType } from './world.js';

export interface RoomRequirementStatus {
  code: string;
  text: string;
  met: boolean;
}

export interface RoomEvaluation {
  roomType: RoomType;
  tiles: TilePosition[];
  valid: boolean;
  requirements: RoomRequirementStatus[];
  unmetRequirements: Array<{ code: string; text: string }>;
}

type ReadableWorld = {
  grid: ReadableGridState;
  items: readonly Readonly<Item>[];
};

interface RoomAnalysisContext {
  enclosedAreas: EnclosedArea[];
  exterior: Set<string>;
  reachable: Set<string>;
  customerReachable: Set<string>;
}

const REQUIRED_ITEM_TYPES: Record<RoomType, readonly ItemType[]> = {
  'banking-hall': ['teller-counter', 'chair'],
  vault: ['safe'],
  office: ['desk', 'chair', 'filing-cabinet'],
};

const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  'teller-counter': 'teller counter',
  chair: 'chair',
  desk: 'desk',
  'filing-cabinet': 'filing cabinet',
  safe: 'safe',
};

function key(position: TilePosition): string {
  return `${position.x},${position.y}`;
}

function fromKey(value: string): TilePosition {
  const [x, y] = value.split(',').map(Number);
  return { x: x ?? 0, y: y ?? 0 };
}

function neighbours(position: TilePosition): TilePosition[] {
  return [
    { x: position.x, y: position.y - 1 },
    { x: position.x + 1, y: position.y },
    { x: position.x, y: position.y + 1 },
    { x: position.x - 1, y: position.y },
  ];
}

function facingOffset(facing: ItemFacing): TilePosition {
  switch (facing) {
    case 'north':
      return { x: 0, y: -1 };
    case 'east':
      return { x: 1, y: 0 };
    case 'south':
      return { x: 0, y: 1 };
    case 'west':
      return { x: -1, y: 0 };
  }
}

function exteriorOpenKeys(world: ReadableWorld): Set<string> {
  const grid = world.grid;
  const visited = new Set<string>();
  const queue: TilePosition[] = [];

  function add(position: TilePosition): void {
    if (!isInBounds(grid, position.x, position.y)) {
      return;
    }
    const tile = grid.tiles[tileIndex(grid, position.x, position.y)];
    const positionKey = key(position);
    if (tile?.structure === 'none' && !visited.has(positionKey)) {
      visited.add(positionKey);
      queue.push(position);
    }
  }

  for (let x = 0; x < grid.width; x += 1) {
    add({ x, y: 0 });
    add({ x, y: grid.height - 1 });
  }
  for (let y = 0; y < grid.height; y += 1) {
    add({ x: 0, y });
    add({ x: grid.width - 1, y });
  }

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const position = queue[cursor];
    if (position !== undefined) {
      for (const neighbour of neighbours(position)) {
        add(neighbour);
      }
    }
  }

  return visited;
}

function traversalKeys(world: ReadableWorld): Set<string> {
  const grid = world.grid;
  const blocking = new Set(
    world.items
      .filter((item) => item.type !== 'chair')
      .flatMap((item) => itemTiles(item).map((tile) => key(tile))),
  );
  const visited = new Set<string>();
  const queue: TilePosition[] = [];

  function traversable(position: TilePosition): boolean {
    if (!isInBounds(grid, position.x, position.y) || blocking.has(key(position))) {
      return false;
    }
    const structure = grid.tiles[tileIndex(grid, position.x, position.y)]?.structure;
    return structure === 'none' || structure === 'door' || structure === 'vault-door';
  }

  function add(position: TilePosition): void {
    const positionKey = key(position);
    if (traversable(position) && !visited.has(positionKey)) {
      visited.add(positionKey);
      queue.push(position);
    }
  }

  if ((world as { plotId?: string }).plotId === 'high-street') {
    // West-edge entry via the pavement: seed the boundary column structurally
    // so room validity does not depend on west-edge walling — people gather
    // outside honestly instead of the bank silently degenerating.
    for (let y = 0; y < grid.height; y += 1) {
      const position = { x: 0, y };
      const positionKey = key(position);
      if (!visited.has(positionKey) && isInBounds(grid, 0, y) && !blocking.has(positionKey)) {
        const structure = grid.tiles[tileIndex(grid, 0, y)]?.structure;
        if (structure !== undefined) {
          visited.add(positionKey);
          queue.push(position);
        }
      }
    }
  } else {
    for (let x = 0; x < grid.width; x += 1) {
      add({ x, y: grid.height - 1 });
    }
  }

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const position = queue[cursor];
    if (position !== undefined) {
      for (const neighbour of neighbours(position)) {
        add(neighbour);
      }
    }
  }

  return visited;
}

function createRoomAnalysisContext(world: ReadableWorld): RoomAnalysisContext {
  return {
    enclosedAreas: getEnclosedAreas(world),
    exterior: exteriorOpenKeys(world),
    reachable: traversalKeys(world),
    customerReachable: reachableMovementTiles(world, 'customer'),
  };
}

export function itemReachable(item: Item, reachable: ReadonlySet<string>): boolean {
  if (item.type === 'chair') {
    return reachable.has(key(item));
  }

  return itemTiles(item).some((tile) =>
    neighbours(tile).some((position) => reachable.has(key(position))),
  );
}

function counterSides(item: Item): { customer: TilePosition; staff: TilePosition } {
  // The counter faces its staff side: customers approach from the opposite side.
  const offset = facingOffset(item.facing);
  return {
    customer: { x: item.x - offset.x, y: item.y - offset.y },
    staff: { x: item.x + offset.x, y: item.y + offset.y },
  };
}

function boundaryDoors(world: ReadableWorld, roomKeys: Set<string>): TilePosition[] {
  const doors = new Set<string>();
  for (const roomKey of roomKeys) {
    for (const neighbour of neighbours(fromKey(roomKey))) {
      if (!isInBounds(world.grid, neighbour.x, neighbour.y)) {
        continue;
      }
      const structure =
        world.grid.tiles[tileIndex(world.grid, neighbour.x, neighbour.y)]?.structure;
      if (structure === 'door' || structure === 'vault-door') {
        doors.add(key(neighbour));
      }
    }
  }

  return [...doors].map(fromKey).sort(compareTilePositions);
}

function doorLeadsOutside(
  world: ReadableWorld,
  door: TilePosition,
  roomKeys: Set<string>,
  exterior: Set<string>,
): boolean {
  const pairs: Array<[TilePosition, TilePosition]> = [
    [
      { x: door.x, y: door.y - 1 },
      { x: door.x, y: door.y + 1 },
    ],
    [
      { x: door.x - 1, y: door.y },
      { x: door.x + 1, y: door.y },
    ],
  ];

  return pairs.some(([first, second]) => {
    const firstKey = key(first);
    const secondKey = key(second);
    return (
      (roomKeys.has(firstKey) && exterior.has(secondKey)) ||
      (roomKeys.has(secondKey) && exterior.has(firstKey))
    );
  });
}

function samePositions(first: readonly TilePosition[], second: readonly TilePosition[]): boolean {
  if (first.length !== second.length) {
    return false;
  }
  const secondKeys = new Set(second.map(key));
  return first.every((position) => secondKeys.has(key(position)));
}

function unreachableRequiredTypes(
  roomType: RoomType,
  itemsInRoom: readonly Item[],
  reachable: Set<string>,
): ItemType[] {
  return REQUIRED_ITEM_TYPES[roomType].filter((itemType) => {
    const instances = itemsInRoom.filter((item) => item.type === itemType);
    return instances.length > 0 && !instances.some((item) => itemReachable(item, reachable));
  });
}

function unreachableItemsText(itemTypes: readonly ItemType[]): string {
  const labels = itemTypes.map((itemType) => ITEM_TYPE_LABELS[itemType]);
  if (labels.length === 1) {
    return `A required ${labels[0]} cannot be reached from outside.`;
  }

  return `Required items cannot be reached from outside: ${labels.join(', ')}.`;
}

function adjacent(first: TilePosition, second: TilePosition): boolean {
  return Math.abs(first.x - second.x) + Math.abs(first.y - second.y) === 1;
}

function evaluateRoom(
  world: ReadableWorld,
  roomType: RoomType,
  tiles: TilePosition[],
  context: RoomAnalysisContext,
): RoomEvaluation {
  const grid = world.grid;
  const roomKeys = new Set(tiles.map(key));
  const minimumInteriorTiles = ROOM_MINIMUM_INTERIOR_TILES[roomType];
  const minimumAreaMet = tiles.length >= minimumInteriorTiles;
  const containingArea = context.enclosedAreas.find((area) =>
    area.tiles.some((position) => key(position) === key(tiles[0] ?? { x: -1, y: -1 })),
  );
  const enclosed = containingArea !== undefined;
  const fillsArea = enclosed && samePositions(tiles, containingArea.tiles);
  const floorTiles = containingArea?.tiles ?? tiles;
  const fullyFloored = floorTiles.every(
    (position) => grid.tiles[tileIndex(grid, position.x, position.y)]?.floor === 'indoor',
  );
  const foundationTileCount = tiles.filter(
    (position) => grid.tiles[tileIndex(grid, position.x, position.y)]?.foundation === true,
  ).length;
  const insideFoundation = foundationTileCount === tiles.length && tiles.length > 0;
  const doors = boundaryDoors(world, roomKeys);
  const itemsInRoom = world.items.filter((item) =>
    itemTiles(item).every((tile) => roomKeys.has(key(tile))),
  );
  const plainDoors = doors.filter(
    (position) => grid.tiles[tileIndex(grid, position.x, position.y)]?.structure === 'door',
  );
  const vaultDoors = doors.filter(
    (position) => grid.tiles[tileIndex(grid, position.x, position.y)]?.structure === 'vault-door',
  );
  const outsideDoors = doors.filter((position) =>
    doorLeadsOutside(world, position, roomKeys, context.exterior),
  );
  const counters = itemsInRoom.filter((item) => item.type === 'teller-counter');
  const counterArrangements = counters.map((counter) => {
    const sides = counterSides(counter);
    // A chair behind either footprint tile staffs the counter, matching the
    // usability derivation; the staff side is valid when either behind-tile
    // is inside and reachable.
    const staffTiles = itemTiles(counter).map((tile) => ({
      x: tile.x - (sides.customer.x - counter.x),
      y: tile.y - (sides.customer.y - counter.y),
    }));
    const chairOnStaff = world.items.some(
      (item) =>
        item.type === 'chair' && staffTiles.some((tile) => item.x === tile.x && item.y === tile.y),
    );
    return {
      sidesInside:
        roomKeys.has(key(sides.customer)) && staffTiles.some((tile) => roomKeys.has(key(tile))),
      chairOnStaff,
      sidesReachable:
        context.customerReachable.has(key(sides.customer)) &&
        staffTiles.some((tile) => context.reachable.has(key(tile))),
    };
  });
  const officeItems = {
    desk: itemsInRoom.filter((item) => item.type === 'desk'),
    chair: itemsInRoom.filter((item) => item.type === 'chair'),
    filingCabinet: itemsInRoom.filter((item) => item.type === 'filing-cabinet'),
  };
  const reachableDesks = officeItems.desk.filter((item) => itemReachable(item, context.reachable));
  const reachableChairs = officeItems.chair.filter((item) =>
    itemReachable(item, context.reachable),
  );
  const officeSeating = reachableDesks.some((desk) =>
    reachableChairs.some((chair) => itemTiles(desk).some((tile) => adjacent(tile, chair))),
  );
  const safes = itemsInRoom.filter((item) => item.type === 'safe');
  const unreachableTypes = unreachableRequiredTypes(roomType, itemsInRoom, context.reachable);

  const statusByCode: Record<string, boolean> = {
    'room-enclosed': enclosed,
    'fills-enclosed-area': !enclosed || fillsArea,
    'fully-floored': fullyFloored,
    'inside-foundation': insideFoundation,
    'banking-hall-minimum-area': minimumAreaMet,
    'vault-minimum-area': minimumAreaMet,
    'office-minimum-area': minimumAreaMet,
    'required-items-reachable': unreachableTypes.length === 0,
    'plain-door-outside': plainDoors.some((position) =>
      outsideDoors.some((door) => key(door) === key(position)),
    ),
    'teller-counter-present': counters.length > 0,
    'counter-sides-inside':
      counters.length === 0 ||
      counterArrangements.some(
        (arrangement) => arrangement.sidesInside && arrangement.sidesReachable,
      ),
    'counter-chair-staff-side':
      counters.length === 0 || counterArrangements.some((arrangement) => arrangement.chairOnStaff),
    'single-counter-complete':
      counters.length === 0 ||
      counterArrangements.some(
        (arrangement) =>
          arrangement.sidesInside && arrangement.sidesReachable && arrangement.chairOnStaff,
      ),
    'vault-door-present': vaultDoors.length > 0,
    'no-plain-door': plainDoors.length === 0,
    'no-door-outside': outsideDoors.length === 0,
    'safe-present': safes.length > 0,
    'door-present': doors.length > 0,
    'desk-present': officeItems.desk.length > 0,
    'chair-present': officeItems.chair.length > 0,
    'filing-cabinet-present': officeItems.filingCabinet.length > 0,
    'office-chair-next-to-desk': officeSeating,
  };

  const requiredTypesPresent = REQUIRED_ITEM_TYPES[roomType].some((itemType) =>
    itemsInRoom.some((item) => item.type === itemType),
  );
  const requirements = requirementDefinitionsFor(roomType)
    .filter((definition) => {
      if (definition.code === 'fills-enclosed-area') return enclosed;
      if (definition.code === 'required-items-reachable') return requiredTypesPresent;
      if (
        (definition.code === 'counter-sides-inside' ||
          definition.code === 'counter-chair-staff-side') &&
        counters.length === 0
      ) {
        return false;
      }
      if (definition.code === 'single-counter-complete') {
        return (
          counters.length > 0 &&
          Boolean(statusByCode['counter-sides-inside']) &&
          Boolean(statusByCode['counter-chair-staff-side'])
        );
      }
      return true;
    })
    .map((definition) => {
      const met = statusByCode[definition.code] ?? false;
      const minimumArea =
        definition.code === 'banking-hall-minimum-area' ||
        definition.code === 'vault-minimum-area' ||
        definition.code === 'office-minimum-area';
      return {
        code: definition.code,
        text: minimumArea
          ? met
            ? definition.text
            : `The room has an area of at least ${minimumInteriorTiles} interior tiles (currently ${tiles.length}).`
          : definition.code === 'inside-foundation' && !met
            ? `The room is within a building foundation (currently ${foundationTileCount} of ${tiles.length} tiles).`
            : definition.code === 'required-items-reachable' && !met
              ? unreachableItemsText(unreachableTypes)
              : definition.text,
        met,
      };
    });
  const unmetRequirements = requirements
    .filter((requirement) => !requirement.met)
    .map(({ code, text }) => ({ code, text }));
  const counterComplete =
    roomType !== 'banking-hall' ||
    counterArrangements.some(
      (arrangement) =>
        arrangement.sidesInside && arrangement.sidesReachable && arrangement.chairOnStaff,
    );

  return {
    roomType,
    tiles: tiles.map((position) => ({ ...position })),
    valid: unmetRequirements.length === 0 && counterComplete,
    requirements,
    unmetRequirements,
  };
}

function deriveRooms(world: ReadableWorld, context: RoomAnalysisContext): RoomEvaluation[] {
  const grid = world.grid;
  const visited = new Array<boolean>(grid.tiles.length).fill(false);
  const rooms: RoomEvaluation[] = [];

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const startIndex = tileIndex(grid, x, y);
      const roomType = grid.tiles[startIndex]?.zone;
      if (roomType === null || roomType === undefined || visited[startIndex]) {
        continue;
      }

      const tiles: TilePosition[] = [];
      const queue = [{ x, y }];
      visited[startIndex] = true;
      for (let cursor = 0; cursor < queue.length; cursor += 1) {
        const position = queue[cursor];
        if (position === undefined) {
          continue;
        }
        tiles.push(position);
        for (const neighbour of neighbours(position)) {
          if (!isInBounds(grid, neighbour.x, neighbour.y)) {
            continue;
          }
          const neighbourIndex = tileIndex(grid, neighbour.x, neighbour.y);
          if (!visited[neighbourIndex] && grid.tiles[neighbourIndex]?.zone === roomType) {
            visited[neighbourIndex] = true;
            queue.push(neighbour);
          }
        }
      }

      tiles.sort(compareTilePositions);
      rooms.push(evaluateRoom(world, roomType, tiles, context));
    }
  }

  return rooms;
}

/** Derives connected same-type zoned tile groups and evaluates their requirements. */
export function getRooms(world: ReadableWorld): RoomEvaluation[] {
  return deriveRooms(world, createRoomAnalysisContext(world));
}

/** Returns the displayed vault capacity: £100,000 per reachable safe in each valid vault. */
export function getVaultCapacity(world: ReadableWorld): Money {
  const context = createRoomAnalysisContext(world);
  const rooms = deriveRooms(world, context);
  let total = 0;
  for (const room of rooms) {
    if (room.roomType !== 'vault' || !room.valid) {
      continue;
    }
    const roomKeys = new Set(room.tiles.map(key));
    const reachableSafeCount = world.items.filter(
      (item) =>
        item.type === 'safe' && roomKeys.has(key(item)) && itemReachable(item, context.reachable),
    ).length;
    total += reachableSafeCount * VAULT_CAPACITY_PER_SAFE_PENCE;
  }

  return toMoney(total);
}
