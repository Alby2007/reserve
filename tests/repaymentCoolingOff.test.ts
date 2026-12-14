import { describe, expect, it } from 'vitest';

import {
  BORROWER_DEFAULTER_COOLING_OFF_DAYS,
  clampRepaymentCoolingOffDays,
  createWorld,
  deserialise,
  hasDefaultedWith,
  noteLoanDefaulted,
  noteLoanRepaid,
  hashWorld,
  replay,
  repaymentCoolingOffDays,
  serialise,
  worldTimeAtTick,
  step,
  type Command,
  type LocalEconomyCondition,
} from '@reserve/sim';
import { paceBankCommands, send } from '../scripts/paceBank.ts';

const CONDITIONS: readonly LocalEconomyCondition[] = ['strong', 'steady', 'soft', 'slump'];

// Exact day counts for the calibrated integer-percent factors (loyal 43,
// ordinary/impatient 59, bargain/worrier 78; relationship 100/90/80; economy
// 85/100/115/140), rounded once at the end.
const TABLE = [
  { personality: 'loyal', repaidCount: 1, strong: 33, steady: 39, soft: 45, slump: 54 },
  { personality: 'loyal', repaidCount: 2, strong: 30, steady: 35, soft: 40, slump: 49 },
  { personality: 'loyal', repaidCount: 3, strong: 26, steady: 31, soft: 36, slump: 43 },
  { personality: 'ordinary', repaidCount: 1, strong: 45, steady: 53, soft: 61, slump: 74 },
  { personality: 'ordinary', repaidCount: 2, strong: 41, steady: 48, soft: 55, slump: 67 },
  { personality: 'ordinary', repaidCount: 3, strong: 36, steady: 42, soft: 49, slump: 59 },
  { personality: 'impatient', repaidCount: 1, strong: 45, steady: 53, soft: 61, slump: 74 },
  { personality: 'impatient', repaidCount: 2, strong: 41, steady: 48, soft: 55, slump: 67 },
  { personality: 'impatient', repaidCount: 3, strong: 36, steady: 42, soft: 49, slump: 59 },
  { personality: 'bargain', repaidCount: 1, strong: 60, steady: 70, soft: 81, slump: 98 },
  { personality: 'bargain', repaidCount: 2, strong: 54, steady: 63, soft: 73, slump: 88 },
  { personality: 'bargain', repaidCount: 3, strong: 48, steady: 56, soft: 65, slump: 79 },
  { personality: 'worrier', repaidCount: 1, strong: 60, steady: 70, soft: 81, slump: 98 },
  { personality: 'worrier', repaidCount: 2, strong: 54, steady: 63, soft: 73, slump: 88 },
  { personality: 'worrier', repaidCount: 3, strong: 48, steady: 56, soft: 65, slump: 79 },
] as const;

describe('repaymentCoolingOffDays', () => {
  it('matches the exact day count for every personality x repaid count x condition', () => {
    for (const row of TABLE) {
      for (const condition of CONDITIONS) {
        expect(
          repaymentCoolingOffDays(row.personality, row.repaidCount, condition),
          `${row.personality} repaid ${row.repaidCount} at ${condition}`,
        ).toBe(row[condition]);
      }
    }
  });

  it('treats 3 and more repaid outcomes identically', () => {
    for (const condition of CONDITIONS) {
      expect(repaymentCoolingOffDays('ordinary', 3, condition)).toBe(
        repaymentCoolingOffDays('ordinary', 7, condition),
      );
    }
  });

  it('clamps at both ends', () => {
    // With the calibrated table no real combination reaches either bound (the
    // reachable range is 26-98), so the defensive clamp is pinned directly.
    expect(clampRepaymentCoolingOffDays(20)).toBe(21);
    expect(clampRepaymentCoolingOffDays(0)).toBe(21);
    expect(clampRepaymentCoolingOffDays(121)).toBe(120);
    expect(clampRepaymentCoolingOffDays(1_000)).toBe(120);
    expect(clampRepaymentCoolingOffDays(55)).toBe(55);
  });

  it('reads the economy condition on the repayment day, not later', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    while (world.tick <= 960) step(world);
    world.localEconomy.condition = 'slump';
    noteLoanRepaid(world, borrower.id);
    const day = worldTimeAtTick(world.tick).day;
    const expected = day + repaymentCoolingOffDays(borrower.person.personality, 1, 'slump');
    expect(borrower.coolingUntilDay).toBe(expected);
    // Moving the economy on afterwards must not retroactively change it.
    world.localEconomy.condition = 'strong';
    expect(borrower.coolingUntilDay).toBe(expected);
    expect(borrower.coolingUntilDay).not.toBe(
      day + repaymentCoolingOffDays(borrower.person.personality, 1, 'strong'),
    );
  });

  it('counts the just-recorded repayment in the relationship factor', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    while (world.tick <= 960) step(world);
    world.localEconomy.condition = 'steady';
    noteLoanRepaid(world, borrower.id);
    const day = worldTimeAtTick(world.tick).day;
    expect(borrower.coolingUntilDay).toBe(
      day + repaymentCoolingOffDays(borrower.person.personality, 1, 'steady'),
    );
    // A second repayment on the same day uses the 2-repaid factor.
    noteLoanRepaid(world, borrower.id);
    expect(borrower.coolingUntilDay).toBe(
      day + repaymentCoolingOffDays(borrower.person.personality, 2, 'steady'),
    );
    noteLoanRepaid(world, borrower.id);
    expect(borrower.coolingUntilDay).toBe(
      day + repaymentCoolingOffDays(borrower.person.personality, 3, 'steady'),
    );
  });

  it('makes no PRNG draws: the state after a repayment is untouched', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    while (world.tick <= 960) step(world);
    const before = { ...world.prng };
    noteLoanRepaid(world, borrower.id);
    expect(world.prng).toEqual(before);
  });

  it('defaulters keep 730 days of cooling-off and lender-tagged strictness memory', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    while (world.tick <= 960) step(world);
    noteLoanDefaulted(world, borrower.id);
    const day = worldTimeAtTick(world.tick).day;
    expect(borrower.coolingUntilDay).toBe(day + BORROWER_DEFAULTER_COOLING_OFF_DAYS);
    expect(hasDefaultedWith(borrower, 'you')).toBe(true);
    expect(hasDefaultedWith(borrower, 'castlegate')).toBe(false);
    expect(borrower.creditOutcomes).toContainEqual({ day, outcome: 'defaulted', lender: 'you' });
  });

  it('serialises the cooling-off bit-identically', () => {
    const world = createWorld({ seed: 11 });
    for (let tick = 0; tick < 2000; tick += 1) step(world);
    const borrower = world.town.residents[3];
    if (borrower === undefined) throw new Error('pool empty');
    noteLoanRepaid(world, borrower.id);
    const restored = deserialise(serialise(world));
    expect(restored.town.residents).toEqual(world.town.residents);
  });

  it('a replay containing repaid loans verifies to the same hash', () => {
    const config = { seed: 7 };
    const world = createWorld(config);
    // The measurement harness's working bank: pace layout, one loan officer,
    // banded rates, strict lending — a setup proven to approve and repay loans.
    const setup: Command[] = [
      ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
      { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
      { type: 'service.set', service: 'current', enabled: true },
      { type: 'service.set', service: 'personal-loans', enabled: true },
      { type: 'loans.set-band-rate', band: 'high', rateBps: 1000 },
      { type: 'loans.set-band-rate', band: 'medium', rateBps: 800 },
      { type: 'loans.set-band-rate', band: 'low', rateBps: 700 },
      { type: 'loans.set-strictness', strictness: 'loose' },
    ];
    const commandLog: { tick: number; command: Command }[] = [];
    for (const command of setup) {
      send(world, command);
      commandLog.push({ tick: 0, command });
    }
    // Step until at least one loan has been repaid (plus a margin), then verify.
    let repaidSeen = 0;
    const maxTicks = 960 * 150;
    while (world.tick < maxTicks && repaidSeen === 0) {
      step(world);
      repaidSeen = world.town.residents.reduce(
        (total, borrower) =>
          total + borrower.creditOutcomes.filter((entry) => entry.outcome === 'repaid').length,
        0,
      );
    }
    expect(repaidSeen).toBeGreaterThan(0);
    for (let index = 0; index < 2000; index += 1) step(world);
    const finalTick = world.tick;
    const result = replay(config, commandLog, finalTick);
    expect(result.hash).toBe(hashWorld(world));
  }, 90_000);

  it('mean first-return cooling-off over a fresh register is about 55 days', () => {
    // Fresh register, steady economy, relationship factor 1.0 (first return).
    let total = 0;
    let count = 0;
    const world = createWorld({ seed: 5 });
    for (const resident of world.town.residents) {
      total += repaymentCoolingOffDays(resident.person.personality, 1, 'steady');
      count += 1;
    }
    expect(count).toBe(2_000);
    const mean = total / count;
    expect(mean).toBeGreaterThanOrEqual(55 * 0.95);
    expect(mean).toBeLessThanOrEqual(55 * 1.05);
  });
});
