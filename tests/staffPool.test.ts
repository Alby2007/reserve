import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createPrngState,
  createWorld,
  deserialise,
  drawStaffRarity,
  hashWorld,
  nextPrng,
  replay,
  serialise,
  staffWagePence,
  step,
  STAFF_CANDIDATE_EXPIRY_DAYS,
  STAFF_REFILL_AFTER_HIRE_DAYS,
  STAFF_NAMES,
  STAFF_REFILL_AFTER_PASS_DAYS,
  worldTimeAtTick,
  type Command,
  type StaffRole,
  type World,
} from '@reserve/sim';

function rejectionReason(world: World, command: unknown): string {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  expect(rejection).toBeDefined();
  return rejection?.type === 'command.rejected' ? rejection.reason : '';
}

function accept(world: World, command: Command): void {
  const events = applyCommand(world, command);
  expect(events.some((event) => event.type === 'command.accepted')).toBe(true);
}

function day(world: World): number {
  return worldTimeAtTick(world.tick).day;
}

function stepToDay(world: World, targetDay: number): void {
  while (day(world) < targetDay) step(world);
}

function candidates(
  world: World,
  role: StaffRole,
): NonNullable<World['staffPool']['slots'][StaffRole][number]['candidate']>[] {
  return world.staffPool.slots[role]
    .map((slot) => slot.candidate)
    .filter((candidate) => candidate !== null);
}

describe('staff candidate pool', () => {
  it('creates exactly three deterministic in-range candidates per role', () => {
    const world = createWorld({ seed: 42 });
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const role of ['teller', 'loan-officer'] as const) {
      expect(world.staffPool.slots[role]).toHaveLength(3);
      for (const slot of world.staffPool.slots[role]) {
        expect(slot.candidate).not.toBeNull();
        expect(slot.refillDay).toBeNull();
        const candidate = slot.candidate!;
        expect(candidate.role).toBe(role);
        expect(candidate.arrivedDay).toBe(1);
        expect(candidate.expiresDay).toBe(1 + STAFF_CANDIDATE_EXPIRY_DAYS);
        expect(Number.isSafeInteger(candidate.look)).toBe(true);
        expect(candidate.look).toBeGreaterThanOrEqual(0);
        expect(
          Object.values(candidate.ratings).every((rating) => rating >= 0 && rating <= 100),
        ).toBe(true);
        expect(candidate.dailyWagePence).toBe(
          staffWagePence(role, { rarity: candidate.rarity, ratings: candidate.ratings }),
        );
        ids.add(candidate.id);
        names.add(candidate.name);
      }
    }
    expect(ids.size).toBe(6);
    expect(names.size).toBe(6);
    expect(world.staffPool.nextCandidateNumber).toBe(7);
  });

  it('uses an expanded deterministic neutral name list without changing draw counts', () => {
    expect(STAFF_NAMES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(STAFF_NAMES).size).toBe(STAFF_NAMES.length);
    const first = createWorld({ seed: 42 });
    const second = createWorld({ seed: 42 });
    expect(first.staffPool.slots.teller.map((slot) => slot.candidate?.name)).toEqual(
      second.staffPool.slots.teller.map((slot) => slot.candidate?.name),
    );

    const candidate = first.staffPool.slots.teller[0]?.candidate;
    expect(candidate).not.toBeNull();
    const worldBefore = { ...first.prng };
    accept(first, { type: 'staff.hire', role: 'teller', candidateId: candidate!.id });
    expect(first.prng).toEqual(worldBefore);

    const refillCandidate = first.staffPool.slots.teller
      .map((slot) => slot.candidate)
      .find((entry) => entry !== null);
    if (refillCandidate !== null && refillCandidate !== undefined) {
      accept(first, { type: 'staff.pass', candidateId: refillCandidate.id });
      expect(first.prng).toEqual(worldBefore);
    }

    const legacy = createWorld({ seed: 42 });
    const expected = { ...legacy.prng };
    nextPrng(expected);
    accept(legacy, { type: 'staff.hire', role: 'teller' });
    expect(legacy.prng).toEqual(expected);
  });

  it('hires a candidate exactly, empties the slot, and refills only after the hire delay', () => {
    const world = createWorld({ seed: 7 });
    const candidate = candidates(world, 'teller')[0]!;
    accept(world, { type: 'staff.hire', role: 'teller', candidateId: candidate.id });
    const hired = world.branches[0].staff[0]!;
    expect(hired.name).toBe(candidate.name);
    expect(hired.look).toBe(candidate.look);
    expect(hired.rarity).toBe(candidate.rarity);
    expect(hired.ratings).toEqual(candidate.ratings);
    expect(hired.dailyWagePence).toBe(candidate.dailyWagePence);
    const slot = world.staffPool.slots.teller[0]!;
    expect(slot.candidate).toBeNull();
    expect(slot.refillDay).toBeGreaterThanOrEqual(1 + STAFF_REFILL_AFTER_HIRE_DAYS);
    expect(slot.refillDay).toBeLessThanOrEqual(1 + STAFF_REFILL_AFTER_HIRE_DAYS + 2);
    stepToDay(world, slot.refillDay! - 1);
    expect(slot.candidate).toBeNull();
    stepToDay(world, slot.refillDay!);
    expect(slot.candidate).not.toBeNull();
    expect(slot.candidate!.id).not.toBe(candidate.id);
  });

  it('rejects unknown, expired and double-argument candidate hires without mutation', () => {
    for (const command of [
      { type: 'staff.hire', role: 'teller', candidateId: 'candidate-999' },
      {
        type: 'staff.hire',
        role: 'teller',
        candidateId: 'candidate-1',
        profile: { rarity: 'common', ratings: { speed: 50, friendliness: 50 } },
      },
    ]) {
      const world = createWorld({ seed: 8 });
      const before = hashWorld(world);
      expect(rejectionReason(world, command)).not.toBe('');
      expect(hashWorld(world)).toBe(before);
    }
    const world = createWorld({ seed: 8 });
    const candidate = candidates(world, 'teller')[0]!;
    candidate.expiresDay = day(world);
    const before = hashWorld(world);
    expect(
      rejectionReason(world, { type: 'staff.hire', role: 'teller', candidateId: candidate.id }),
    ).toContain('expired');
    expect(hashWorld(world)).toBe(before);
  });

  it('passes candidates into a delayed refill and emits a pass event', () => {
    const world = createWorld({ seed: 9 });
    const candidate = candidates(world, 'loan-officer')[0]!;
    const events = applyCommand(world, { type: 'staff.pass', candidateId: candidate.id });
    expect(events.some((event) => event.type === 'staff.candidate-passed')).toBe(true);
    const slot = world.staffPool.slots['loan-officer'][0]!;
    expect(slot.candidate).toBeNull();
    expect(slot.refillDay).toBeGreaterThanOrEqual(1 + STAFF_REFILL_AFTER_PASS_DAYS);
    expect(slot.refillDay).toBeLessThanOrEqual(1 + STAFF_REFILL_AFTER_PASS_DAYS + 3);
    stepToDay(world, slot.refillDay! - 1);
    expect(slot.candidate).toBeNull();
    stepToDay(world, slot.refillDay!);
    expect(slot.candidate).not.toBeNull();
  });

  it('never allows instant cycling after passing every teller slot', () => {
    const world = createWorld({ seed: 10 });
    const seen = new Set<string>();
    const passVisible = (): void => {
      for (const candidate of [...candidates(world, 'teller')]) {
        seen.add(candidate.id);
        accept(world, { type: 'staff.pass', candidateId: candidate.id });
      }
    };
    passVisible();
    expect(candidates(world, 'teller')).toHaveLength(0);
    for (let targetDay = 2; targetDay <= 10; targetDay += 1) {
      stepToDay(world, targetDay);
      if (targetDay < 1 + STAFF_REFILL_AFTER_PASS_DAYS) {
        expect(candidates(world, 'teller')).toHaveLength(0);
      }
      passVisible();
      // Even with zero jitter and immediate passes, replacements can only
      // start a fresh three-slot cohort every three whole days.
      const maximumSeen = 3 * (1 + Math.floor((targetDay - 1) / STAFF_REFILL_AFTER_PASS_DAYS));
      expect(seen.size).toBeLessThanOrEqual(maximumSeen);
    }
  });

  it('expires ignored candidates after eight full days and refills after the expiry delay', () => {
    const world = createWorld({ seed: 11 });
    const candidate = candidates(world, 'teller')[0]!;
    stepToDay(world, candidate.expiresDay - 1);
    expect(world.staffPool.slots.teller[0]!.candidate?.id).toBe(candidate.id);
    const events = [];
    while (day(world) < candidate.expiresDay) events.push(...step(world));
    expect(events.some((event) => event.type === 'staff.candidate-left')).toBe(true);
    const slot = world.staffPool.slots.teller[0]!;
    expect(slot.candidate).toBeNull();
    expect(slot.refillDay).toBeGreaterThanOrEqual(candidate.expiresDay + 2);
    expect(slot.refillDay).toBeLessThanOrEqual(candidate.expiresDay + 4);
    const refillTarget = slot.refillDay!;
    stepToDay(world, refillTarget - 1);
    expect(slot.candidate).toBeNull();
    const refillEvents = [];
    while (day(world) < refillTarget) refillEvents.push(...step(world));
    expect(slot.candidate).not.toBeNull();
    expect(slot.candidate!.arrivedDay).toBe(refillTarget);
    expect(refillEvents.some((event) => event.type === 'staff.candidate-arrived')).toBe(true);
  });

  it('uses the new integer rarity/stat wage curve with exact common baselines', () => {
    expect(
      staffWagePence('teller', { rarity: 'common', ratings: { speed: 50, friendliness: 50 } }),
    ).toBe(8_000);
    expect(
      staffWagePence('loan-officer', {
        rarity: 'common',
        ratings: { accuracy: 50, speed: 50 },
      }),
    ).toBe(12_000);
    const common = staffWagePence('teller', {
      rarity: 'common',
      ratings: { speed: 50, friendliness: 50 },
    });
    const skilled = staffWagePence('teller', {
      rarity: 'skilled',
      ratings: { speed: 50, friendliness: 50 },
    });
    const rare = staffWagePence('teller', {
      rarity: 'rare',
      ratings: { speed: 70, friendliness: 70 },
    });
    expect(skilled).toBeGreaterThan(common);
    expect(rare).toBeGreaterThan(skilled);
    expect(Number.isInteger(rare)).toBe(true);
  });

  it('draws rarities near the placeholder 60/28/10/2 weights', () => {
    const prng = createPrngState(123);
    const counts = { common: 0, skilled: 0, rare: 0, legendary: 0 };
    for (let index = 0; index < 10_000; index += 1) counts[drawStaffRarity(prng)] += 1;
    expect(counts.common).toBeGreaterThan(5_700);
    expect(counts.common).toBeLessThan(6_300);
    expect(counts.skilled).toBeGreaterThan(2_550);
    expect(counts.skilled).toBeLessThan(3_050);
    expect(counts.rare).toBeGreaterThan(800);
    expect(counts.rare).toBeLessThan(1_200);
    expect(counts.legendary).toBeGreaterThan(80);
    expect(counts.legendary).toBeLessThan(320);
  });

  it('never disturbs legacy world state when only pool commands are used', () => {
    const untouched = createWorld({ seed: 21 });
    const passed = createWorld({ seed: 21 });
    for (const candidate of [
      ...candidates(passed, 'teller'),
      ...candidates(passed, 'loan-officer'),
    ]) {
      accept(passed, { type: 'staff.pass', candidateId: candidate.id });
    }
    for (let index = 0; index < 100; index += 1) {
      step(untouched);
      step(passed);
    }
    const strip = ({ staffPool: _staffPool, ...rest }: World): unknown => rest;
    expect(strip(passed)).toEqual(strip(untouched));
  });

  it('round-trips saves mid-delay and replays pool commands deterministically', () => {
    const probe = createWorld({ seed: 33 });
    const tellerId = candidates(probe, 'teller')[0]!.id;
    const officerId = candidates(probe, 'loan-officer')[0]!.id;
    const commands = [
      {
        tick: 0,
        command: { type: 'staff.hire', role: 'teller', candidateId: tellerId } as Command,
      },
      { tick: 0, command: { type: 'staff.pass', candidateId: officerId } as Command },
    ];
    const first = replay({ seed: 33 }, commands, 100);
    const second = replay({ seed: 33 }, commands, 100);
    expect(first.hash).toBe(second.hash);
    const restored = deserialise(serialise(first.world));
    expect(hashWorld(restored)).toBe(hashWorld(first.world));
    for (let index = 0; index < 100; index += 1) {
      step(first.world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(first.world));
  });

  it('rejects malformed pool state in saves', () => {
    const world = createWorld({ seed: 44 });
    const malformed = JSON.parse(serialise(world)) as {
      world: { staffPool: { slots: { teller: unknown[] } } };
    };
    malformed.world.staffPool.slots.teller = malformed.world.staffPool.slots.teller.slice(0, 2);
    expect(() => deserialise(JSON.stringify(malformed))).toThrow('Invalid save');
  });
});
