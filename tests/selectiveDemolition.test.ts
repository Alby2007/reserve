import { describe, expect, it } from 'vitest';

const FOUNDATION_PREMIUM = 10_000;

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  DESK_COST_PENCE,
  deserialise,
  DOOR_COST_PREMIUM_PENCE,
  FLOOR_COST_PENCE,
  addTestBranch,
  getCashBalance,
  hashWorld,
  quoteCommand,
  replay,
  serialise,
  step,
  tileIndex,
  toMoney,
  VAULT_DOOR_COST_PREMIUM_PENCE,
  WALL_COST_PENCE,
  type Command,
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

function reasonFor(world: World, command: Command): string | null {
  const rejection = applyCommand(world, command).find((event) => event.type === 'command.rejected');
  return rejection?.type === 'command.rejected' ? rejection.reason : null;
}

function tileAt(world: World, x: number, y: number) {
  const tile = world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, x, y)];
  if (tile === undefined) throw new Error(`missing tile ${x},${y}`);
  return tile;
}

function worldWithShell(seed = 7): World {
  const world = createWorld({ seed, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 2, y: 2, width: 8, height: 8 });
  return world;
}

function balance(world: World, accountId: string): number {
  return world.ledger.balances[accountId] ?? 0;
}

function tileBookSum(world: World): number {
  return world.branches
    .flatMap((branch) => branch.grid.tiles)
    .reduce((total, tile) => total + tile.bookValue, 0);
}

function itemBookSum(world: World): number {
  return world.branches
    .flatMap((branch) => branch.items)
    .reduce((total, item) => total + item.bookValue, 0);
}

function expectLedgerIntegrity(world: World): void {
  expect(balance(world, ACCOUNT_IDS.premises)).toBe(tileBookSum(world));
  expect(balance(world, ACCOUNT_IDS.equipment)).toBe(itemBookSum(world));
  const total = Object.values(world.ledger.balances).reduce((sum, value) => sum + value, 0);
  expect(total).toBe(0);
}

describe('selective demolition: bulldoze', () => {
  it('resets every tile field of a foundation tile, writes off full value and refunds zero', () => {
    const world = worldWithShell();
    const before = tileAt(world, 3, 3);
    expect(before.foundation).toBe(true);
    expect(before.floor).toBe('indoor');
    const expectedWriteOff = before.bookValue;
    const cashBefore = getCashBalance(world);
    const events = send(world, { type: 'build.bulldoze', x: 3, y: 3, width: 1, height: 1 });
    const tile = tileAt(world, 3, 3);
    expect(tile.floor).toBe('ground');
    expect(tile.foundation).toBe(false);
    expect(tile.structure).toBe('none');
    expect(tile.bookValue).toBe(0);
    expect(tile.zone).toBeNull();
    expect(getCashBalance(world)).toBe(cashBefore);
    expect(balance(world, ACCOUNT_IDS.writeOffs)).toBe(expectedWriteOff);
    expect(events.some((event) => event.type === 'ledger.transaction-posted')).toBe(true);
    expectLedgerIntegrity(world);
  });

  it('bulldozing either tile of a desk removes the whole desk and writes off its full value', () => {
    for (const targetX of [4, 5]) {
      const world = worldWithShell();
      send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' });
      const writeOffBefore = balance(world, ACCOUNT_IDS.writeOffs);
      const quote = quoteCommand(world, {
        type: 'build.bulldoze',
        x: targetX,
        y: 4,
        width: 1,
        height: 1,
      });
      expect(quote).toMatchObject({ ok: true, removedItemCount: 1, refund: 0 });
      if (quote.ok) {
        expect(quote.writeOff).toBeGreaterThanOrEqual(DESK_COST_PENCE);
      }
      send(world, { type: 'build.bulldoze', x: targetX, y: 4, width: 1, height: 1 });
      expect(world.branches[0].items).toHaveLength(0);
      expect(balance(world, ACCOUNT_IDS.writeOffs)).toBe(
        writeOffBefore + DESK_COST_PENCE + FLOOR_COST_PENCE + FOUNDATION_PREMIUM,
      );
      expectLedgerIntegrity(world);
    }
  });

  it('includes the full desk footprint in affected tiles for a partial bulldoze intersection', () => {
    const world = worldWithShell();
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' });
    const quote = quoteCommand(world, { type: 'build.bulldoze', x: 4, y: 4, width: 1, height: 1 });
    if (!quote.ok) throw new Error('expected quote');
    expect(quote.affectedTiles).toContainEqual({ x: 4, y: 4 });
    expect(quote.affectedTiles).toContainEqual({ x: 5, y: 4 });
    expect(quote.removedItemCount).toBe(1);
  });

  it('bulldozing a mixed rectangle writes off tile and item value with no reserves refund', () => {
    const world = worldWithShell();
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' });
    const tileValue = tileAt(world, 4, 4).bookValue + tileAt(world, 5, 4).bookValue;
    const cashBefore = getCashBalance(world);
    const writeOffBefore = balance(world, ACCOUNT_IDS.writeOffs);
    send(world, { type: 'build.bulldoze', x: 4, y: 4, width: 2, height: 1 });
    expect(world.branches[0].items).toHaveLength(0);
    expect(getCashBalance(world)).toBe(cashBefore);
    expect(balance(world, ACCOUNT_IDS.writeOffs)).toBe(
      writeOffBefore + tileValue + DESK_COST_PENCE,
    );
    expectLedgerIntegrity(world);
  });

  it('clears zones on bulldozed tiles', () => {
    const world = worldWithShell();
    send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
    expect(tileAt(world, 4, 4).zone).not.toBeNull();
    send(world, { type: 'build.bulldoze', x: 4, y: 4, width: 1, height: 1 });
    expect(tileAt(world, 4, 4).zone).toBeNull();
  });

  it('rejects bulldozing empty ground atomically with the exact rejection text', () => {
    const world = createWorld({ seed: 7, width: 40, height: 40 });
    const before = hashWorld(world);
    expect(reasonFor(world, { type: 'build.bulldoze', x: 35, y: 35, width: 2, height: 2 })).toBe(
      'bulldoze would not change any tiles',
    );
    expect(hashWorld(world)).toBe(before);
  });

  it('increments the layout revision', () => {
    const world = worldWithShell();
    const revision = world.branches[0].layoutRevision;
    send(world, { type: 'build.bulldoze', x: 3, y: 3, width: 1, height: 1 });
    expect(world.branches[0].layoutRevision).toBeGreaterThan(revision);
  });
});

describe('selective demolition: demolish', () => {
  it('removes only the wall value on a foundation, leaving indoor floor and residual book value', () => {
    const world = worldWithShell();
    const wallTile = tileAt(world, 2, 3);
    expect(wallTile.structure).toBe('wall');
    const bookBefore = wallTile.bookValue;
    expect(bookBefore).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM + WALL_COST_PENCE);
    const premisesBefore = balance(world, ACCOUNT_IDS.premises);
    send(world, { type: 'build.demolish', x: 2, y: 3, width: 1, height: 1 });
    const tile = tileAt(world, 2, 3);
    expect(tile.structure).toBe('none');
    expect(tile.floor).toBe('indoor');
    expect(tile.foundation).toBe(true);
    expect(tile.bookValue).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM);
    // Demolishing one wall removes exactly its £350 (35,000 pence) from premises.
    expect(balance(world, ACCOUNT_IDS.premises)).toBe(premisesBefore - 35_000);
    expectLedgerIntegrity(world);
  });

  it('leaves ordinary non-foundation floor and residual value when demolishing its wall', () => {
    const world = createWorld({ seed: 7 });
    send(world, { type: 'build.floor', x: 5, y: 5, width: 1, height: 1 });
    send(world, { type: 'build.wall', from: { x: 5, y: 5 }, to: { x: 5, y: 5 } });
    expect(tileAt(world, 5, 5).bookValue).toBe(FLOOR_COST_PENCE + WALL_COST_PENCE);
    send(world, { type: 'build.demolish', x: 5, y: 5, width: 1, height: 1 });
    const tile = tileAt(world, 5, 5);
    expect(tile.structure).toBe('none');
    expect(tile.floor).toBe('indoor');
    expect(tile.foundation).toBe(false);
    expect(tile.bookValue).toBe(FLOOR_COST_PENCE);
    expectLedgerIntegrity(world);
  });

  it('removes wall plus premium for doors with no refund and leaves no wall behind', () => {
    const world = worldWithShell();
    send(world, { type: 'build.door', x: 2, y: 5 });
    expect(tileAt(world, 2, 5).structure).toBe('door');
    expect(tileAt(world, 2, 5).bookValue).toBe(
      FLOOR_COST_PENCE + FOUNDATION_PREMIUM + WALL_COST_PENCE + DOOR_COST_PREMIUM_PENCE,
    );
    const cashBefore = getCashBalance(world);
    send(world, { type: 'build.demolish', x: 2, y: 5, width: 1, height: 1 });
    const tile = tileAt(world, 2, 5);
    expect(tile.structure).toBe('none');
    expect(tile.bookValue).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM);
    expect(getCashBalance(world)).toBe(cashBefore);
    expectLedgerIntegrity(world);
  });

  it('removes wall plus premium for vault doors with no refund', () => {
    const world = worldWithShell();
    send(world, { type: 'build.vault-door', x: 2, y: 5 });
    expect(tileAt(world, 2, 5).structure).toBe('vault-door');
    const writeOffBefore = balance(world, ACCOUNT_IDS.writeOffs);
    send(world, { type: 'build.demolish', x: 2, y: 5, width: 1, height: 1 });
    const tile = tileAt(world, 2, 5);
    expect(tile.structure).toBe('none');
    expect(tile.bookValue).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM);
    expect(balance(world, ACCOUNT_IDS.writeOffs)).toBe(
      writeOffBefore + WALL_COST_PENCE + VAULT_DOOR_COST_PREMIUM_PENCE,
    );
    expectLedgerIntegrity(world);
  });

  it('ignores items and floor-only tiles', () => {
    const world = worldWithShell();
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' });
    send(world, { type: 'build.demolish', x: 2, y: 2, width: 8, height: 1 });
    expect(world.branches[0].items).toHaveLength(1);
    expect(tileAt(world, 4, 4).floor).toBe('indoor');
    expect(tileAt(world, 4, 4).bookValue).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM);
  });

  it('preserves interior room zones while opening the room through enclosure loss', () => {
    const world = worldWithShell();
    send(world, { type: 'build.door', x: 4, y: 2 });
    send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
    send(world, { type: 'build.demolish', x: 2, y: 2, width: 8, height: 1 });
    expect(tileAt(world, 4, 4).zone).not.toBeNull();
    expectLedgerIntegrity(world);
  });

  it('rejects a rectangle with no structures atomically with exact rejection text', () => {
    const world = worldWithShell();
    const before = hashWorld(world);
    expect(reasonFor(world, { type: 'build.demolish', x: 4, y: 4, width: 2, height: 2 })).toBe(
      'demolition would not change any structures',
    );
    expect(hashWorld(world)).toBe(before);
  });

  it('does not automatically remove unsupported doors', () => {
    const world = worldWithShell();
    send(world, { type: 'build.door', x: 2, y: 5 });
    send(world, { type: 'build.demolish', x: 2, y: 3, width: 1, height: 2 });
    send(world, { type: 'build.demolish', x: 2, y: 6, width: 1, height: 4 });
    expect(tileAt(world, 2, 5).structure).toBe('door');
  });

  it('exposes no-refund writeOff quotes that never mutate the world', () => {
    const world = worldWithShell();
    const before = hashWorld(world);
    const quote = quoteCommand(world, { type: 'build.demolish', x: 2, y: 3, width: 1, height: 1 });
    if (!quote.ok) throw new Error('expected quote');
    expect(quote.refund).toBe(0);
    expect(quote.writeOff).toBe(WALL_COST_PENCE);
    expect(quote.removedItemCount).toBe(0);
    expect(quote.affectedTiles).toEqual([{ x: 2, y: 3 }]);
    expect(hashWorld(world)).toBe(before);
  });
});

describe('selective demolition: sell', () => {
  it('sells an item from either desk footprint tile, refunds half and writes off half', () => {
    for (const targetX of [4, 5]) {
      const world = worldWithShell();
      send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' });
      const cashBefore = getCashBalance(world);
      const writeOffBefore = balance(world, ACCOUNT_IDS.writeOffs);
      const quote = quoteCommand(world, { type: 'asset.sell', x: targetX, y: 4 });
      if (!quote.ok) throw new Error('expected quote');
      expect(quote.refund).toBe(Math.floor(DESK_COST_PENCE / 2));
      expect(quote.writeOff).toBe(DESK_COST_PENCE - Math.floor(DESK_COST_PENCE / 2));
      expect(quote.removedItemCount).toBe(1);
      send(world, { type: 'asset.sell', x: targetX, y: 4 });
      expect(world.branches[0].items).toHaveLength(0);
      expect(getCashBalance(world)).toBe(cashBefore + Math.floor(DESK_COST_PENCE / 2));
      expect(balance(world, ACCOUNT_IDS.writeOffs)).toBe(
        writeOffBefore + (DESK_COST_PENCE - Math.floor(DESK_COST_PENCE / 2)),
      );
      expect(quote.refund + quote.writeOff).toBe(DESK_COST_PENCE);
      expectLedgerIntegrity(world);
    }
  });

  it('selling a door reverts it to a wall, removing only the door premium', () => {
    const world = worldWithShell();
    send(world, { type: 'build.door', x: 2, y: 5 });
    const cashBefore = getCashBalance(world);
    const quote = quoteCommand(world, { type: 'asset.sell', x: 2, y: 5 });
    if (!quote.ok) throw new Error('expected quote');
    expect(quote.refund).toBe(Math.floor(DOOR_COST_PREMIUM_PENCE / 2));
    expect(quote.writeOff).toBe(DOOR_COST_PREMIUM_PENCE - Math.floor(DOOR_COST_PREMIUM_PENCE / 2));
    expect(quote.removedItemCount).toBe(0);
    send(world, { type: 'asset.sell', x: 2, y: 5 });
    const tile = tileAt(world, 2, 5);
    expect(tile.structure).toBe('wall');
    expect(tile.floor).toBe('indoor');
    expect(tile.foundation).toBe(true);
    expect(tile.bookValue).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM + WALL_COST_PENCE);
    expect(getCashBalance(world)).toBe(cashBefore + Math.floor(DOOR_COST_PREMIUM_PENCE / 2));
    expectLedgerIntegrity(world);
  });

  it('selling a vault door reverts it to a wall, removing only the vault premium', () => {
    const world = worldWithShell();
    send(world, { type: 'build.vault-door', x: 2, y: 5 });
    const cashBefore = getCashBalance(world);
    const quote = quoteCommand(world, { type: 'asset.sell', x: 2, y: 5 });
    if (!quote.ok) throw new Error('expected quote');
    expect(quote.refund).toBe(Math.floor(VAULT_DOOR_COST_PREMIUM_PENCE / 2));
    send(world, { type: 'asset.sell', x: 2, y: 5 });
    const tile = tileAt(world, 2, 5);
    expect(tile.structure).toBe('wall');
    expect(tile.bookValue).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM + WALL_COST_PENCE);
    expect(getCashBalance(world)).toBe(cashBefore + Math.floor(VAULT_DOOR_COST_PREMIUM_PENCE / 2));
    expect(quote.refund + quote.writeOff).toBe(VAULT_DOOR_COST_PREMIUM_PENCE);
    expectLedgerIntegrity(world);
  });

  it('selling a wall after selling its door removes only the wall value', () => {
    const world = worldWithShell();
    send(world, { type: 'build.door', x: 2, y: 5 });
    send(world, { type: 'asset.sell', x: 2, y: 5 });
    expect(tileAt(world, 2, 5).structure).toBe('wall');
    const quote = quoteCommand(world, { type: 'asset.sell', x: 2, y: 5 });
    if (!quote.ok) throw new Error('expected quote');
    expect(quote.refund).toBe(Math.floor(WALL_COST_PENCE / 2));
    send(world, { type: 'asset.sell', x: 2, y: 5 });
    const tile = tileAt(world, 2, 5);
    expect(tile.structure).toBe('none');
    expect(tile.floor).toBe('indoor');
    expect(tile.foundation).toBe(true);
    expect(tile.bookValue).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM);
    expectLedgerIntegrity(world);
  });

  it('selling a wall on a foundation leaves the foundation pad intact and unsold', () => {
    const world = worldWithShell();
    send(world, { type: 'asset.sell', x: 2, y: 3 });
    const tile = tileAt(world, 2, 3);
    expect(tile.structure).toBe('none');
    expect(tile.foundation).toBe(true);
    expect(tile.bookValue).toBe(FLOOR_COST_PENCE + FOUNDATION_PREMIUM);
    expect(reasonFor(world, { type: 'asset.sell', x: 2, y: 3 })).toBe(
      'floor and foundation cannot be sold',
    );
  });

  it('rejects floor-only and foundation-only tiles with exact text', () => {
    const world = worldWithShell();
    expect(reasonFor(world, { type: 'asset.sell', x: 4, y: 4 })).toBe(
      'floor and foundation cannot be sold',
    );
    const plain = createWorld({ seed: 7 });
    send(plain, { type: 'build.floor', x: 5, y: 5, width: 1, height: 1 });
    expect(reasonFor(plain, { type: 'asset.sell', x: 5, y: 5 })).toBe(
      'floor and foundation cannot be sold',
    );
  });

  it('rejects empty ground with exact text', () => {
    const world = createWorld({ seed: 7 });
    expect(reasonFor(world, { type: 'asset.sell', x: 5, y: 5 })).toBe('tile has nothing sellable');
  });

  it('validates position like other single-tile commands', () => {
    const world = createWorld({ seed: 7 });
    expect(reasonFor(world, { type: 'asset.sell', x: -1, y: 5 })).toBe(
      'sale position must be a non-negative integer tile',
    );
    expect(reasonFor(world, { type: 'asset.sell', x: 500, y: 5 })).toBe(
      'sale position is out of bounds',
    );
  });

  it('preserves zones when selling walls and doors', () => {
    const world = worldWithShell();
    send(world, { type: 'build.door', x: 4, y: 2 });
    send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
    send(world, { type: 'asset.sell', x: 4, y: 2 });
    expect(tileAt(world, 4, 2).zone).toBeNull();
    expect(tileAt(world, 4, 4).zone).not.toBeNull();
  });

  it('incrementally sells a wall on a perimeter without deleting people or failing while open', () => {
    const world = worldWithShell();
    for (let index = 0; index < 5; index += 1) {
      step(world);
    }
    expect(reasonFor(world, { type: 'asset.sell', x: 2, y: 2 })).toBeNull();
    expect(tileAt(world, 2, 2).structure).toBe('none');
    expectLedgerIntegrity(world);
  });
});

describe('selective demolition: serialization and replay', () => {
  it('serialises and deserialises version-20 worlds after build, demolish, bulldoze and sell', () => {
    const world = worldWithShell();
    send(world, { type: 'build.door', x: 2, y: 5 });
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' });
    send(world, { type: 'asset.sell', x: 2, y: 5 });
    send(world, { type: 'build.demolish', x: 2, y: 2, width: 2, height: 1 });
    send(world, { type: 'build.bulldoze', x: 5, y: 6, width: 2, height: 2 });
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('accepts valid constructed states and rejects hand-edited inconsistent book values', () => {
    const world = worldWithShell();
    expect(() => deserialise(serialise(world))).not.toThrow();
    const tampered = deserialise(serialise(world));
    const tile = tampered.branches[0].grid.tiles[tileIndex(tampered.branches[0].grid, 2, 3)];
    if (tile === undefined) throw new Error('missing tile');
    tile.bookValue = toMoney(tile.bookValue - 1);
    expect(() => serialise(tampered)).toThrow();
  });

  it('rejects older save versions', () => {
    const world = createWorld({ seed: 7 });
    const data = JSON.parse(serialise(world)) as { version: number };
    data.version = 19;
    expect(() => deserialise(JSON.stringify(data))).toThrow();
  });

  it('replays build, demolish, bulldoze and sell commands deterministically', () => {
    const commands: Command[] = [
      { type: 'build.foundation', x: 2, y: 2, width: 8, height: 8 },
      { type: 'build.door', x: 2, y: 5 },
      { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' },
      { type: 'asset.sell', x: 2, y: 5 },
      { type: 'asset.sell', x: 2, y: 5 },
      { type: 'build.demolish', x: 2, y: 2, width: 2, height: 1 },
      { type: 'build.bulldoze', x: 6, y: 6, width: 2, height: 2 },
    ];
    const run = (): string => {
      const world = createWorld({ seed: 11, startingCash: 30_000_000 });
      for (const command of commands) {
        applyCommand(world, command);
      }
      for (let index = 0; index < 20; index += 1) {
        step(world);
      }
      return hashWorld(world);
    };
    expect(run()).toBe(run());
    const log = commands.map((command) => ({ tick: 0, command }));
    const replayed = replay({ seed: 11, startingCash: 30_000_000 }, log, 20);
    const manual = createWorld({ seed: 11, startingCash: 30_000_000 });
    for (const command of commands) {
      applyCommand(manual, command);
    }
    for (let index = 0; index < 20; index += 1) {
      step(manual);
    }
    expect(replayed.hash).toBe(hashWorld(manual));
  });

  it('resolves branchId for bulldoze, demolish and sell on non-primary branches', () => {
    const world = createWorld({ seed: 41, startingCash: 80_000_000 });
    const second = addTestBranch(world);
    const branchId = second.id;
    send(world, { type: 'build.foundation', x: 2, y: 2, width: 5, height: 5, branchId });
    expect(
      reasonFor(world, { type: 'build.demolish', x: 2, y: 3, width: 1, height: 1, branchId }),
    ).toBeNull();
    expect(reasonFor(world, { type: 'asset.sell', x: 2, y: 2, branchId })).toBeNull();
    expect(
      reasonFor(world, { type: 'build.bulldoze', x: 3, y: 3, width: 1, height: 1, branchId }),
    ).toBeNull();
  });
});

describe('selective demolition: ledger invariants across sequences', () => {
  it('keeps premises and equipment equal to tile/item book-value sums through mixed sequences', () => {
    const world = worldWithShell();
    send(world, { type: 'build.door', x: 2, y: 5 });
    send(world, { type: 'build.vault-door', x: 2, y: 6 });
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' });
    expectLedgerIntegrity(world);
    send(world, { type: 'asset.sell', x: 4, y: 4 });
    expectLedgerIntegrity(world);
    send(world, { type: 'asset.sell', x: 2, y: 5 });
    expectLedgerIntegrity(world);
    send(world, { type: 'asset.sell', x: 2, y: 5 });
    expectLedgerIntegrity(world);
    send(world, { type: 'build.demolish', x: 2, y: 6, width: 1, height: 1 });
    expectLedgerIntegrity(world);
    send(world, { type: 'build.bulldoze', x: 2, y: 2, width: 8, height: 8 });
    expectLedgerIntegrity(world);
    expect(tileBookSum(world)).toBe(0);
    expect(itemBookSum(world)).toBe(0);
  });
});
