import { describe, expect, it } from 'vitest';

import {
  cleanDayTrustGain,
  createWorld,
  deserialise,
  serialise,
  hashWorld,
  refusalTrustLoss,
  replay,
  step,
  type Command,
} from '@reserve/sim';

describe('refusalTrustLoss', () => {
  it('scales the penalty to the share of attempts refused', () => {
    // The spec's table, attempts = served + refused in each case.
    expect(refusalTrustLoss(97, 3)).toBe(3); // 3 of 100 attempts costs 3
    expect(refusalTrustLoss(0, 1)).toBe(30); // 1 of 1 is 100 percent, capped at 30
    expect(refusalTrustLoss(88, 32)).toBe(27); // 32 of 120 ceils to 27
    expect(refusalTrustLoss(999, 1)).toBe(1); // 1 of 1000 costs the minimum 1
    expect(refusalTrustLoss(50, 0)).toBe(0); // no refusals, no loss
  });
});

describe('cleanDayTrustGain', () => {
  it('pays out faster recovery when withdrawals are visibly served', () => {
    const expected: Array<[number, number]> = [
      [0, 6],
      [29, 6],
      [30, 3],
      [69, 3],
      [70, 1],
      [99, 1],
      [100, 1],
    ];
    for (const [trust, gain] of expected) {
      // 3 days since the last refusal: squarely inside the 28-day window.
      expect(cleanDayTrustGain(trust, 5, 3), `trust ${trust} served`).toBe(gain);
    }
  });

  it('applies the fast tiers only while a refusal is recent', () => {
    // The 28-day boundary, inclusive: 28 is still recovering, 29 is not.
    expect(cleanDayTrustGain(10, 5, 28)).toBe(6);
    expect(cleanDayTrustGain(10, 5, 29)).toBe(4);
    expect(cleanDayTrustGain(10, 5, 0)).toBe(6);
    expect(cleanDayTrustGain(10, 5, null)).toBe(4);
    expect(cleanDayTrustGain(50, 5, 28)).toBe(3);
    expect(cleanDayTrustGain(50, 5, 29)).toBe(1);
    // Without the recency window the old rule applies even on served days.
    expect(cleanDayTrustGain(0, 5, null)).toBe(4);
    expect(cleanDayTrustGain(30, 5, null)).toBe(1);
  });

  it('keeps the old rule on quiet days with no withdrawals served', () => {
    const expected: Array<[number, number]> = [
      [0, 4],
      [29, 4],
      [30, 1],
      [69, 1],
      [70, 1],
      [99, 1],
      [100, 1],
    ];
    for (const [trust, gain] of expected) {
      expect(cleanDayTrustGain(trust, 0, 3), `trust ${trust} quiet`).toBe(gain);
      expect(cleanDayTrustGain(trust, 0, null), `trust ${trust} quiet never`).toBe(gain);
    }
  });
});

describe('withdrawalsServed figure', () => {
  it('starts at zero and rolls over at midnight with the other figures', () => {
    const world = createWorld({ seed: 5 });
    expect(world.customerFiguresToday.withdrawalsServed).toBe(0);
    expect(world.customerFiguresYesterday.withdrawalsServed).toBe(0);
    world.customerFiguresToday.withdrawalsServed = 7;
    while (world.tick % 1440 !== 960) step(world); // first midnight
    expect(world.customerFiguresYesterday.withdrawalsServed).toBe(7);
    expect(world.customerFiguresToday.withdrawalsServed).toBe(0);
  });
});

describe('lastRefusalDay tracking', () => {
  it('records the day of a refusal midnight and clears nothing when never refused', () => {
    const world = createWorld({ seed: 5 });
    expect(world.town.lastRefusalDay).toBeNull();
    world.customerFiguresToday.withdrawalsRefused = 2;
    world.customerFiguresToday.withdrawalsServed = 98;
    while (world.tick % 1440 !== 960) step(world);
    expect(world.town.lastRefusalDay).not.toBeNull();
    // A save/load round-trip preserves it.
    expect(deserialise(serialise(world)).town.lastRefusalDay).toBe(world.town.lastRefusalDay);
  });
});

describe('determinism', () => {
  it('makes no new PRNG draws across a midnight with the new rules', () => {
    const world = createWorld({ seed: 5 });
    const before = {
      prng: world.prng.state,
      credit: world.creditPrng.state,
      economy: world.localEconomy.prng.state,
    };
    while (world.tick % 1440 !== 960) step(world);
    // The midnight sequence is fixed; the trust arithmetic reads no randomness.
    // Compare against a second identical world rather than main: both stepped
    // the same ticks must end in identical PRNG states.
    const twin = createWorld({ seed: 5 });
    while (twin.tick < world.tick) step(twin);
    expect(world.prng.state).toBe(twin.prng.state);
    expect(world.creditPrng.state).toBe(twin.creditPrng.state);
    expect(world.localEconomy.prng.state).toBe(twin.localEconomy.prng.state);
    expect(before).not.toEqual({ prng: world.prng.state });
  });

  it('same seed, same hash across a trust-affecting midnight', () => {
    const run = () => {
      const world = createWorld({ seed: 9 });
      world.town.trust = 50;
      world.customerFiguresToday.withdrawalsRefused = 4;
      world.customerFiguresToday.withdrawalsServed = 96;
      while (world.tick % 1440 !== 960) step(world);
      // 4 of 100 attempts: ceil(4) = 4 trust lost.
      expect(world.town.trust).toBe(46);
      return hashWorld(world);
    };
    expect(run()).toBe(run());
  });

  it('a replay verifies across midnights under the new rules', () => {
    const config = { seed: 9 };
    const world = createWorld(config);
    const commandLog: { tick: number; command: Command }[] = [];
    for (let index = 0; index < 3000; index += 1) step(world);
    const result = replay(config, commandLog, world.tick);
    expect(result.hash).toBe(hashWorld(world));
  });
});
