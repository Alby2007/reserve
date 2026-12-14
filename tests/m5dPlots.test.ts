import { describe, expect, it } from 'vitest';
import { allocateResidentOwner } from './helpers/residents.js';

import {
  ACCOUNT_IDS,
  createWorld,
  deserialise,
  expectedJoiners,
  expectedLeavers,
  getReservesBalance,
  hashWorld,
  replay,
  serialise,
  step,
  toMoney,
  type PlotId,
  type World,
  type WorldConfig,
} from '@reserve/sim';
import { buildOperatingBranch } from './helpers/m5Branches.js';

function openWorldOnPlot(plotId: PlotId, seed = 5): World {
  const world = createWorld({ seed, startingCash: 80_000_000, plotId });
  buildOperatingBranch(world, 'branch-1');
  return world;
}

function addAccounts(world: World, count: number): void {
  for (let index = 1; index <= count; index += 1) {
    const owner = allocateResidentOwner(world);
    world.savingsAccounts.push({
      id: `account-${index}`,
      product: 'savings',
      openedDay: 1,
      residentId: owner.id,
      person: { ...owner.person },
      mood: 70,
      balance: toMoney(10_000),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
  }
}

describe('M5 part 4 plots in world creation', () => {
  it('creates the High Street plot at its size and charges its price into land', () => {
    const world = createWorld({ seed: 42, plotId: 'high-street' });

    expect(world.branches[0].plotId).toBe('high-street');
    expect(world.branches[0].grid.width).toBe(24);
    expect(world.branches[0].grid.height).toBe(18);
    expect(getReservesBalance(world)).toBe(12_000_000);
    expect(world.ledger.balances[ACCOUNT_IDS.land]).toBe(3_000_000);
    expect(world.ledger.transactions).toHaveLength(2);
    expect(world.ledger.transactions[1]).toMatchObject({
      tick: 0,
      description: 'Plot purchase',
    });
    expect(world.ledger.transactions[1]?.entries).toEqual([
      { accountId: ACCOUNT_IDS.land, amount: 3_000_000 },
      { accountId: ACCOUNT_IDS.reserves, amount: -3_000_000 },
    ]);
  });

  it('creates the edge-of-town plot at its size and charges its price into land', () => {
    const world = createWorld({ seed: 42, plotId: 'edge-of-town' });

    expect(world.branches[0].plotId).toBe('edge-of-town');
    expect(world.branches[0].grid.width).toBe(40);
    expect(world.branches[0].grid.height).toBe(30);
    expect(getReservesBalance(world)).toBe(14_500_000);
    expect(world.ledger.balances[ACCOUNT_IDS.land]).toBe(500_000);
  });

  it('charges nothing and keeps custom sizes when plotId is omitted', () => {
    const world = createWorld({ seed: 42, width: 10, height: 8 });

    expect(world.branches[0].plotId).toBe('edge-of-town');
    expect(world.branches[0].grid.width).toBe(10);
    expect(world.branches[0].grid.height).toBe(8);
    expect(getReservesBalance(world)).toBe(15_000_000);
    expect(world.ledger.balances[ACCOUNT_IDS.land]).toBe(0);
    expect(world.ledger.transactions).toHaveLength(1);
  });

  it('rejects an unknown plot id', () => {
    const config = { seed: 42, plotId: 'nowhere' as PlotId };
    expect(() => createWorld(config)).toThrow('Unknown plot id: nowhere');
  });

  it.each(['width', 'height'] as const)('rejects %s when plotId is given', (dimension) => {
    const config: WorldConfig = { seed: 42, plotId: 'high-street', [dimension]: 10 };
    expect(() => createWorld(config)).toThrow(
      'Plot width and height cannot be passed when plotId is given',
    );
  });

  it('rejects starting cash below the plot price', () => {
    expect(() => createWorld({ seed: 42, plotId: 'high-street', startingCash: 2_999_999 })).toThrow(
      'Starting cash is below the plot price',
    );
  });
});

describe('M5 part 4 plot joiner factor', () => {
  it('expects 10.4 joiners on the High Street and 8 at the edge at appeal 1.00', () => {
    expect(expectedJoiners(openWorldOnPlot('high-street', 10))).toBeCloseTo(10.4, 8);
    expect(expectedJoiners(openWorldOnPlot('edge-of-town', 10))).toBeCloseTo(8, 8);
  });

  it('does not change expected leavers between plots', () => {
    const highStreet = openWorldOnPlot('high-street', 11);
    const edgeOfTown = openWorldOnPlot('edge-of-town', 11);
    addAccounts(highStreet, 100);
    addAccounts(edgeOfTown, 100);

    expect(expectedLeavers(highStreet)).toBeCloseTo(expectedLeavers(edgeOfTown), 8);
    expect(expectedLeavers(highStreet)).toBeGreaterThan(0);
  });

  it('expects no joiners while no branch is open', () => {
    expect(expectedJoiners(createWorld({ seed: 12, plotId: 'high-street' }))).toBe(0);
  });
});

describe('M5 part 4 plot persistence', () => {
  it('keeps the plot through save and reload with a matching hash', () => {
    const world = openWorldOnPlot('high-street', 20);
    for (let index = 0; index < 120; index += 1) step(world);

    const restored = deserialise(serialise(world));
    expect(restored.branches[0].plotId).toBe('high-street');
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('rejects a saved branch with an unknown plot id', () => {
    const parsed = JSON.parse(serialise(createWorld({ seed: 42 }))) as {
      world: { branches: Array<{ plotId: string }> };
    };
    parsed.world.branches[0]!.plotId = 'nowhere';

    expect(() => deserialise(JSON.stringify(parsed))).toThrow('unknown plot id');
  });

  it('replays a plot config to the same hash', () => {
    const manual = createWorld({ seed: 42, plotId: 'high-street' });
    while (manual.tick < 200) step(manual);

    const result = replay({ seed: 42, plotId: 'high-street' }, [], 200);
    expect(result.world.branches[0].plotId).toBe('high-street');
    expect(result.hash).toBe(hashWorld(manual));
  });
});
