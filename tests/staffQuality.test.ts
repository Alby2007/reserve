import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createPrngState,
  createWorld,
  deserialise,
  drawAssessment,
  drawStaffProfile,
  drawStaffRarity,
  hashWorld,
  LOAN_INTERVIEW_SPAN_TICKS,
  LOAN_MIN_INTERVIEW_TICKS,
  nextPrng,
  replay,
  scalePatienceTicks,
  scaleStaffDurationTicks,
  serialise,
  staffWagePence,
  step,
  CUSTOMER_MIN_SERVICE_TICKS,
  CUSTOMER_SERVICE_SPAN_TICKS,
  type Command,
  type LoanRisk,
  type World,
} from '@reserve/sim';
import { testPerson } from './helpers/people.js';

function legacyAssessment(draw: number, truth: LoanRisk): LoanRisk {
  if (truth === 'medium') {
    if (draw < 0.2) return 'low';
    if (draw < 0.8) return 'medium';
    return 'high';
  }
  if (draw < 0.6) return truth;
  if (draw < 0.9) return 'medium';
  return truth === 'low' ? 'high' : 'low';
}

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function rejectionReason(world: World, command: unknown): string {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  expect(rejection).toBeDefined();
  return rejection?.type === 'command.rejected' ? rejection.reason : '';
}

describe('staff quality rating-50 identity', () => {
  it('reproduces the legacy assessment sequence exactly at accuracy 50', () => {
    const expected: Record<LoanRisk, LoanRisk[]> = {
      low: [
        'low',
        'low',
        'medium',
        'medium',
        'medium',
        'low',
        'medium',
        'medium',
        'low',
        'low',
        'low',
        'low',
      ],
      medium: [
        'low',
        'medium',
        'medium',
        'medium',
        'medium',
        'medium',
        'high',
        'medium',
        'medium',
        'medium',
        'low',
        'medium',
      ],
      high: [
        'high',
        'high',
        'medium',
        'medium',
        'medium',
        'high',
        'medium',
        'medium',
        'high',
        'high',
        'high',
        'high',
      ],
    };
    for (const truth of ['low', 'medium', 'high'] as const) {
      const pinned = createPrngState(1234);
      expect(Array.from({ length: 12 }, () => drawAssessment(pinned, truth, 50))).toEqual(
        expected[truth],
      );
      const prng = createPrngState(998);
      for (let index = 0; index < 1_000; index += 1) {
        const before = prng.state;
        const legacyInput = nextPrng({ state: before });
        expect(drawAssessment(prng, truth, 50)).toBe(legacyAssessment(legacyInput, truth));
      }
    }
  });

  it('leaves interview and service duration draws byte-identical at speed 50', () => {
    const prng = createPrngState(77);
    const loanBases: number[] = [];
    const serviceBases: number[] = [];
    for (let index = 0; index < 500; index += 1) {
      loanBases.push(
        LOAN_MIN_INTERVIEW_TICKS + Math.floor(nextPrng(prng) * LOAN_INTERVIEW_SPAN_TICKS),
      );
      serviceBases.push(
        CUSTOMER_MIN_SERVICE_TICKS + Math.floor(nextPrng(prng) * CUSTOMER_SERVICE_SPAN_TICKS),
      );
    }
    expect(loanBases.slice(0, 8)).toEqual([39, 27, 27, 31, 34, 23, 25, 23]);
    expect(serviceBases.slice(0, 8)).toEqual([7, 8, 10, 5, 7, 10, 7, 7]);
    for (const base of [...loanBases, ...serviceBases]) {
      expect(scaleStaffDurationTicks(base, 50)).toBe(base);
    }
    expect(scaleStaffDurationTicks(20, 0)).toBe(28);
    expect(scaleStaffDurationTicks(20, 50)).toBe(20);
    expect(scaleStaffDurationTicks(20, 100)).toBe(12);
    const mean = (rating: number): number =>
      loanBases.reduce((total, base) => total + scaleStaffDurationTicks(base, rating), 0) /
      loanBases.length;
    expect(mean(90)).toBeLessThan(mean(50));
    expect(mean(50)).toBeLessThan(mean(10));
  });

  it('leaves patience unchanged at friendliness 50 and scales monotonically', () => {
    for (const base of Array.from({ length: 16 }, (_, index) => 15 + index)) {
      expect(scalePatienceTicks(base, 50)).toBe(base);
    }
    expect(scalePatienceTicks(20, 0)).toBe(16);
    expect(scalePatienceTicks(20, 50)).toBe(20);
    expect(scalePatienceTicks(20, 100)).toBe(26);
    const budgets = Array.from({ length: 1_000 }, (_, index) => 15 + (index % 16));
    const mean = (rating: number): number =>
      budgets.reduce((total, base) => total + scalePatienceTicks(base, rating), 0) / budgets.length;
    expect(mean(90)).toBeGreaterThan(mean(50));
    expect(mean(50)).toBeGreaterThan(mean(10));
  });
});

describe('staff quality monotonicity', () => {
  it('higher accuracy raises the correct-assessment rate over many draws', () => {
    const correctRate = (truth: LoanRisk, accuracy: number): number => {
      const prng = createPrngState(4400);
      let correct = 0;
      const draws = 20_000;
      for (let index = 0; index < draws; index += 1) {
        if (drawAssessment(prng, truth, accuracy) === truth) correct += 1;
      }
      return correct / draws;
    };
    for (const truth of ['low', 'medium', 'high'] as const) {
      const low = correctRate(truth, 10);
      const baseline = correctRate(truth, 50);
      const high = correctRate(truth, 90);
      expect(baseline).toBeGreaterThan(low);
      expect(high).toBeGreaterThan(baseline);
      expect(baseline).toBeGreaterThan(0.58);
      expect(baseline).toBeLessThan(0.62);
    }
  });

  it('higher friendliness produces fewer teller-queue give-ups in integration', () => {
    function bankWithTeller(seed: number, friendliness: number): World {
      const world = createWorld({ seed });
      send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
      send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
      send(world, { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 });
      send(world, { type: 'build.door', x: 4, y: 7 });
      send(world, { type: 'build.vault-door', x: 7, y: 4 });
      send(world, { type: 'build.door', x: 16, y: 5 });
      send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
      send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
      send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
      send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
      send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
      send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' });
      send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' });
      send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
      send(world, { type: 'room.assign', x: 16, y: 3, roomType: 'office' });
      send(world, {
        type: 'staff.hire',
        role: 'teller',
        profile: { rarity: 'common', ratings: { speed: 50, friendliness } },
      });
      send(world, { type: 'savings.set-account-limit', limit: 100 });
      send(world, { type: 'branch.open' });
      for (let index = 0; index < 28; index += 1) {
        world.town.pendingVisits.push({
          kind: 'joiner',
          product: 'savings',
          accountId: null,
          person: testPerson(),
          minute: 9 * 60,
        });
      }
      return world;
    }

    let lowGiveUps = 0;
    let highGiveUps = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const [friendliness, total] of [
        [10, 'low'],
        [90, 'high'],
      ] as const) {
        const world = bankWithTeller(seed, friendliness);
        while (world.tick < 959) step(world);
        if (total === 'low') lowGiveUps += world.customerFiguresToday.gaveUp;
        else highGiveUps += world.customerFiguresToday.gaveUp;
      }
    }
    expect(highGiveUps).toBeLessThan(lowGiveUps);
  });
});

describe('staff profile generation and wages', () => {
  it('generates in-range conserved profiles inside overlapping rarity bands deterministically', () => {
    const bands = {
      common: [25, 60],
      skilled: [45, 75],
      rare: [65, 90],
      legendary: [85, 100],
    } as const;
    const meansByRarity = new Map<string, Set<number>>();
    for (const rarity of Object.keys(bands) as Array<keyof typeof bands>) {
      const means = new Set<number>();
      for (let seed = 1; seed <= 300; seed += 1) {
        const first = drawStaffProfile(createPrngState(seed), 'loan-officer', rarity);
        const second = drawStaffProfile(createPrngState(seed), 'loan-officer', rarity);
        expect(first).toEqual(second);
        if (!('accuracy' in first.ratings)) throw new Error('expected officer ratings');
        const values = [first.ratings.accuracy, first.ratings.speed];
        for (const value of values) {
          expect(Number.isSafeInteger(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(100);
        }
        const mean = (values[0]! + values[1]!) / 2;
        expect(Number.isSafeInteger(mean)).toBe(true);
        expect(mean).toBeGreaterThanOrEqual(bands[rarity][0]);
        expect(mean).toBeLessThanOrEqual(bands[rarity][1]);
        means.add(mean);
      }
      meansByRarity.set(rarity, means);
    }
    for (const [lower, upper] of [
      ['common', 'skilled'],
      ['skilled', 'rare'],
      ['rare', 'legendary'],
    ] as const) {
      const overlap = [...(meansByRarity.get(lower) ?? [])].filter((mean) =>
        (meansByRarity.get(upper) ?? new Set()).has(mean),
      );
      expect(overlap.length).toBeGreaterThan(0);
    }
  });

  it('draws rarity deterministically with common dominant and legendary rare', () => {
    const counts = { common: 0, skilled: 0, rare: 0, legendary: 0 };
    const prng = createPrngState(919);
    for (let index = 0; index < 20_000; index += 1) counts[drawStaffRarity(prng)] += 1;
    expect(counts.common).toBeGreaterThan(counts.skilled);
    expect(counts.skilled).toBeGreaterThan(counts.rare);
    expect(counts.rare).toBeGreaterThan(counts.legendary);
    expect(counts.legendary).toBeGreaterThan(0);
    expect(drawStaffRarity(createPrngState(12))).toBe(drawStaffRarity(createPrngState(12)));
  });

  it('keeps baseline wages exactly £80 and £120 and prices a provisional profile', () => {
    const tellerBaseline = { rarity: 'common', ratings: { speed: 50, friendliness: 50 } } as const;
    const officerBaseline = { rarity: 'common', ratings: { accuracy: 50, speed: 50 } } as const;
    expect(staffWagePence('teller', tellerBaseline)).toBe(8_000);
    expect(staffWagePence('loan-officer', officerBaseline)).toBe(12_000);
    expect(
      staffWagePence('loan-officer', {
        rarity: 'rare',
        ratings: { accuracy: 90, speed: 50 },
      }),
    ).toBe(14_400);
  });
});

describe('staff.hire profile validation and persistence', () => {
  it('rejects invalid profiles and wrong role stats without mutating the world', () => {
    const invalid = [
      { rarity: 'common', ratings: { speed: 101, friendliness: 50 } },
      { rarity: 'common', ratings: { speed: 50.5, friendliness: 50 } },
      { rarity: 'mythic', ratings: { speed: 50, friendliness: 50 } },
      { rarity: 'common', ratings: { accuracy: 50, speed: 50 } },
      { rarity: 'common', ratings: { speed: 50 } },
    ];
    for (const profile of invalid) {
      const world = createWorld({ seed: 5 });
      const before = hashWorld(world);
      expect(rejectionReason(world, { type: 'staff.hire', role: 'teller', profile })).not.toBe('');
      expect(hashWorld(world)).toBe(before);
    }
    const officerWorld = createWorld({ seed: 5 });
    expect(
      rejectionReason(officerWorld, {
        type: 'staff.hire',
        role: 'loan-officer',
        profile: { rarity: 'common', ratings: { speed: 50, friendliness: 50 } },
      }),
    ).toContain('accuracy and speed');
  });

  it('hires baseline and explicit profiles with the wage fixed at hire', () => {
    const world = createWorld({ seed: 5 });
    send(world, { type: 'staff.hire', role: 'teller' });
    send(world, {
      type: 'staff.hire',
      role: 'loan-officer',
      profile: { rarity: 'rare', ratings: { accuracy: 90, speed: 50 } },
    });
    const [teller, officer] = world.branches[0].staff;
    expect(teller?.rarity).toBe('common');
    expect(teller?.ratings).toEqual({ speed: 50, friendliness: 50 });
    expect(teller?.dailyWagePence).toBe(8_000);
    expect(officer?.rarity).toBe('rare');
    expect(officer?.ratings).toEqual({ accuracy: 90, speed: 50 });
    expect(officer?.dailyWagePence).toBe(14_400);
  });

  it('pays the stored hire wage rather than recalculating it', () => {
    const world = createWorld({ seed: 5 });
    send(world, {
      type: 'staff.hire',
      role: 'loan-officer',
      profile: { rarity: 'rare', ratings: { accuracy: 90, speed: 50 } },
    });
    while (world.tick < 31) step(world);
    expect(world.ledger.balances[ACCOUNT_IDS.wages]).toBe(14_400);
  });

  it('save/load and replay round-trip non-baseline staff deterministically', () => {
    const commands = [
      {
        tick: 0,
        command: {
          type: 'staff.hire',
          role: 'teller',
          profile: { rarity: 'skilled', ratings: { speed: 70, friendliness: 60 } },
        } as Command,
      },
      {
        tick: 0,
        command: {
          type: 'staff.hire',
          role: 'loan-officer',
          profile: { rarity: 'legendary', ratings: { accuracy: 92, speed: 88 } },
        } as Command,
      },
    ];
    const first = replay({ seed: 24 }, commands, 100);
    const second = replay({ seed: 24 }, commands, 100);
    expect(first.hash).toBe(second.hash);
    const restored = deserialise(serialise(first.world));
    expect(hashWorld(restored)).toBe(hashWorld(first.world));
    for (let index = 0; index < 100; index += 1) {
      step(first.world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(first.world));
  });
});
