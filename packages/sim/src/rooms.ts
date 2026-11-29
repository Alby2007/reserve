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
import { requirementDefinitionsFor } from './roomRequirements.js';
import type { Item, ItemFacing, RoomType } from './world.js';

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
    world.items.filter((item) => item.type !== 'chair').map((item) => key(item)),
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

function itemReachable(item: Item, reachable: Set<string>): boolean {
  if (item.type === 'chair') {
    return reachable.has(key(item));
  }

  return neighbours(item).some((position) => reachable.has(key(position)));
}

function counterSides(item: Item): { customer: TilePosition; staff: TilePosition } {
  const offset = facingOffset(item.facing);
  return {
    customer: { x: item.x + offset.x, y: item.y + offset.y },
    staff: { x: item.x - offset.x, y: item.y - offset.y },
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

function evaluateRoom(
  world: ReadableWorld,
  roomType: RoomType,
  tiles: TilePosition[],
): RoomEvaluation {
  const grid = world.grid;
  const roomKeys = new Set(tiles.map(key));
  const enclosedAreas = getEnclosedAreas(world);
  const containingArea = enclosedAreas.find((area) =>
    area.tiles.some((position) => key(position) === key(tiles[0] ?? { x: -1, y: -1 })),
  );
  const fillsArea = containingArea !== undefined && samePositions(tiles, containingArea.tiles);
  const floorTiles = containingArea?.tiles ?? tiles;
  const fullyFloored = floorTiles.every(
    (position) => grid.tiles[tileIndex(grid, position.x, position.y)]?.floor === 'indoor',
  );
  const doors = boundaryDoors(world, roomKeys);
  const exterior = exteriorOpenKeys(world);
  const reachable = traversalKeys(world);
  const itemsInRoom = world.items.filter((item) => roomKeys.has(key(item)));
  const plainDoors = doors.filter(
    (position) => grid.tiles[tileIndex(grid, position.x, position.y)]?.structure === 'door',
  );
  const vaultDoors = doors.filter(
    (position) => grid.tiles[tileIndex(grid, position.x, position.y)]?.structure === 'vault-door',
  );
  const outsideDoors = doors.filter((position) =>
    doorLeadsOutside(world, position, roomKeys, exterior),
  );
  const counters = itemsInRoom.filter((item) => item.type === 'teller-counter');
  const counterArrangements = counters.map((counter) => {
    const sides = counterSides(counter);
    const chairOnStaff = world.items.some(
      (item) => item.type === 'chair' && item.x === sides.staff.x && item.y === sides.staff.y,
    );
    return {
      sidesInside: roomKeys.has(key(sides.customer)) && roomKeys.has(key(sides.staff)),
      chairOnStaff,
      reachable:
        reachable.has(key(sides.customer)) &&
        reachable.has(key(sides.staff)) &&
        itemReachable(counter, reachable),
    };
  });
  const officeItems = {
    desk: itemsInRoom.filter((item) => item.type === 'desk'),
    chair: itemsInRoom.filter((item) => item.type === 'chair'),
    filingCabinet: itemsInRoom.filter((item) => item.type === 'filing-cabinet'),
  };
  const safes = itemsInRoom.filter((item) => item.type === 'safe');

  let requiredItemsReachable: boolean;
  if (roomType === 'banking-hall') {
    requiredItemsReachable = counterArrangements.some(
      (arrangement) => arrangement.sidesInside && arrangement.chairOnStaff && arrangement.reachable,
    );
  } else if (roomType === 'office') {
    const required = [...officeItems.desk, ...officeItems.chair, ...officeItems.filingCabinet];
    requiredItemsReachable =
      officeItems.desk.length > 0 &&
      officeItems.chair.length > 0 &&
      officeItems.filingCabinet.length > 0 &&
      required.every((item) => itemReachable(item, reachable));
  } else {
    requiredItemsReachable =
      safes.length > 0 && safes.some((item) => itemReachable(item, reachable));
  }

  const statusByCode: Record<string, boolean> = {
    'fills-enclosed-area': fillsArea,
    'fully-floored': fullyFloored,
    'required-items-reachable': requiredItemsReachable,
    'plain-door-outside': plainDoors.some((position) =>
      outsideDoors.some((door) => key(door) === key(position)),
    ),
    'teller-counter-present': counters.length > 0,
    'counter-sides-inside': counterArrangements.some((arrangement) => arrangement.sidesInside),
    'counter-chair-staff-side': counterArrangements.some(
      (arrangement) => arrangement.sidesInside && arrangement.chairOnStaff,
    ),
    'vault-door-present': vaultDoors.length > 0,
    'no-plain-door': plainDoors.length === 0,
    'no-door-outside': outsideDoors.length === 0,
    'safe-present': safes.length > 0,
    'door-present': doors.length > 0,
    'desk-present': officeItems.desk.length > 0,
    'chair-present': officeItems.chair.length > 0,
    'filing-cabinet-present': officeItems.filingCabinet.length > 0,
  };

  const requirements = requirementDefinitionsFor(roomType).map((definition) => ({
    code: definition.code,
    text: definition.text,
    met: statusByCode[definition.code] ?? false,
  }));
  const unmetRequirements = requirements
    .filter((requirement) => !requirement.met)
    .map(({ code, text }) => ({ code, text }));

  return {
    roomType,
    tiles: tiles.map((position) => ({ ...position })),
    valid: unmetRequirements.length === 0,
    requirements,
    unmetRequirements,
  };
}

/** Derives connected same-type zoned tile groups and evaluates their requirements. */
export function getRooms(world: ReadableWorld): RoomEvaluation[] {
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
      rooms.push(evaluateRoom(world, roomType, tiles));
    }
  }

  return rooms;
}

/** Returns the displayed vault capacity: currently £100,000 per safe in each valid vault. */
export function getVaultCapacity(world: ReadableWorld): Money {
  let total = 0;
  for (const room of getRooms(world)) {
    if (room.roomType !== 'vault' || !room.valid) {
      continue;
    }
    const roomKeys = new Set(room.tiles.map(key));
    const safeCount = world.items.filter(
      (item) => item.type === 'safe' && roomKeys.has(key(item)),
    ).length;
    total += safeCount * VAULT_CAPACITY_PER_SAFE_PENCE;
  }

  return toMoney(total);
}
