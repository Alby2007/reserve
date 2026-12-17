import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getCashBalance,
  getRooms,
  getVaultCapacity,
  hashWorld,
  quoteCommand,
  serialise,
  deserialise,
  replay,
  SAVE_VERSION,
  tileIndex,
  type Command,
  type RoomType,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function expectRejected(world: World, command: Command): string {
  const before = hashWorld(world);
  const quote = quoteCommand(world, command);
  const events = applyCommand(world, command);
  expect(quote.ok).toBe(false);
  expect(events).toHaveLength(1);
  expect(events[0]?.type).toBe('command.rejected');
  expect(hashWorld(world)).toBe(before);
  return events[0]?.type === 'command.rejected' ? events[0].reason : '';
}

/** Builds three minimum-size enclosed rooms: hall and vault share an internal vault door; office is separate. */
function createValidRoomWorld(): World {
  const world = createWorld({ seed: 7 });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 6 });
  send(world, { type: 'build.foundation', x: 7, y: 2, width: 5, height: 4 });
  send(world, { type: 'build.foundation', x: 13, y: 1, width: 6, height: 6 });
  send(world, { type: 'build.door', x: 4, y: 6 });
  send(world, { type: 'build.vault-door', x: 7, y: 3 });
  send(world, { type: 'build.door', x: 15, y: 6 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 4, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 14, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 4, y: 3, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 9, y: 4, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 15, y: 3, roomType: 'office' });
  return world;
}

function room(world: World, roomType: RoomType) {
  const result = getRooms(world.branches[0]).find((candidate) => candidate.roomType === roomType);
  expect(result).toBeDefined();
  if (result === undefined) {
    throw new Error('missing room');
  }
  return result;
}

describe('M2 valid room fixtures', () => {
  it('creates one valid banking hall, vault and office with vault capacity', () => {
    const world = createValidRoomWorld();
    const rooms = getRooms(world.branches[0]);
    console.log(
      JSON.stringify(
        rooms.map(({ roomType, valid, unmetRequirements }) => ({
          roomType,
          valid,
          unmetRequirements,
        })),
      ),
    );
    expect(room(world, 'banking-hall').valid).toBe(true);
    expect(room(world, 'banking-hall').tiles).toHaveLength(20);
    expect(room(world, 'vault').valid).toBe(true);
    expect(room(world, 'vault').tiles).toHaveLength(6);
    expect(room(world, 'office').valid).toBe(true);
    expect(room(world, 'office').tiles).toHaveLength(16);
    expect(getVaultCapacity(world.branches[0])).toBe(10_000_000);

    const minimumRequirements = [
      [
        'banking-hall',
        'banking-hall-minimum-area',
        'The room has an area of at least 20 interior tiles.',
      ],
      ['vault', 'vault-minimum-area', 'The room has an area of at least 6 interior tiles.'],
      ['office', 'office-minimum-area', 'The room has an area of at least 16 interior tiles.'],
    ] as const;
    for (const [roomType, code, text] of minimumRequirements) {
      const result = room(world, roomType);
      const codes = result.requirements.map((requirement) => requirement.code);
      expect(codes.indexOf(code)).toBeGreaterThan(codes.indexOf('fully-floored'));
      expect(codes.indexOf(code)).toBeLessThan(codes.indexOf('required-items-reachable'));
      expect(result.requirements.find((requirement) => requirement.code === code)?.text).toBe(text);
    }
  });
});

function equipmentBookSum(world: World): number {
  return world.branches[0].items.reduce((total, item) => total + item.bookValue, 0);
}

function expectAssetInvariants(world: World): void {
  expect(world.ledger.balances[ACCOUNT_IDS.equipment]).toBe(equipmentBookSum(world));
  expect(world.ledger.balances[ACCOUNT_IDS.premises]).toBe(
    world.branches[0].grid.tiles.reduce((total, tile) => total + tile.bookValue, 0),
  );
  expect(Object.values(world.ledger.balances).reduce((total, balance) => total + balance, 0)).toBe(
    0,
  );
}

describe('item commands', () => {
  it('places, prices, capitalises and removes every item type', () => {
    const world = createWorld({ seed: 1, width: 16, height: 12 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 13, height: 3 });
    const placements = [
      ['teller-counter', 200_000],
      ['chair', 15_000],
      ['desk', 60_000],
      ['filing-cabinet', 40_000],
      ['safe', 800_000],
    ] as const;

    placements.forEach(([itemType, cost], index) => {
      const before = getCashBalance(world);
      send(world, {
        type: 'item.place',
        itemType,
        x: 2 + index * 2,
        y: 2,
        facing: 'north',
      });
      expect(getCashBalance(world)).toBe(before - cost);
      expect(world.branches[0].items.at(-1)).toMatchObject({
        id: `item-${index + 1}`,
        type: itemType,
        bookValue: cost,
      });
    });

    expect(world.branches[0].items).toHaveLength(5);
    expectAssetInvariants(world);
    const cashBefore = getCashBalance(world);
    send(world, { type: 'asset.sell', x: 4, y: 2 });
    expect(world.branches[0].items).toHaveLength(4);
    expect(getCashBalance(world)).toBe(cashBefore + 7_500);
    expect(world.ledger.balances[ACCOUNT_IDS.writeOffs]).toBe(7_500);
    expectAssetInvariants(world);
  });

  it('rejects invalid placements without mutation', () => {
    const world = createWorld({ seed: 1, width: 10, height: 10 });
    expectRejected(world, { type: 'item.place', itemType: 'chair', x: 1, y: 1, facing: 'north' });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    send(world, { type: 'item.place', itemType: 'chair', x: 2, y: 2, facing: 'north' });
    expectRejected(world, { type: 'item.place', itemType: 'desk', x: 2, y: 2, facing: 'north' });
    expectRejected(world, { type: 'item.place', itemType: 'desk', x: 9, y: 2, facing: 'north' });
    expectRejected(world, { type: 'asset.sell', x: 5, y: 5 });
    expectAssetInvariants(world);
  });

  it('enforces door and item adjacency in both directions', () => {
    const world = createWorld({ seed: 1, width: 10, height: 10 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
    send(world, { type: 'build.door', x: 3, y: 5 });
    expectRejected(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'north' });

    send(world, { type: 'item.place', itemType: 'chair', x: 2, y: 4, facing: 'north' });
    expectRejected(world, { type: 'build.door', x: 2, y: 5 });
    expectRejected(world, { type: 'build.vault-door', x: 2, y: 5 });
  });

  it('rejects walls, foundations and doors on items and bulldozing removes items without refund', () => {
    const world = createWorld({ seed: 1, width: 12, height: 12 });
    send(world, { type: 'build.foundation', x: 2, y: 2, width: 3, height: 3 });
    send(world, { type: 'item.place', itemType: 'safe', x: 3, y: 3, facing: 'north' });
    expectRejected(world, { type: 'build.wall', from: { x: 3, y: 3 }, to: { x: 5, y: 3 } });
    expectRejected(world, { type: 'build.foundation', x: 2, y: 2, width: 4, height: 4 });

    const cashBefore = getCashBalance(world);
    send(world, { type: 'build.bulldoze', x: 3, y: 3, width: 1, height: 1 });
    expect(world.branches[0].items).toHaveLength(0);
    expect(getCashBalance(world)).toBe(cashBefore);
    expect(world.ledger.balances[ACCOUNT_IDS.writeOffs]).toBe(820_000);
    expectAssetInvariants(world);
  });

  it('builds vault doors on supported walls and rejects unsupported or duplicate placements', () => {
    const world = createWorld({ seed: 1, width: 10, height: 10 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
    const before = getCashBalance(world);
    send(world, { type: 'build.vault-door', x: 3, y: 5 });
    expect(getCashBalance(world)).toBe(before - 1_000_000);
    expect(world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, 3, 5)]?.structure).toBe(
      'vault-door',
    );
    expectRejected(world, { type: 'build.vault-door', x: 3, y: 5 });
    expectRejected(world, { type: 'build.vault-door', x: 1, y: 1 });
  });
});

describe('room assignment and validation', () => {
  it('assigns and clears connected room zones free of ledger transactions', () => {
    const world = createWorld({ seed: 1, width: 10, height: 10 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
    send(world, { type: 'build.door', x: 3, y: 5 });
    expectRejected(world, { type: 'room.assign', x: 7, y: 7, roomType: 'office' });

    const transactionsBefore = world.ledger.transactions.length;
    send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'office' });
    expect(world.ledger.transactions).toHaveLength(transactionsBefore);
    expect(world.branches[0].grid.tiles.filter((tile) => tile.zone === 'office')).toHaveLength(9);
    expect(
      room(world, 'office').unmetRequirements.map((requirement) => requirement.code),
    ).toContain('office-minimum-area');

    send(world, { type: 'room.clear', x: 3, y: 3 });
    expect(world.ledger.transactions).toHaveLength(transactionsBefore);
    expect(world.branches[0].grid.tiles.every((tile) => tile.zone === null)).toBe(true);
    expectRejected(world, { type: 'room.clear', x: 3, y: 3 });
  });

  it('clears a zone when a structure is built or a tile is bulldozed', () => {
    const world = createWorld({ seed: 1, width: 12, height: 10 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 5 });
    send(world, { type: 'build.door', x: 4, y: 5 });
    send(world, { type: 'room.assign', x: 2, y: 2, roomType: 'office' });
    send(world, { type: 'build.wall', from: { x: 3, y: 2 }, to: { x: 3, y: 4 } });
    expect(world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, 3, 2)]?.zone).toBe(null);
    send(world, { type: 'build.bulldoze', x: 2, y: 2, width: 1, height: 1 });
    expect(world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, 2, 2)]?.zone).toBe(null);
  });

  const missingRequirementCases: Array<[RoomType, Command, string]> = [
    ['banking-hall', { type: 'asset.sell', x: 4, y: 3 }, 'teller-counter-present'],
    ['banking-hall', { type: 'asset.sell', x: 5, y: 3 }, 'counter-chair-staff-side'],
    ['vault', { type: 'asset.sell', x: 9, y: 4 }, 'safe-present'],
    ['office', { type: 'asset.sell', x: 14, y: 2 }, 'desk-present'],
    ['office', { type: 'asset.sell', x: 14, y: 3 }, 'chair-present'],
    ['office', { type: 'asset.sell', x: 17, y: 2 }, 'filing-cabinet-present'],
  ];

  it.each(missingRequirementCases)(
    'reports %s missing requirement %s',
    (roomType, command, code) => {
      const world = createValidRoomWorld();
      send(world, command);
      const result = room(world, roomType);
      expect(result.valid).toBe(false);
      expect(result.unmetRequirements.some((requirement) => requirement.code === code)).toBe(true);
    },
  );

  const minimumAreaCases: Array<{
    roomType: RoomType;
    wall: { x: number; y: number };
    code: string;
    text: string;
    count: number;
  }> = [
    {
      roomType: 'banking-hall',
      wall: { x: 6, y: 5 },
      code: 'banking-hall-minimum-area',
      text: 'The room has an area of at least 20 interior tiles (currently 19).',
      count: 19,
    },
    {
      roomType: 'vault',
      wall: { x: 10, y: 3 },
      code: 'vault-minimum-area',
      text: 'The room has an area of at least 6 interior tiles (currently 5).',
      count: 5,
    },
    {
      roomType: 'office',
      wall: { x: 17, y: 5 },
      code: 'office-minimum-area',
      text: 'The room has an area of at least 16 interior tiles (currently 15).',
      count: 15,
    },
  ];

  it.each(minimumAreaCases)(
    'reports $code when a $roomType is one tile below its minimum',
    ({ roomType, wall, code, text, count }) => {
      const world = createValidRoomWorld();
      send(world, { type: 'build.wall', from: wall, to: wall });
      const result = room(world, roomType);
      expect(result.tiles).toHaveLength(count);
      expect(result.valid).toBe(false);
      expect(result.unmetRequirements).toEqual([{ code, text }]);
    },
  );

  it('measures irregular rooms by zoned tile count rather than bounding-box area', () => {
    const world = createValidRoomWorld();
    send(world, { type: 'build.wall', from: { x: 6, y: 5 }, to: { x: 6, y: 5 } });
    const hall = room(world, 'banking-hall');
    const xs = hall.tiles.map((position) => position.x);
    const ys = hall.tiles.map((position) => position.y);
    const boundingBoxArea =
      (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1);
    expect(boundingBoxArea).toBe(20);
    expect(hall.tiles).toHaveLength(19);
    expect(hall.unmetRequirements.map((requirement) => requirement.code)).toContain(
      'banking-hall-minimum-area',
    );
  });

  it('evaluates minimum area independently of enclosure, flooring and item requirements', () => {
    const openWorld = createValidRoomWorld();
    send(openWorld, { type: 'build.wall', from: { x: 6, y: 5 }, to: { x: 6, y: 5 } });
    send(openWorld, { type: 'build.demolish', x: 4, y: 6, width: 1, height: 1 });
    expect(room(openWorld, 'banking-hall').unmetRequirements.map((r) => r.code)).toEqual(
      expect.arrayContaining(['room-enclosed', 'banking-hall-minimum-area']),
    );

    const floorWorld = createValidRoomWorld();
    send(floorWorld, { type: 'build.wall', from: { x: 6, y: 5 }, to: { x: 6, y: 5 } });
    send(floorWorld, { type: 'build.bulldoze', x: 2, y: 5, width: 1, height: 1 });
    expect(room(floorWorld, 'banking-hall').unmetRequirements.map((r) => r.code)).toEqual(
      expect.arrayContaining(['fully-floored', 'banking-hall-minimum-area']),
    );

    const itemWorld = createValidRoomWorld();
    send(itemWorld, { type: 'build.wall', from: { x: 6, y: 5 }, to: { x: 6, y: 5 } });
    send(itemWorld, { type: 'asset.sell', x: 4, y: 3 });
    expect(room(itemWorld, 'banking-hall').unmetRequirements.map((r) => r.code)).toEqual(
      expect.arrayContaining(['teller-counter-present', 'banking-hall-minimum-area']),
    );
  });

  it('fails only the chair line when only the staff-side chair is removed', () => {
    const world = createValidRoomWorld();
    send(world, { type: 'asset.sell', x: 5, y: 3 });
    const result = room(world, 'banking-hall');
    const codes = result.unmetRequirements.map((requirement) => requirement.code);
    expect(codes).toContain('counter-chair-staff-side');
    expect(codes).not.toContain('counter-sides-inside');
  });

  it('reports missing doors, outdoor access, flooring and reachability clearly', () => {
    const hallWorld = createValidRoomWorld();
    send(hallWorld, { type: 'build.demolish', x: 4, y: 6, width: 1, height: 1 });
    expect(room(hallWorld, 'banking-hall').unmetRequirements.map((r) => r.code)).toContain(
      'plain-door-outside',
    );

    const officeWorld = createValidRoomWorld();
    send(officeWorld, { type: 'build.demolish', x: 15, y: 6, width: 1, height: 1 });
    expect(room(officeWorld, 'office').unmetRequirements.map((r) => r.code)).toContain(
      'door-present',
    );

    const floorWorld = createValidRoomWorld();
    send(floorWorld, { type: 'build.bulldoze', x: 16, y: 5, width: 1, height: 1 });
    const office = room(floorWorld, 'office');
    expect(office.unmetRequirements.map((r) => r.code)).toEqual(
      expect.arrayContaining(['fills-enclosed-area', 'fully-floored']),
    );

    const blockedWorld = createValidRoomWorld();
    const doorTile =
      blockedWorld.branches[0].grid.tiles[tileIndex(blockedWorld.branches[0].grid, 15, 6)];
    if (doorTile !== undefined) {
      doorTile.structure = 'wall';
    }
    expect(room(blockedWorld, 'office').unmetRequirements.map((r) => r.code)).toEqual(
      expect.arrayContaining(['door-present', 'required-items-reachable']),
    );
  });

  it('detects bad counter orientation and vault door violations', () => {
    const counterWorld = createValidRoomWorld();
    send(counterWorld, { type: 'asset.sell', x: 4, y: 3 });
    send(counterWorld, { type: 'asset.sell', x: 5, y: 3 });
    send(counterWorld, {
      type: 'item.place',
      itemType: 'teller-counter',
      x: 2,
      y: 2,
      facing: 'west',
    });
    const hall = room(counterWorld, 'banking-hall');
    expect(hall.unmetRequirements.map((r) => r.code)).toContain('counter-sides-inside');

    const plainDoorWorld = createValidRoomWorld();
    send(plainDoorWorld, { type: 'build.door', x: 10, y: 5 });
    const vault = room(plainDoorWorld, 'vault');
    expect(vault.unmetRequirements.map((r) => r.code)).toEqual(
      expect.arrayContaining(['no-plain-door', 'no-door-outside']),
    );

    const noVaultDoorWorld = createValidRoomWorld();
    send(noVaultDoorWorld, { type: 'build.demolish', x: 7, y: 3, width: 1, height: 1 });
    expect(room(noVaultDoorWorld, 'vault').unmetRequirements.map((r) => r.code)).toContain(
      'vault-door-present',
    );
  });

  it('splits rooms with a new wall and merges same-type areas after demolition', () => {
    const world = createWorld({ seed: 1, width: 14, height: 10 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 9, height: 5 });
    send(world, { type: 'build.wall', from: { x: 5, y: 2 }, to: { x: 5, y: 4 } });
    send(world, { type: 'build.door', x: 3, y: 5 });
    send(world, { type: 'room.assign', x: 2, y: 2, roomType: 'office' });
    send(world, { type: 'room.assign', x: 7, y: 2, roomType: 'office' });
    expect(getRooms(world.branches[0])).toHaveLength(2);

    send(world, { type: 'build.demolish', x: 5, y: 2, width: 1, height: 3 });
    expect(getRooms(world.branches[0]).every((candidate) => !candidate.valid)).toBe(true);
    send(world, { type: 'room.assign', x: 2, y: 2, roomType: 'office' });
    expect(getRooms(world.branches[0])).toHaveLength(1);
    expect(getRooms(world.branches[0])[0]?.tiles).toHaveLength(21);
  });
});

describe('M2 reachability, capacity and enclosure regressions', () => {
  function createPackedVaultWorld(): World {
    const world = createWorld({ seed: 31, startingCash: 20_000_000 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
    send(world, { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 });
    send(world, { type: 'build.door', x: 3, y: 5 });
    send(world, { type: 'build.vault-door', x: 5, y: 3 });
    const safePositions = [
      { x: 6, y: 2 },
      { x: 7, y: 2 },
      { x: 8, y: 2 },
      { x: 7, y: 3 },
      { x: 8, y: 3 },
      { x: 6, y: 4 },
      { x: 7, y: 4 },
      { x: 8, y: 4 },
    ];
    for (const position of safePositions) {
      send(world, {
        type: 'item.place',
        itemType: 'safe',
        x: position.x,
        y: position.y,
        facing: 'north',
      });
    }
    send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });
    return world;
  }

  it('counts only reachable safes toward vault capacity', () => {
    const world = createPackedVaultWorld();
    const vault = room(world, 'vault');
    expect(vault.valid).toBe(true);
    expect(world.branches[0].items.filter((item) => item.type === 'safe')).toHaveLength(8);
    expect(getVaultCapacity(world.branches[0])).toBe(30_000_000);
  });

  it('does not invalidate an office because a spare chair is unreachable', () => {
    const world = createWorld({ seed: 32 });
    send(world, { type: 'build.foundation', x: 11, y: 1, width: 7, height: 7 });
    send(world, { type: 'build.door', x: 14, y: 7 });
    send(world, { type: 'item.place', itemType: 'desk', x: 14, y: 3, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 4, facing: 'north' });
    send(world, {
      type: 'item.place',
      itemType: 'filing-cabinet',
      x: 16,
      y: 3,
      facing: 'north',
    });
    send(world, { type: 'item.place', itemType: 'chair', x: 12, y: 2, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 2, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'desk', x: 12, y: 3, facing: 'north' });
    send(world, { type: 'room.assign', x: 14, y: 4, roomType: 'office' });

    const office = room(world, 'office');
    expect(office.valid).toBe(true);
    expect(office.unmetRequirements.map((requirement) => requirement.code)).not.toContain(
      'required-items-reachable',
    );
  });

  it('requires a reachable office chair orthogonally next to a reachable desk', () => {
    const world = createValidRoomWorld();
    send(world, { type: 'asset.sell', x: 14, y: 3 });
    send(world, { type: 'item.place', itemType: 'chair', x: 17, y: 5, facing: 'north' });

    const office = room(world, 'office');
    const codes = office.unmetRequirements.map((requirement) => requirement.code);
    expect(codes).toContain('office-chair-next-to-desk');
    expect(codes).not.toContain('required-items-reachable');
  });

  it('does not report reachability or counter-side failures when the counter is missing', () => {
    const world = createValidRoomWorld();
    send(world, { type: 'asset.sell', x: 4, y: 3 });
    const codes = room(world, 'banking-hall').unmetRequirements.map(
      (requirement) => requirement.code,
    );
    expect(codes).toContain('teller-counter-present');
    expect(codes).not.toContain('required-items-reachable');
    expect(codes).not.toContain('counter-sides-inside');
    const requirements = room(world, 'banking-hall').requirements.map(
      (requirement) => requirement.code,
    );
    expect(requirements).not.toContain('counter-sides-inside');
    expect(requirements).not.toContain('counter-chair-staff-side');
    send(world, { type: 'asset.sell', x: 5, y: 3 });
    expect(
      room(world, 'banking-hall').requirements.map((requirement) => requirement.code),
    ).not.toContain('required-items-reachable');
  });

  it('names unreachable required item types in the reachability message', () => {
    const world = createValidRoomWorld();
    const doorTile = world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, 15, 6)];
    if (doorTile !== undefined) {
      doorTile.structure = 'wall';
    }
    const requirement = room(world, 'office').unmetRequirements.find(
      (candidate) => candidate.code === 'required-items-reachable',
    );
    expect(requirement?.text).toContain('desk');
    expect(requirement?.text).toContain('chair');
    expect(requirement?.text).toContain('filing cabinet');
  });

  it('does not combine sides and seating from different counter arrangements', () => {
    const world = createWorld({ seed: 33 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
    send(world, { type: 'build.door', x: 6, y: 7 });
    // Counter with clear sides but no chair behind either half.
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
    // Counter with a chair behind the anchor but a sealed-off customer side:
    // (3,2) is boxed in by the counter, the north wall and two cabinets.
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east' });
    const blockingPositions = [
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ];
    for (const position of blockingPositions) {
      send(world, {
        type: 'item.place',
        itemType: 'filing-cabinet',
        x: position.x,
        y: position.y,
        facing: 'north',
      });
    }
    // A decoy chair elsewhere in the hall staffs neither counter.
    send(world, { type: 'item.place', itemType: 'chair', x: 2, y: 6, facing: 'north' });
    send(world, { type: 'room.assign', x: 3, y: 5, roomType: 'banking-hall' });

    const hall = room(world, 'banking-hall');
    const codes = hall.unmetRequirements.map((requirement) => requirement.code);
    expect(hall.valid).toBe(false);
    expect(codes).not.toContain('counter-chair-staff-side');
    expect(codes).not.toContain('counter-sides-inside');
    expect(codes).not.toContain('required-items-reachable');
  });

  it('distinguishes a missing enclosure from an enclosed area that is only partly zoned', () => {
    const openWorld = createValidRoomWorld();
    send(openWorld, { type: 'build.demolish', x: 15, y: 6, width: 1, height: 1 });
    const openOffice = room(openWorld, 'office');
    const openCodes = openOffice.unmetRequirements.map((requirement) => requirement.code);
    expect(openCodes).toContain('room-enclosed');
    expect(openCodes).not.toContain('fills-enclosed-area');
    expect(openOffice.requirements.map((requirement) => requirement.code)).not.toContain(
      'fills-enclosed-area',
    );
    expect(
      openOffice.unmetRequirements.find((requirement) => requirement.code === 'room-enclosed')
        ?.text,
    ).toContain('wall or door');

    const partialWorld = createValidRoomWorld();
    send(partialWorld, { type: 'build.bulldoze', x: 16, y: 5, width: 1, height: 1 });
    const partialCodes = room(partialWorld, 'office').unmetRequirements.map(
      (requirement) => requirement.code,
    );
    expect(partialCodes).toContain('fills-enclosed-area');
    expect(partialCodes).not.toContain('room-enclosed');
  });
});

describe('M2 persistence, replay and invariants', () => {
  it('round-trips a save version 50 world and rejects corrupt item/equipment saves', () => {
    const world = createValidRoomWorld();
    const save = serialise(world);
    expect(SAVE_VERSION).toBe(50);
    expect((JSON.parse(save) as { version: number }).version).toBe(50);
    const loaded = deserialise(save);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    expect(loaded.branches[0].items).toHaveLength(world.branches[0].items.length);

    const overlapping = JSON.parse(serialise(world)) as {
      world: { branches: [{ items: Array<Record<string, unknown>> }] };
    };
    overlapping.world.branches[0].items[1] = { ...overlapping.world.branches[0].items[0] };
    expect(() => deserialise(JSON.stringify(overlapping))).toThrow('Invalid save');

    const badEquipment = JSON.parse(serialise(world)) as {
      world: { ledger: { balances: Record<string, number> } };
    };
    badEquipment.world.ledger.balances['equipment'] = 1;
    const balanceSum = Object.values(badEquipment.world.ledger.balances).reduce((a, b) => a + b, 0);
    badEquipment.world.ledger.balances['share-capital'] =
      (badEquipment.world.ledger.balances['share-capital'] ?? 0) - balanceSum;
    expect(() => deserialise(JSON.stringify(badEquipment))).toThrow(
      'equipment balance does not equal the sum of item book values',
    );

    const overlapOnly = JSON.parse(serialise(world)) as {
      world: { branches: [{ items: Array<Record<string, unknown>> }] };
    };
    overlapOnly.world.branches[0].items[1] = {
      ...overlapOnly.world.branches[0].items[1],
      x: overlapOnly.world.branches[0].items[0]?.['x'],
      y: overlapOnly.world.branches[0].items[0]?.['y'],
    };
    expect(() => deserialise(JSON.stringify(overlapOnly))).toThrow('multiple items occupy tile');

    const badZone = JSON.parse(serialise(world)) as {
      world: { branches: [{ grid: { tiles: Array<Record<string, unknown>> } }] };
    };
    const zonedIndex = world.branches[0].grid.tiles.findIndex((tile) => tile.zone !== null);
    if (badZone.world.branches[0].grid.tiles[zonedIndex] !== undefined) {
      badZone.world.branches[0].grid.tiles[zonedIndex]['zone'] = 'crypt';
    }
    expect(() => deserialise(JSON.stringify(badZone))).toThrow('unknown room zone');

    for (const version of [2, 17, 18, 19, 20, 21, 22, 23, 24, 25, 47, 48]) {
      const oldVersion = JSON.parse(serialise(world)) as { version: number };
      oldVersion.version = version;
      expect(() => deserialise(JSON.stringify(oldVersion))).toThrow(
        `unsupported save version: ${version}`,
      );
    }
  });

  it('rejects saves with items or zones in structurally impossible positions', () => {
    const world = createValidRoomWorld();

    function saveWithTileMutation(
      x: number,
      y: number,
      mutate: (tile: Record<string, unknown>) => void,
      baseWorld: World = world,
    ): string {
      const save = JSON.parse(serialise(baseWorld)) as {
        world: { branches: [{ grid: { tiles: Array<Record<string, unknown>> } }] };
      };
      const tile = save.world.branches[0].grid.tiles[tileIndex(baseWorld.branches[0].grid, x, y)];
      expect(tile).toBeDefined();
      if (tile !== undefined) {
        mutate(tile);
      }
      return JSON.stringify(save);
    }

    const counter = world.branches[0].items.find((item) => item.type === 'teller-counter');
    expect(counter).toBeDefined();
    if (counter === undefined) {
      throw new Error('missing counter fixture');
    }

    expect(() =>
      deserialise(
        saveWithTileMutation(counter.x, counter.y, (tile) => {
          tile['structure'] = 'wall';
          tile['bookValue'] = (tile['bookValue'] as number) + 35_000;
        }),
      ),
    ).toThrow('on a structure tile');
    expect(() =>
      deserialise(
        saveWithTileMutation(counter.x, counter.y, (tile) => {
          tile['floor'] = 'ground';
          tile['foundation'] = false;
          tile['bookValue'] = (tile['bookValue'] as number) - 20_000;
        }),
      ),
    ).toThrow('not on indoor floor');
    const unzonedWorld = createWorld({ seed: 33 });
    send(unzonedWorld, { type: 'build.foundation', x: 2, y: 2, width: 3, height: 3 });
    send(unzonedWorld, { type: 'item.place', itemType: 'chair', x: 3, y: 3, facing: 'north' });
    expect(() =>
      deserialise(
        saveWithTileMutation(
          4,
          3,
          (tile) => {
            tile['structure'] = 'door';
            tile['bookValue'] = (tile['bookValue'] as number) + 150_000;
          },
          unzonedWorld,
        ),
      ),
    ).toThrow('next to a door');

    const zonedOpenTile = world.branches[0].grid.tiles.findIndex(
      (tile, index) =>
        tile.zone !== null &&
        !world.branches[0].items.some(
          (item) => item.x + item.y * world.branches[0].grid.width === index,
        ),
    );
    expect(zonedOpenTile).toBeGreaterThanOrEqual(0);
    const zonedX = zonedOpenTile % world.branches[0].grid.width;
    const zonedY = Math.floor(zonedOpenTile / world.branches[0].grid.width);
    expect(() =>
      deserialise(
        saveWithTileMutation(zonedX, zonedY, (tile) => {
          tile['structure'] = 'wall';
          tile['bookValue'] = (tile['bookValue'] as number) + 35_000;
        }),
      ),
    ).toThrow('room zone on a structure tile');
  });

  it('replays item and room commands to the same hash', () => {
    const commands: Command[] = [
      { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 },
      { type: 'build.door', x: 3, y: 5 },
      { type: 'item.place', itemType: 'desk', x: 3, y: 3, facing: 'north' },
      { type: 'item.place', itemType: 'chair', x: 2, y: 3, facing: 'north' },
      { type: 'item.place', itemType: 'filing-cabinet', x: 4, y: 2, facing: 'north' },
      { type: 'room.assign', x: 3, y: 3, roomType: 'office' },
    ];
    const world = createWorld({ seed: 99, width: 10, height: 10 });
    for (const command of commands) {
      send(world, command);
    }
    const result = replay(
      { seed: 99, width: 10, height: 10 },
      commands.map((command) => ({ tick: 0, command })),
      0,
    );
    expect(result.hash).toBe(hashWorld(world));
  });

  it('keeps ledger and asset invariants across seeded random command sequences', () => {
    const world = createWorld({ seed: 123, width: 14, height: 14 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 6, height: 6 });
    send(world, { type: 'build.door', x: 3, y: 6 });
    const itemTypes = ['teller-counter', 'chair', 'desk', 'filing-cabinet', 'safe'] as const;
    const roomTypes = ['banking-hall', 'vault', 'office'] as const;
    let state = 123456;

    function next(): number {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    }

    for (let index = 0; index < 160; index += 1) {
      const x = 1 + Math.floor(next() * 7);
      const y = 1 + Math.floor(next() * 7);
      const choice = Math.floor(next() * 8);
      const command: Command =
        choice === 0
          ? { type: 'build.wall', from: { x, y }, to: { x, y: Math.min(6, y + 2) } }
          : choice === 1
            ? { type: 'build.demolish', x, y, width: 1, height: 1 }
            : choice === 2
              ? { type: 'build.door', x, y }
              : choice === 3
                ? { type: 'build.vault-door', x, y }
                : choice === 4
                  ? { type: 'build.floor', x, y, width: 1, height: 1 }
                  : choice === 5
                    ? {
                        type: 'item.place',
                        itemType: itemTypes[Math.floor(next() * itemTypes.length)] ?? 'chair',
                        x,
                        y,
                        facing: 'north',
                      }
                    : choice === 6
                      ? { type: 'asset.sell', x, y }
                      : {
                          type: 'room.assign',
                          x,
                          y,
                          roomType: roomTypes[Math.floor(next() * roomTypes.length)] ?? 'office',
                        };
      applyCommand(world, command);
      expectAssetInvariants(world);
    }
  });
});
