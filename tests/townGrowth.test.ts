import { describe, expect, it } from 'vitest';

import {
  BORROWER_DAILY_REFRESH_CHANCE,
  BORROWER_POOL_MAX,
  BORROWER_REFRESH_CHANCE_CAP,
  borrowFlagGrowthChance,
  createPrngState,
  nextPrng,
  processBorrowFlagMidnight,
  STARTING_TRUST,
  type LocalEconomyCondition,
  type Resident,
} from '@reserve/sim';

function makeResident(index: number, flagged: boolean): Resident {
  return {
    id: `resident-${index + 1}`,
    person: {
      name: `Person ${index + 1}`,
      personality: 'ordinary',
      livelihood: 'trades-and-works',
    },
    rateThresholdBps: 700,
    creditworthiness: 'medium',
    means: 0.5,
    wouldEverBorrow: flagged,
    bank: 'castlegate',
    assessments: [],
    creditOutcomes: [],
    coolingUntilDay: null,
    lastLoanSetback: null,
  };
}

interface NarrowView {
  prng: ReturnType<typeof createPrngState>;
  town: { residents: Resident[]; trust: number };
  localEconomy: { condition: LocalEconomyCondition };
}

function makeView(seed: number, trust = STARTING_TRUST, residentCount = 2_000): NarrowView {
  return {
    prng: createPrngState(seed),
    town: {
      trust,
      residents: Array.from({ length: residentCount }, (_, index) => makeResident(index, false)),
    },
    localEconomy: { condition: 'steady' },
  };
}

describe('borrowFlagGrowthChance', () => {
  it('is exactly the base rate at the starting trust in a steady economy', () => {
    // Exactness matters: the retired pool grew at the flat 0.3 while trust
    // stood at its starting value, and the flag inherits that calibration.
    expect(borrowFlagGrowthChance(STARTING_TRUST, 'steady')).toBe(BORROWER_DAILY_REFRESH_CHANCE);
    expect(borrowFlagGrowthChance(STARTING_TRUST, 'steady')).toBe(0.3);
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
      expect(borrowFlagGrowthChance(trust, condition)).toBeCloseTo(expected, 10);
    }
  });

  it('never exceeds the hard cap however high trust climbs', () => {
    expect(borrowFlagGrowthChance(200, 'strong')).toBe(BORROWER_REFRESH_CHANCE_CAP);
    expect(borrowFlagGrowthChance(10_000, 'strong')).toBe(BORROWER_REFRESH_CHANCE_CAP);
  });

  it('stays non-negative at zero trust in a slump', () => {
    expect(borrowFlagGrowthChance(0, 'slump')).toBeGreaterThanOrEqual(0);
  });
});

describe('processBorrowFlagMidnight', () => {
  function flagCount(view: NarrowView): number {
    return view.town.residents.filter((resident) => resident.wouldEverBorrow).length;
  }

  it('grows the flag count at roughly the retired pool rate', () => {
    // 0.3 per midnight over 100 midnights is 30 in expectation — the retired
    // pool's own growth pace, now fed by non-borrowers gaining the flag.
    const view = makeView(1);
    for (let midnight = 1; midnight <= 100; midnight += 1) {
      processBorrowFlagMidnight(view);
    }
    const count = flagCount(view);
    expect(count).toBeGreaterThan(15);
    expect(count).toBeLessThan(45);
  });

  it('flags only existing residents — nobody is invented', () => {
    const view = makeView(2);
    const ids = new Set(view.town.residents.map((resident) => resident.id));
    for (let midnight = 1; midnight <= 50; midnight += 1) {
      processBorrowFlagMidnight(view);
    }
    expect(view.town.residents).toHaveLength(2_000);
    for (const resident of view.town.residents) {
      expect(ids.has(resident.id)).toBe(true);
    }
    expect(flagCount(view)).toBeGreaterThan(0);
  });

  it('consumes exactly one draw per midnight when the ceiling binds', () => {
    const view = makeView(5, 96);
    view.localEconomy.condition = 'strong';
    for (let index = 0; index < BORROWER_POOL_MAX; index += 1) {
      const resident = view.town.residents[index];
      if (resident !== undefined) resident.wouldEverBorrow = true;
    }
    for (let midnight = 1; midnight <= 30; midnight += 1) {
      const stateBefore = view.prng.state;
      processBorrowFlagMidnight(view);
      // One-draw check: a single manual advance of the pre-call state must
      // land exactly on the post-call state.
      const single = { state: stateBefore };
      nextPrng(single);
      expect(view.prng.state).toBe(single.state);
    }
    expect(flagCount(view)).toBe(BORROWER_POOL_MAX);
  });

  it('the flag count never grows past BORROWER_POOL_MAX', () => {
    const view = makeView(3, 96);
    view.localEconomy.condition = 'strong';
    // Start one below the ceiling so additions can fire; the ceiling must
    // still hold over a long stretch.
    for (let index = 0; index < BORROWER_POOL_MAX - 1; index += 1) {
      const resident = view.town.residents[index];
      if (resident !== undefined) resident.wouldEverBorrow = true;
    }
    for (let midnight = 1; midnight <= 200; midnight += 1) {
      processBorrowFlagMidnight(view);
      expect(flagCount(view)).toBeLessThanOrEqual(BORROWER_POOL_MAX);
    }
    expect(flagCount(view)).toBe(BORROWER_POOL_MAX);
  });

  it('consumes exactly one draw when the chance fails', () => {
    const view = makeView(1, 0);
    view.localEconomy.condition = 'slump';
    let checked = 0;
    for (let midnight = 1; midnight <= 50 && checked < 5; midnight += 1) {
      const stateBefore = view.prng.state;
      const countBefore = flagCount(view);
      processBorrowFlagMidnight(view);
      if (flagCount(view) === countBefore) {
        const single = { state: stateBefore };
        nextPrng(single);
        expect(view.prng.state).toBe(single.state);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('consumes exactly two draws when someone gains the flag: the chance and the pick', () => {
    const view = makeView(4);
    let checked = 0;
    for (let midnight = 1; midnight <= 80 && checked < 5; midnight += 1) {
      const stateBefore = view.prng.state;
      const countBefore = flagCount(view);
      processBorrowFlagMidnight(view);
      if (flagCount(view) === countBefore + 1) {
        const double = { state: stateBefore };
        nextPrng(double);
        nextPrng(double);
        expect(view.prng.state).toBe(double.state);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('earns faster growth at high trust in a strong economy', () => {
    const countAdditions = (view: NarrowView): number => {
      let added = 0;
      for (let midnight = 1; midnight <= 100; midnight += 1) {
        const before = flagCount(view);
        processBorrowFlagMidnight(view);
        if (flagCount(view) > before) added += 1;
      }
      return added;
    };
    const flat = makeView(1, STARTING_TRUST);
    const earned = makeView(1, 96);
    earned.localEconomy.condition = 'strong';
    expect(countAdditions(earned)).toBeGreaterThan(countAdditions(flat));
  });

  it('the weighted pick favours the borrowing personalities', () => {
    // Bargain-hunters outweigh worriers in the pick weights, so over many
    // flaggings the bargain share of the flagged should exceed the worrier
    // share. Statistical, but 200 midnights at 0.3 a night is ~60 picks per
    // seed and five seeds make inversion implausible.
    let bargain = 0;
    let worrier = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const view = makeView(seed);
      // Even split of personalities across the synthetic town.
      const personalities = ['ordinary', 'loyal', 'bargain', 'impatient', 'worrier'] as const;
      view.town.residents.forEach((resident, index) => {
        resident.person.personality = personalities[index % 5] ?? 'ordinary';
      });
      for (let midnight = 1; midnight <= 200; midnight += 1) {
        processBorrowFlagMidnight(view);
      }
      for (const resident of view.town.residents) {
        if (!resident.wouldEverBorrow) continue;
        if (resident.person.personality === 'bargain') bargain += 1;
        if (resident.person.personality === 'worrier') worrier += 1;
      }
    }
    expect(bargain).toBeGreaterThan(0);
    expect(bargain).toBeGreaterThan(worrier);
  });
});
