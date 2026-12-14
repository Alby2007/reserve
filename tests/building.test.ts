import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createPrngState,
  createWorld,
  deserialise,
  DOOR_COST_PREMIUM_PENCE,
  getCashBalance,
  getEnclosedAreas,
  hashWorld,
  nextPrng,
  quoteCommand,
  serialise,
  tileIndex,
  toMoney,
  WALL_COST_PENCE,
  type BuildDemolishCommand,
  type BuildBulldozeCommand,
  type BuildDoorCommand,
  type BuildFloorCommand,
  type BuildFoundationCommand,
  type BuildWallCommand,
  type Command,
  type World,
} from '@reserve/sim';

function foundation(x: number, y: number, width: number, height: number): BuildFoundationCommand {
  return { type: 'build.foundation', x, y, width, height };
}

function floorArea(x: number, y: number, width: number, height: number): BuildFloorCommand {
  return { type: 'build.floor', x, y, width, height };
}

function wall(x1: number, y1: number, x2: number, y2: number): BuildWallCommand {
  return { type: 'build.wall', from: { x: x1, y: y1 }, to: { x: x2, y: y2 } };
}

function door(x: number, y: number): BuildDoorCommand {
  return { type: 'build.door', x, y };
}

function demolish(x: number, y: number, width: number, height: number): BuildDemolishCommand {
  return { type: 'build.demolish', x, y, width, height };
}

function bulldoze(x: number, y: number, width: number, height: number): BuildBulldozeCommand {
  return { type: 'build.bulldoze', x, y, width, height };
}

function tileAt(world: World, x: number, y: number) {
  const tile = world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, x, y)];
  if (tile === undefined) {
    throw new Error(`missing tile ${x},${y}`);
  }
  return tile;
}

function tileBookSum(world: World): number {
  return world.branches[0].grid.tiles.reduce((total, tile) => total + tile.bookValue, 0);
}

function ledgerTotal(world: World): number {
  return Object.values(world.ledger.balances).reduce((total, balance) => total + balance, 0);
}

function expectPremisesInvariant(world: World): void {
  expect(world.ledger.balances[ACCOUNT_IDS.premises]).toBe(tileBookSum(world));
}

function expectAccepted(world: World, command: Command) {
  const events = applyCommand(world, command);
  expect(events.some((event) => event.type === 'command.rejected')).toBe(false);
  expect(events.some((event) => event.type === 'command.accepted')).toBe(true);
  return events;
}

function expectRejected(world: World, command: Command, reason: string): void {
  const before = hashWorld(world);
  const quote = quoteCommand(world, command);
  const events = applyCommand(world, command);

  expect(quote.ok).toBe(false);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ type: 'command.rejected', reason });
  expect(hashWorld(world)).toBe(before);
}

function setWallDirect(world: World, x: number, y: number): void {
  const tile = tileAt(world, x, y);
  tile.structure = 'wall';
  tile.bookValue = toMoney(tile.bookValue + WALL_COST_PENCE);
}

function randomInt(random: { state: number }, minimum: number, maximum: number): number {
  return minimum + Math.floor(nextPrng(random) * (maximum - minimum + 1));
}

function randomWall(random: { state: number }, maxX: number, maxY: number): BuildWallCommand {
  if (randomInt(random, 0, 1) === 0) {
    const y = randomInt(random, 0, maxY);
    return wall(randomInt(random, 0, maxX), y, randomInt(random, 0, maxX), y);
  }

  const x = randomInt(random, 0, maxX);
  return wall(x, randomInt(random, 0, maxY), x, randomInt(random, 0, maxY));
}

describe('construction commands', () => {
  it('builds a 10 x 8 foundation and door for the expected £28,700', () => {
    const world = createWorld({ seed: 42 });
    const foundationCommand = foundation(2, 2, 10, 8);
    const foundationQuote = quoteCommand(world, foundationCommand);

    // 48 interior tiles at £200 (floor + premium) plus 32 perimeter tiles at
    // £550 (floor + premium + £350 wall) = £27,200 for the foundation.
    expect(foundationQuote).toMatchObject({ ok: true, cost: 2_720_000, refund: 0 });
    if (foundationQuote.ok) {
      expect(foundationQuote.affectedTiles).toHaveLength(80);
    }

    const cashBeforeFoundation = getCashBalance(world);
    const events = expectAccepted(world, foundationCommand);
    expect(events.some((event) => event.type === 'world.tiles-changed')).toBe(true);
    expect(getCashBalance(world)).toBe(cashBeforeFoundation - 2_720_000);
    expect(tileAt(world, 2, 2).structure).toBe('wall');
    expect(tileAt(world, 3, 3).floor).toBe('indoor');
    expect(tileAt(world, 3, 3).structure).toBe('none');

    const doorQuote = quoteCommand(world, door(7, 9));
    expect(doorQuote).toMatchObject({ ok: true, cost: DOOR_COST_PREMIUM_PENCE });
    expectAccepted(world, door(7, 9));

    expect(tileAt(world, 7, 9).structure).toBe('door');
    expect(tileAt(world, 7, 9).bookValue).toBe(20_000 + WALL_COST_PENCE + DOOR_COST_PREMIUM_PENCE);
    // £27,200 foundation plus the £1,500 door premium = £28,700 capitalised.
    expect(world.ledger.balances[ACCOUNT_IDS.premises]).toBe(2_870_000);
    expect(getCashBalance(world)).toBe(12_130_000);
    expectPremisesInvariant(world);
    expect(ledgerTotal(world)).toBe(0);
  });

  it('builds horizontal and vertical wall lines and skips existing structures', () => {
    const world = createWorld({ seed: 42 });
    expectAccepted(world, wall(2, 2, 2, 4));
    expect(world.ledger.balances[ACCOUNT_IDS.premises]).toBe(3 * WALL_COST_PENCE);

    const quote = quoteCommand(world, wall(1, 2, 4, 2));
    expect(quote).toMatchObject({ ok: true, cost: 3 * WALL_COST_PENCE });
    expectAccepted(world, wall(1, 2, 4, 2));

    expect(tileAt(world, 2, 2).bookValue).toBe(WALL_COST_PENCE);
    expect(tileAt(world, 1, 2).structure).toBe('wall');
    expect(tileAt(world, 4, 2).structure).toBe('wall');
    expectPremisesInvariant(world);
  });

  it('shares foundation walls without charging for them again', () => {
    const world = createWorld({ seed: 42 });
    expectAccepted(world, foundation(1, 1, 5, 5));

    const quote = quoteCommand(world, foundation(5, 1, 5, 5));
    // 9 interior tiles at £200 plus 11 new perimeter tiles at £550; the 5
    // shared perimeter tiles already carry floor, premium and wall.
    expect(quote).toMatchObject({ ok: true, cost: 785_000 });
    expectAccepted(world, foundation(5, 1, 5, 5));

    expect(tileAt(world, 5, 2).bookValue).toBe(20_000 + WALL_COST_PENCE);
    expect(getEnclosedAreas(world.branches[0])).toHaveLength(2);
    expectPremisesInvariant(world);
  });

  it('keeps existing interior walls and uses them to divide enclosed space', () => {
    const world = createWorld({ seed: 42 });
    expectAccepted(world, foundation(1, 1, 7, 5));
    expectAccepted(world, wall(4, 2, 4, 4));

    expect(tileAt(world, 4, 2).structure).toBe('wall');
    expect(getEnclosedAreas(world.branches[0])).toHaveLength(2);
    expectPremisesInvariant(world);
  });

  it('bulldozes construction, resets tiles, refunds nothing, and writes off everything', () => {
    const world = createWorld({ seed: 42 });
    expectAccepted(world, foundation(2, 2, 4, 4));
    const cashBefore = getCashBalance(world);
    const premisesBefore = world.ledger.balances[ACCOUNT_IDS.premises] ?? 0;
    const bookBefore = tileAt(world, 3, 3).bookValue;

    const quote = quoteCommand(world, bulldoze(3, 3, 1, 1));
    expect(quote).toMatchObject({ ok: true, refund: 0, writeOff: bookBefore });
    expectAccepted(world, bulldoze(3, 3, 1, 1));

    expect(tileAt(world, 3, 3)).toMatchObject({
      floor: 'ground',
      foundation: false,
      structure: 'none',
      bookValue: 0,
    });
    expect(getCashBalance(world)).toBe(cashBefore);
    expect(world.ledger.balances[ACCOUNT_IDS.premises]).toBe((premisesBefore ?? 0) - bookBefore);
    expect(world.ledger.balances[ACCOUNT_IDS.writeOffs]).toBe(bookBefore);
    expectPremisesInvariant(world);
    expect(ledgerTotal(world)).toBe(0);
  });

  it('demolishes only the structure and leaves the foundation pad behind', () => {
    const world = createWorld({ seed: 42 });
    expectAccepted(world, foundation(2, 2, 4, 4));
    const wallBookBefore = tileAt(world, 2, 2).bookValue;

    const quote = quoteCommand(world, demolish(2, 2, 1, 1));
    expect(quote).toMatchObject({ ok: true, refund: 0, writeOff: WALL_COST_PENCE });
    expectAccepted(world, demolish(2, 2, 1, 1));

    expect(tileAt(world, 2, 2)).toMatchObject({
      floor: 'indoor',
      foundation: true,
      structure: 'none',
      bookValue: wallBookBefore - WALL_COST_PENCE,
    });
    expectPremisesInvariant(world);
    expect(ledgerTotal(world)).toBe(0);
  });

  it('builds floor only on unfloored tiles without structures', () => {
    const world = createWorld({ seed: 42, width: 10, height: 10 });
    expectAccepted(world, wall(2, 2, 2, 2));

    const quote = quoteCommand(world, floorArea(2, 2, 3, 2));
    expect(quote).toMatchObject({ ok: true, cost: 5 * 10_000, refund: 0 });
    if (quote.ok) {
      expect(quote.affectedTiles).toHaveLength(5);
    }
    expectAccepted(world, floorArea(2, 2, 3, 2));

    expect(tileAt(world, 2, 2)).toMatchObject({ floor: 'ground', structure: 'wall' });
    expect(tileAt(world, 3, 2)).toMatchObject({ floor: 'indoor', structure: 'none' });
    expect(tileAt(world, 4, 3)).toMatchObject({ floor: 'indoor', structure: 'none' });
    expectPremisesInvariant(world);
    expect(ledgerTotal(world)).toBe(0);
  });

  it('demolishing an interior wall preserves the floor underneath', () => {
    const world = createWorld({ seed: 42, width: 9, height: 9 });
    expectAccepted(world, foundation(1, 1, 6, 6));
    expectAccepted(world, wall(4, 2, 4, 5));
    expect(getEnclosedAreas(world.branches[0])).toHaveLength(2);

    expectAccepted(world, demolish(4, 2, 1, 4));
    expect(tileAt(world, 4, 2)).toMatchObject({
      floor: 'indoor',
      foundation: true,
      structure: 'none',
    });
    expect(getEnclosedAreas(world.branches[0])).toHaveLength(1);
    expect(getEnclosedAreas(world.branches[0])[0]?.allFloored).toBe(true);
    expectPremisesInvariant(world);
  });

  it('repairs a bulldozed interior wall floor and restores a fully floored enclosure', () => {
    const world = createWorld({ seed: 42, width: 9, height: 9 });
    expectAccepted(world, foundation(1, 1, 6, 6));
    expectAccepted(world, wall(4, 2, 4, 5));
    expect(getEnclosedAreas(world.branches[0]).every((area) => area.allFloored)).toBe(true);

    expectAccepted(world, bulldoze(4, 2, 1, 4));
    expect(getEnclosedAreas(world.branches[0])).toHaveLength(1);
    expect(getEnclosedAreas(world.branches[0])[0]?.allFloored).toBe(false);

    expectAccepted(world, floorArea(4, 2, 1, 4));
    expect(getEnclosedAreas(world.branches[0])).toHaveLength(1);
    expect(getEnclosedAreas(world.branches[0])[0]?.allFloored).toBe(true);
    expectPremisesInvariant(world);
  });
});

describe('construction rejection and quoting', () => {
  it('rejects invalid foundations without mutation', () => {
    const world = createWorld({ seed: 42, width: 10, height: 10 });
    expectRejected(world, foundation(1, 1, 2, 3), 'foundation must be at least 3 x 3');
    expectRejected(world, foundation(8, 1, 3, 3), 'foundation rectangle is out of bounds');

    expectAccepted(world, foundation(1, 1, 3, 3));
    expectRejected(world, foundation(1, 1, 3, 3), 'foundation would not change any tiles');
  });

  it('rejects invalid wall lines without mutation', () => {
    const world = createWorld({ seed: 42, width: 10, height: 10 });
    expectRejected(world, wall(1, 1, 3, 2), 'wall line must be horizontal or vertical');
    expectRejected(world, wall(9, 1, 10, 1), 'wall line is out of bounds');

    expectAccepted(world, wall(1, 1, 3, 1));
    expectRejected(world, wall(1, 1, 3, 1), 'wall line would not change any tiles');
  });

  it('rejects invalid door placements without mutation', () => {
    const world = createWorld({ seed: 42, width: 10, height: 10 });
    expectRejected(world, door(10, 1), 'door position is out of bounds');
    expectRejected(world, door(1, 1), 'doors can only be placed on wall tiles');

    expectAccepted(world, wall(1, 1, 1, 1));
    expectRejected(
      world,
      door(1, 1),
      'door requires wall or door neighbours on two opposite sides only',
    );

    expectAccepted(world, wall(1, 5, 3, 5));
    expectAccepted(world, door(2, 5));
    expectRejected(world, door(2, 5), 'tile already holds a door');
  });

  it('rejects invalid and no-op demolition without mutation', () => {
    const world = createWorld({ seed: 42, width: 10, height: 10 });
    expectRejected(world, demolish(9, 1, 2, 2), 'demolition rectangle is out of bounds');
    expectRejected(world, demolish(1, 1, 2, 2), 'demolition would not change any structures');
    expectRejected(world, bulldoze(9, 1, 2, 2), 'bulldoze rectangle is out of bounds');
    expectRejected(world, bulldoze(1, 1, 2, 2), 'bulldoze would not change any tiles');
  });

  it('rejects unaffordable construction without mutation', () => {
    const world = createWorld({ seed: 42, startingCash: 10_000, width: 10, height: 10 });
    const command = wall(1, 1, 1, 1);
    const before = hashWorld(world);
    const quote = quoteCommand(world, command);

    expect(quote.ok).toBe(false);
    if (!quote.ok) {
      expect(quote.reason).toContain('insufficient cash');
    }
    expect(applyCommand(world, command)[0]?.type).toBe('command.rejected');
    expect(hashWorld(world)).toBe(before);
  });

  it('rejects malformed commands instead of throwing', () => {
    const world = createWorld({ seed: 42, width: 10, height: 10 });
    const before = hashWorld(world);
    const malformed = { type: 'build.wall' };

    const quote = quoteCommand(world, malformed);
    const events = applyCommand(world, malformed);

    expect(quote).toEqual({ ok: false, reason: 'malformed command: build.wall' });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'command.rejected' });
    expect(hashWorld(world)).toBe(before);
  });

  it('formats insufficient-cash rejections as pounds', () => {
    const world = createWorld({ seed: 42, startingCash: 100, width: 10, height: 10 });
    const quote = quoteCommand(world, wall(1, 1, 1, 1));

    expect(quote.ok).toBe(false);
    if (!quote.ok) {
      expect(quote.reason).toBe('insufficient cash: cost is £350.00 but only £1.00 is available');
    }
  });

  it('quote cost, refund, and affected tiles match the applied result', () => {
    const world = createWorld({ seed: 42, width: 12, height: 10 });
    const commands: Command[] = [
      foundation(1, 1, 5, 5),
      wall(7, 1, 7, 4),
      wall(7, 4, 9, 4),
      demolish(1, 1, 1, 1),
    ];

    for (const command of commands) {
      const quote = quoteCommand(world, command);
      expect(quote.ok).toBe(true);
      if (!quote.ok) {
        continue;
      }

      const cashBefore = getCashBalance(world);
      const events = expectAccepted(world, command);
      const changed = events.find((event) => event.type === 'world.tiles-changed');
      expect(getCashBalance(world)).toBe(cashBefore - quote.cost + quote.refund);
      if (quote.affectedTiles.length > 0) {
        expect(changed).toMatchObject({ tiles: quote.affectedTiles });
      }
    }
  });
});

describe('enclosure queries', () => {
  it('finds a closed floored area and its adjoining door', () => {
    const world = createWorld({ seed: 42, width: 8, height: 8 });
    expectAccepted(world, foundation(1, 1, 6, 6));
    expectAccepted(world, door(3, 6));

    const areas = getEnclosedAreas(world.branches[0]);
    expect(areas).toHaveLength(1);
    expect(areas[0]?.tiles).toHaveLength(16);
    expect(areas[0]?.allFloored).toBe(true);
    expect(areas[0]?.adjoiningDoors).toEqual([{ x: 3, y: 6 }]);
  });

  it('does not enclose an area when a wall gap connects it outside', () => {
    const world = createWorld({ seed: 42, width: 8, height: 8 });
    expectAccepted(world, foundation(1, 1, 6, 6));
    expectAccepted(world, demolish(3, 1, 1, 1));

    expect(getEnclosedAreas(world.branches[0])).toEqual([]);
  });

  it('treats diagonal wall corners as sealed because areas are 4-connected', () => {
    const world = createWorld({ seed: 42, width: 6, height: 6 });
    for (const position of [
      { x: 2, y: 1 },
      { x: 1, y: 2 },
      { x: 3, y: 2 },
      { x: 2, y: 3 },
    ]) {
      setWallDirect(world, position.x, position.y);
    }

    const areas = getEnclosedAreas(world.branches[0]);
    expect(areas).toHaveLength(1);
    expect(areas[0]?.tiles).toEqual([{ x: 2, y: 2 }]);
    expect(areas[0]?.allFloored).toBe(false);
  });

  it('keeps rooms separate across a shared wall', () => {
    const world = createWorld({ seed: 42, width: 12, height: 8 });
    expectAccepted(world, foundation(1, 1, 5, 5));
    expectAccepted(world, foundation(5, 1, 5, 5));

    const areas = getEnclosedAreas(world.branches[0]);
    expect(areas).toHaveLength(2);
    expect(areas[0]?.tiles[0]).toEqual({ x: 2, y: 2 });
    expect(areas[1]?.tiles[0]).toEqual({ x: 6, y: 2 });
  });

  it('splits one enclosed room when a dividing wall connects opposite sides', () => {
    const world = createWorld({ seed: 42, width: 10, height: 8 });
    expectAccepted(world, foundation(1, 1, 7, 5));
    expectAccepted(world, wall(4, 2, 4, 4));

    const areas = getEnclosedAreas(world.branches[0]);
    expect(areas).toHaveLength(2);
    expect(areas.every((area) => area.allFloored)).toBe(true);
  });

  it('never treats open edge tiles as enclosed', () => {
    const world = createWorld({ seed: 42, width: 5, height: 5 });
    expect(getEnclosedAreas(world.branches[0])).toEqual([]);
  });

  it('returns areas, tiles, and doors in deterministic order', () => {
    const world = createWorld({ seed: 42, width: 12, height: 8 });
    expectAccepted(world, foundation(1, 1, 5, 5));
    expectAccepted(world, foundation(5, 1, 5, 5));
    expectAccepted(world, door(3, 5));
    expectAccepted(world, door(7, 5));

    const areas = getEnclosedAreas(world.branches[0]);
    for (const area of areas) {
      const sortedTiles = [...area.tiles].sort((a, b) => a.y - b.y || a.x - b.x);
      expect(area.tiles).toEqual(sortedTiles);
    }
    expect(areas.map((area) => area.adjoiningDoors[0])).toEqual([
      { x: 3, y: 5 },
      { x: 7, y: 5 },
    ]);
  });
});

describe('building saves and invariants', () => {
  function mutateSave(world: World, mutator: (saved: World) => void): string {
    const parsed = JSON.parse(serialise(world)) as { version: number; world: World };
    mutator(parsed.world);
    return JSON.stringify(parsed);
  }

  it('round-trips a built world exactly', () => {
    const world = createWorld({ seed: 42, width: 12, height: 10 });
    expectAccepted(world, foundation(1, 1, 6, 5));
    expectAccepted(world, door(3, 5));
    expectAccepted(world, demolish(1, 1, 1, 1));

    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    expect(serialise(restored)).toBe(serialise(world));
  });

  it('rejects a save whose grid tile array length is wrong', () => {
    const world = createWorld({ seed: 42, width: 4, height: 3 });
    const save = mutateSave(world, (saved) => {
      saved.branches[0].grid.tiles.pop();
    });

    expect(() => deserialise(save)).toThrow('grid tiles length must equal width times height');
  });

  it('rejects a save with invalid tile values', () => {
    const world = createWorld({ seed: 42, width: 4, height: 3 });
    const save = mutateSave(world, (saved) => {
      const tile = saved.branches[0].grid.tiles[0];
      if (tile !== undefined) {
        tile.structure = 'tower' as never;
      }
    });

    expect(() => deserialise(save)).toThrow('grid tile 0 has an unknown structure');
  });

  it('rejects a save when premises does not equal tile book value', () => {
    const world = createWorld({ seed: 42, width: 8, height: 8 });
    expectAccepted(world, wall(1, 1, 1, 1));
    const save = mutateSave(world, (saved) => {
      saved.ledger.balances[ACCOUNT_IDS.premises] = toMoney(0);
      saved.ledger.balances[ACCOUNT_IDS.writeOffs] = toMoney(WALL_COST_PENCE);
    });

    expect(() => deserialise(save)).toThrow(
      'premises balance does not equal the sum of tile book values',
    );
  });

  it('maintains ledger and premises invariants across seeded random build sequences', () => {
    for (let sequence = 1; sequence <= 5; sequence += 1) {
      const world = createWorld({ seed: sequence, width: 12, height: 10, startingCash: 5_000_000 });
      const random = createPrngState(sequence + 10_000);

      for (let index = 0; index < 80; index += 1) {
        const kind = randomInt(random, 0, 3);
        const command: Command =
          kind === 0
            ? foundation(
                randomInt(random, 0, 8),
                randomInt(random, 0, 6),
                randomInt(random, 3, 5),
                randomInt(random, 3, 4),
              )
            : kind === 1
              ? randomWall(random, 11, 9)
              : kind === 2
                ? door(randomInt(random, 0, 11), randomInt(random, 0, 9))
                : demolish(
                    randomInt(random, 0, 10),
                    randomInt(random, 0, 8),
                    randomInt(random, 1, 2),
                    randomInt(random, 1, 2),
                  );

        const before = hashWorld(world);
        const cashBefore = getCashBalance(world);
        const quote = quoteCommand(world, command);
        const events = applyCommand(world, command);

        if (quote.ok) {
          expect(events.some((event) => event.type === 'command.rejected')).toBe(false);
          expect(getCashBalance(world)).toBe(cashBefore - quote.cost + quote.refund);
        } else {
          expect(events[0]?.type).toBe('command.rejected');
          expect(hashWorld(world)).toBe(before);
        }

        expect(getCashBalance(world)).toBeGreaterThanOrEqual(0);
        expect(ledgerTotal(world)).toBe(0);
        expectPremisesInvariant(world);
      }
    }
    // Seeded build sequences over a 2,000-resident world need a longer budget under load.
  }, 30_000);
});
