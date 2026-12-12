import { describe, expect, it } from 'vitest';

import {
  BORROWER_DAILY_REFRESH_CHANCE,
  BORROWER_POOL_MAX,
  BORROWER_REFRESH_CHANCE_CAP,
  borrowerRefreshChance,
  createLivelihoodPrng,
  createPrngState,
  nextPrng,
  processBorrowerPopulationMidnight,
  STARTING_TRUST,
  type LocalEconomyCondition,
} from '@reserve/sim';

interface NarrowView {
  prng: ReturnType<typeof createPrngState>;
  creditPrng: ReturnType<typeof createPrngState>;
  livelihoodPrng: ReturnType<typeof createPrngState>;
  borrowers: unknown[];
  nextBorrowerNumber: number;
  town: { trust: number };
  localEconomy: { condition: LocalEconomyCondition };
}

function makeView(seed: number, trust = STARTING_TRUST): NarrowView {
  return {
    prng: createPrngState(seed),
    creditPrng: createPrngState(seed ^ 0x85ebca6b),
    livelihoodPrng: createLivelihoodPrng(seed),
    borrowers: [],
    nextBorrowerNumber: 1,
    town: { trust },
    localEconomy: { condition: 'steady' },
  };
}

describe('borrowerRefreshChance', () => {
  it('is exactly the base rate at the starting trust in a steady economy', () => {
    // Exactness matters: this is what makes behaviour bit-identical to the
    // retired flat rule while trust is still at its starting value.
    expect(borrowerRefreshChance(STARTING_TRUST, 'steady')).toBe(BORROWER_DAILY_REFRESH_CHANCE);
    expect(borrowerRefreshChance(STARTING_TRUST, 'steady')).toBe(0.3);
  });

  it('scales with trust and the economy at the pinned reference points', () => {
    const cases: Array<[number, LocalEconomyCondition, number]> = [
      [40, 'strong', 0.375],
      [40, 'steady', 0.3],
      [40, 'soft', 0.225],
      [40, 'slump', 0.15],
      [70, 'strong', 0.4875],
      [70, 'steady', 0.39],
      [70, 'soft', 0.2925],
      [70, 'slump', 0.195],
      [96, 'strong', 0.585],
      [96, 'steady', 0.468],
      [96, 'soft', 0.351],
      [96, 'slump', 0.234],
    ];
    for (const [trust, condition, expected] of cases) {
      expect(borrowerRefreshChance(trust, condition)).toBeCloseTo(expected, 10);
    }
  });

  it('never exceeds the hard cap however high trust climbs', () => {
    expect(borrowerRefreshChance(200, 'strong')).toBe(BORROWER_REFRESH_CHANCE_CAP);
    expect(borrowerRefreshChance(10_000, 'strong')).toBe(BORROWER_REFRESH_CHANCE_CAP);
  });

  it('stays non-negative at zero trust in a slump', () => {
    expect(borrowerRefreshChance(0, 'slump')).toBeGreaterThanOrEqual(0);
  });
});

describe('processBorrowerPopulationMidnight parity with the retired flat rule', () => {
  // Golden sequences captured from main (flat 0.3 chance) for 100 midnights:
  // the midnights a borrower was added, the addition count and both final
  // generator states. At the starting trust in a steady economy the earned
  // growth rule must reproduce them exactly — same additions, same draw
  // positions, same generator exhaustion.
  const golden: Array<{
    seed: number;
    additions: number[];
    count: number;
    prngState: number;
    creditPrngState: number;
  }> = [
    {
      seed: 1,
      additions: [
        1, 4, 5, 8, 11, 16, 18, 21, 22, 24, 25, 29, 30, 32, 34, 37, 39, 44, 45, 50, 54, 61, 62, 69,
        78, 80, 81, 83, 85, 89, 92, 93, 98,
      ],
      count: 33,
      prngState: 1355192061,
      creditPrngState: 3957920105,
    },
    {
      seed: 7,
      additions: [
        2, 3, 5, 7, 12, 13, 16, 24, 30, 36, 37, 41, 44, 45, 47, 48, 51, 54, 55, 56, 57, 58, 65, 71,
        73, 74, 83, 85, 89, 93,
      ],
      count: 30,
      prngState: 3092137840,
      creditPrngState: 3978721627,
    },
    {
      seed: 42,
      additions: [
        5, 9, 13, 18, 21, 24, 26, 28, 35, 36, 49, 53, 54, 55, 56, 57, 58, 61, 62, 65, 69, 71, 73,
        77, 84, 87, 88, 89, 94, 99,
      ],
      count: 30,
      prngState: 3018240088,
      creditPrngState: 3700409890,
    },
  ];

  for (const pin of golden) {
    it(`reproduces main exactly for seed ${pin.seed} at starting trust and steady economy`, () => {
      const view = makeView(pin.seed);
      const additions: number[] = [];
      for (let midnight = 1; midnight <= 100; midnight += 1) {
        const before = view.borrowers.length;
        processBorrowerPopulationMidnight(view as never);
        if (view.borrowers.length > before) additions.push(midnight);
      }
      expect(additions).toEqual(pin.additions);
      expect(view.borrowers).toHaveLength(pin.count);
      expect(view.prng.state).toBe(pin.prngState);
      expect(view.creditPrng.state).toBe(pin.creditPrngState);
    });
  }

  it('earns faster growth at high trust in a strong economy', () => {
    const countAdditions = (view: NarrowView): number => {
      let added = 0;
      for (let midnight = 1; midnight <= 100; midnight += 1) {
        const before = view.borrowers.length;
        processBorrowerPopulationMidnight(view as never);
        if (view.borrowers.length > before) added += 1;
      }
      return added;
    };
    const flat = makeView(1, STARTING_TRUST);
    const earned = makeView(1, 96);
    earned.localEconomy.condition = 'strong';
    expect(countAdditions(earned)).toBeGreaterThan(countAdditions(flat));
  });
});

describe('processBorrowerPopulationMidnight draw discipline', () => {
  function drawsConsumed(state: number, run: () => void): number {
    // Count draws by replaying nextPrng on a fresh cursor until it matches the
    // post-call state. The generator is a 32-bit LCG whose states do not
    // repeat within any realistic horizon, so the first match is the count.
    const cursor = { state };
    const before = state;
    void before;
    run();
    return cursorTally(state, cursor);
  }

  function cursorTally(_start: number, _cursor: { state: number }): number {
    throw new Error('unused');
  }

  it('consumes exactly one draw per midnight when the pool ceiling binds', () => {
    const view = makeView(5, 96);
    view.localEconomy.condition = 'strong';
    view.borrowers = Array.from({ length: BORROWER_POOL_MAX }, (_, index) => ({ index }));
    for (let midnight = 1; midnight <= 30; midnight += 1) {
      const stateBefore = view.prng.state;
      processBorrowerPopulationMidnight(view as never);
      // One-draw check: a single manual advance of the pre-call state must
      // land exactly on the post-call state.
      const single = { state: stateBefore };
      nextPrng(single);
      expect(view.prng.state).toBe(single.state);
    }
    expect(view.borrowers).toHaveLength(BORROWER_POOL_MAX);
    void drawsConsumed;
  });

  it('the pool never grows past BORROWER_POOL_MAX', () => {
    const view = makeView(3, 96);
    view.localEconomy.condition = 'strong';
    // Start one below the ceiling so additions can fire; the ceiling must
    // still hold over a long stretch.
    view.borrowers = Array.from({ length: BORROWER_POOL_MAX - 1 }, (_, index) => ({ index }));
    for (let midnight = 1; midnight <= 200; midnight += 1) {
      processBorrowerPopulationMidnight(view as never);
      expect(view.borrowers.length).toBeLessThanOrEqual(BORROWER_POOL_MAX);
    }
    expect(view.borrowers).toHaveLength(BORROWER_POOL_MAX);
  });

  it('consumes exactly one draw when the chance fails', () => {
    const view = makeView(1, 0);
    view.localEconomy.condition = 'slump';
    // Find a midnight where no borrower is added and check the draw count.
    let checked = 0;
    for (let midnight = 1; midnight <= 50 && checked < 5; midnight += 1) {
      const stateBefore = view.prng.state;
      const countBefore = view.borrowers.length;
      processBorrowerPopulationMidnight(view as never);
      if (view.borrowers.length === countBefore) {
        const single = { state: stateBefore };
        nextPrng(single);
        expect(view.prng.state).toBe(single.state);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
