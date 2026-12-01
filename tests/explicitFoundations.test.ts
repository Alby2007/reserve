import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  FLOOR_COST_PENCE,
  getCashBalance,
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
    // 9 tiles x (10,000 floor + 10,000 premium) + 8 perimeter walls x 50,000
    expect(quote).toMatchObject({ ok: true, cost: 9 * 20_000 + 8 * WALL_COST_PENCE });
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
    // floor already present: only 9 x 10,000 premium + 8 x 50,000 walls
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

  it('demolition resets foundation along with floor, structure, zone and book value', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    send(world, { type: 'build.demolish', x: 1, y: 1, width: 3, height: 3 });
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

  it('demolishing one wall tile does not remove neighbouring foundation flags', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    send(world, { type: 'build.demolish', x: 1, y: 1, width: 1, height: 1 });
    expect(tileAt(world, 2, 2).foundation).toBe(true);
    expect(tileAt(world, 1, 1).foundation).toBe(false);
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
