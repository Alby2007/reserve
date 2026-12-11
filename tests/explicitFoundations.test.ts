import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  FLOOR_COST_PENCE,
  getCashBalance,
  getRooms,
  hashWorld,
  quoteCommand,
  serialise,
  deserialise,
  tileIndex,
  toMoney,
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

function tileAt(world: World, x: number, y: number) {
  const tile = world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, x, y)];
  if (tile === undefined) throw new Error(`missing tile ${x},${y}`);
  return tile;
}

describe('explicit foundations', () => {
  it('exports FLOOR_COST_PENCE as the ordinary-floor cost of 10,000 pence', () => {
    expect(FLOOR_COST_PENCE).toBe(10_000);
  });

  it('exports WALL_COST_PENCE as the wall cost of 35,000 pence', () => {
    expect(WALL_COST_PENCE).toBe(35_000);
  });

  it('sets the foundation flag on every tile of a new foundation, including walls', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 4, height: 4 });
    for (let y = 1; y <= 4; y += 1) {
      for (let x = 1; x <= 4; x += 1) {
        expect(tileAt(world, x, y).foundation).toBe(true);
        expect(tileAt(world, x, y).floor).toBe('indoor');
      }
    }
    expect(tileAt(world, 1, 1).structure).toBe('wall');
    expect(tileAt(world, 2, 2).structure).toBe('none');
    expect(tileAt(world, 5, 5).foundation).toBe(false);
  });

  it('charges floor, foundation premium and wall components separately', () => {
    const world = createWorld({ seed: 5 });
    const quote = quoteCommand(world, {
      type: 'build.foundation',
      x: 1,
      y: 1,
      width: 3,
      height: 3,
    });
    // 9 tiles x (10,000 floor + 10,000 premium) + 8 perimeter walls x 35,000:
    // 180,000 + 280,000 = 460,000 pence = £4,600 for the 3 x 3 foundation.
    expect(quote).toMatchObject({ ok: true, cost: 9 * 20_000 + 8 * WALL_COST_PENCE });
    expect(quote).toMatchObject({ ok: true, cost: 460_000 });
  });

  it('charges only missing components when overlaying foundation on ordinary floor', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.floor', x: 1, y: 1, width: 3, height: 3 });
    const quote = quoteCommand(world, {
      type: 'build.foundation',
      x: 1,
      y: 1,
      width: 3,
      height: 3,
    });
    // floor already present: only 9 x 10,000 premium + 8 x 35,000 walls
    expect(quote).toMatchObject({ ok: true, cost: 9 * 10_000 + 8 * WALL_COST_PENCE });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    expect(tileAt(world, 2, 2).foundation).toBe(true);
    expect(tileAt(world, 2, 2).floor).toBe('indoor');
  });

  it('applies floor and foundation underneath existing manual walls without charging wall again', () => {
    const world = createWorld({ seed: 5, width: 12, height: 12 });
    send(world, { type: 'build.wall', from: { x: 1, y: 1 }, to: { x: 3, y: 1 } });
    const wallBookBefore = tileAt(world, 2, 1).bookValue;
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    const wallTile = tileAt(world, 2, 1);
    expect(wallTile.structure).toBe('wall');
    expect(wallTile.foundation).toBe(true);
    expect(wallTile.floor).toBe('indoor');
    // existing wall gained floor + premium only, not another wall charge
    expect(wallTile.bookValue).toBe(wallBookBefore + 20_000);
  });

  it('bulldozing resets foundation along with floor, structure, zone and book value', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    send(world, { type: 'build.bulldoze', x: 1, y: 1, width: 3, height: 3 });
    for (let y = 1; y <= 3; y += 1) {
      for (let x = 1; x <= 3; x += 1) {
        expect(tileAt(world, x, y)).toMatchObject({
          floor: 'ground',
          foundation: false,
          structure: 'none',
          bookValue: 0,
          zone: null,
        });
      }
    }
  });

  it('demolishing one wall tile removes only the structure and preserves the foundation pad', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    send(world, { type: 'build.demolish', x: 1, y: 1, width: 1, height: 1 });
    expect(tileAt(world, 1, 1)).toMatchObject({
      floor: 'indoor',
      foundation: true,
      structure: 'none',
      bookValue: 20_000,
    });
    expect(tileAt(world, 2, 2).foundation).toBe(true);
  });

  it('ordinary floor without foundation stays outdoor and rejects items', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.floor', x: 2, y: 2, width: 3, height: 3 });
    expect(tileAt(world, 3, 3).floor).toBe('indoor');
    expect(tileAt(world, 3, 3).foundation).toBe(false);
    const reason = expectRejected(world, {
      type: 'item.place',
      itemType: 'chair',
      x: 3,
      y: 3,
      facing: 'north',
    });
    expect(reason).toBe('items can only be placed inside a building foundation');
  });

  it('rejects saves whose foundation tiles lack indoor floor or whose items lack foundation', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    send(world, { type: 'item.place', itemType: 'chair', x: 2, y: 2, facing: 'north' });

    const badInvariant = JSON.parse(serialise(world)) as {
      world: { branches: [{ grid: { tiles: Array<Record<string, unknown>> } }] };
    };
    const interior = tileIndex(world.branches[0].grid, 2, 2);
    badInvariant.world.branches[0].grid.tiles[interior]!['floor'] = 'ground';
    expect(() => deserialise(JSON.stringify(badInvariant))).toThrow(
      'foundation without indoor floor',
    );

    const badItem = JSON.parse(serialise(world)) as {
      world: { branches: [{ grid: { tiles: Array<Record<string, unknown>> } }] };
    };
    badItem.world.branches[0].grid.tiles[interior]!['foundation'] = false;
    badItem.world.branches[0].grid.tiles[interior]!['bookValue'] = 10_000;
    expect(() => deserialise(JSON.stringify(badItem))).toThrow('not inside a building foundation');
  });

  it('rejects re-applying a completed foundation as a no-op without mutation', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    expectRejected(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    expect(world.ledger.balances[ACCOUNT_IDS.premises]).toBeGreaterThan(0);
  });

  it('upgrading a manual-walled enclosed outdoor area makes it a building pad', () => {
    const world = createWorld({ seed: 5, width: 10, height: 10 });
    // manual walls square + ordinary floor: enclosed but not a building
    send(world, { type: 'build.wall', from: { x: 1, y: 1 }, to: { x: 5, y: 1 } });
    send(world, { type: 'build.wall', from: { x: 1, y: 5 }, to: { x: 5, y: 5 } });
    send(world, { type: 'build.wall', from: { x: 1, y: 1 }, to: { x: 1, y: 5 } });
    send(world, { type: 'build.wall', from: { x: 5, y: 1 }, to: { x: 5, y: 5 } });
    send(world, { type: 'build.floor', x: 2, y: 2, width: 3, height: 3 });
    const reason = expectRejected(world, {
      type: 'item.place',
      itemType: 'chair',
      x: 3,
      y: 3,
      facing: 'north',
    });
    expect(reason).toBe('items can only be placed inside a building foundation');
    // overlaying foundation makes it a building pad; walls are not charged again
    const cashBefore = getCashBalance(world);
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
    send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 3, facing: 'north' });
    expect(getCashBalance(world)).toBeLessThan(cashBefore);
    expect(tileAt(world, 3, 3).foundation).toBe(true);
  });

  it('wall-only construction never creates a foundation', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.wall', from: { x: 1, y: 1 }, to: { x: 3, y: 1 } });
    expect(tileAt(world, 2, 1).foundation).toBe(false);
  });

  it('tiles report bookValue as money integers after foundation construction', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    const interior = tileAt(world, 2, 2);
    expect(interior.bookValue).toBe(toMoney(20_000));
    const perimeter = tileAt(world, 1, 1);
    expect(perimeter.bookValue).toBe(toMoney(20_000 + WALL_COST_PENCE));
  });
});

describe('inside-foundation room requirement', () => {
  function manualWalledOffice(world: World): void {
    send(world, { type: 'build.wall', from: { x: 1, y: 1 }, to: { x: 9, y: 1 } });
    send(world, { type: 'build.wall', from: { x: 1, y: 7 }, to: { x: 9, y: 7 } });
    send(world, { type: 'build.wall', from: { x: 1, y: 1 }, to: { x: 1, y: 7 } });
    send(world, { type: 'build.wall', from: { x: 9, y: 1 }, to: { x: 9, y: 7 } });
    send(world, { type: 'build.floor', x: 2, y: 2, width: 7, height: 5 });
    send(world, { type: 'build.door', x: 5, y: 7 });
  }

  function officeRoom(world: World) {
    const result = getRooms(world.branches[0]).find((room) => room.roomType === 'office');
    expect(result).toBeDefined();
    if (result === undefined) throw new Error('missing office');
    return result;
  }

  it('a manually walled ordinarily floored room passes fully-floored but fails inside-foundation', () => {
    const world = createWorld({ seed: 6, width: 12, height: 10 });
    manualWalledOffice(world);
    const transactionsBefore = world.ledger.transactions.length;
    send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'office' });
    expect(world.ledger.transactions).toHaveLength(transactionsBefore);
    const room = officeRoom(world);
    const floored = room.requirements.find((requirement) => requirement.code === 'fully-floored');
    const founded = room.requirements.find(
      (requirement) => requirement.code === 'inside-foundation',
    );
    expect(floored?.met).toBe(true);
    expect(founded?.met).toBe(false);
    expect(founded?.text).toBe(
      'The room is within a building foundation (currently 0 of 35 tiles).',
    );
    expect(room.valid).toBe(false);
    // ordering: inside-foundation sits after fully-floored and before minimum-area rows
    const codes = room.requirements.map((requirement) => requirement.code);
    expect(codes.indexOf('inside-foundation')).toBeGreaterThan(codes.indexOf('fully-floored'));
    expect(codes.indexOf('inside-foundation')).toBeLessThan(codes.indexOf('office-minimum-area'));
  });

  it('mixed foundation coverage produces the exact live count text', () => {
    const world = createWorld({ seed: 6, width: 12, height: 10 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 9, height: 7 });
    // demolish three interior tiles and repair them with ordinary non-foundation floor
    send(world, { type: 'build.bulldoze', x: 2, y: 2, width: 3, height: 1 });
    send(world, { type: 'build.floor', x: 2, y: 2, width: 3, height: 1 });
    send(world, { type: 'room.assign', x: 5, y: 4, roomType: 'office' });
    const room = officeRoom(world);
    const founded = room.requirements.find(
      (requirement) => requirement.code === 'inside-foundation',
    );
    expect(room.tiles).toHaveLength(35);
    expect(founded?.met).toBe(false);
    expect(founded?.text).toBe(
      'The room is within a building foundation (currently 32 of 35 tiles).',
    );
    // fully-floored still passes: evaluation is independent of flooring
    expect(room.requirements.find((requirement) => requirement.code === 'fully-floored')?.met).toBe(
      true,
    );
  });

  it('a foundation-built room satisfies inside-foundation with the static text', () => {
    const world = createWorld({ seed: 6 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 5 });
    send(world, { type: 'build.door', x: 4, y: 5 });
    send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'office' });
    const room = officeRoom(world);
    const founded = room.requirements.find(
      (requirement) => requirement.code === 'inside-foundation',
    );
    expect(founded?.met).toBe(true);
    expect(founded?.text).toBe('The room is within a building foundation.');
  });

  it('upgrading the manual shell to foundation makes the room satisfy the requirement', () => {
    const world = createWorld({ seed: 6, width: 12, height: 10 });
    manualWalledOffice(world);
    send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'office' });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 9, height: 7 });
    const room = officeRoom(world);
    const founded = room.requirements.find(
      (requirement) => requirement.code === 'inside-foundation',
    );
    expect(founded?.met).toBe(true);
    // zones survive the foundation upgrade on non-wall tiles
    expect(room.tiles).toHaveLength(35);
  });

  it('a two-tile desk is rejected when its second tile lacks foundation', () => {
    const world = createWorld({ seed: 6, width: 12, height: 10 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 4 });
    // replace one perimeter wall tile with ordinary non-foundation floor
    send(world, { type: 'build.bulldoze', x: 4, y: 2, width: 1, height: 1 });
    send(world, { type: 'build.floor', x: 4, y: 2, width: 1, height: 1 });
    // desk facing north extends east: first tile inside foundation, second on ordinary floor
    const quote = quoteCommand(world, {
      type: 'item.place',
      itemType: 'desk',
      x: 3,
      y: 2,
      facing: 'north',
    });
    expect(quote.ok).toBe(false);
    if (!quote.ok) {
      expect(quote.reason).toBe('items can only be placed inside a building foundation');
    }
  });

  it('items can be placed on open foundation floor', () => {
    const world = createWorld({ seed: 6 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 4, height: 4 });
    send(world, { type: 'item.place', itemType: 'chair', x: 2, y: 2, facing: 'north' });
    expect(world.branches[0].items).toHaveLength(1);
  });

  it('an otherwise complete bank cannot open with a non-foundation room', () => {
    const world = createWorld({ seed: 6 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 6 });
    send(world, { type: 'build.foundation', x: 7, y: 2, width: 5, height: 4 });
    send(world, { type: 'build.foundation', x: 13, y: 1, width: 6, height: 6 });
    send(world, { type: 'build.door', x: 4, y: 6 });
    send(world, { type: 'build.vault-door', x: 7, y: 3 });
    send(world, { type: 'build.door', x: 15, y: 6 });
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 4, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'desk', x: 14, y: 2, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 3, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 2, facing: 'north' });
    send(world, { type: 'room.assign', x: 4, y: 3, roomType: 'banking-hall' });
    send(world, { type: 'room.assign', x: 15, y: 3, roomType: 'office' });
    // vault zone assigned, then its foundation demolished: vault invalid, cannot open
    send(world, { type: 'room.assign', x: 9, y: 4, roomType: 'vault' });
    send(world, { type: 'build.bulldoze', x: 8, y: 3, width: 1, height: 1 });
    const quote = quoteCommand(world, { type: 'branch.open' });
    expect(quote.ok).toBe(false);
  });
});
