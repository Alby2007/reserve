import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  getRegulatorStatus,
  getYourMoneyBalance,
  postTransaction,
  serialise,
  step,
  toMoney,
  vaultCashAccountId,
  worldTimeAtTick,
  type ActiveLoan,
  type SimEvent,
  type World,
} from '@reserve/sim';

function loanFixture(amount: number): ActiveLoan {
  return {
    id: 'loan-1',
    amount: toMoney(amount),
    outstanding: toMoney(amount),
    rateBps: 0,
    termDays: 1_000_000,
    assessment: 'medium',
    approvedDay: 1,
    interestRemainder: 0,
    stressValue: 1,
    troubleDayOfTerm: 999,
    baseDefaultChance: 0,
    recoveryMeans: 0,
    recoveryNoise: 0,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: null,
    pricingBand: 'medium',
  };
}

function post(world: World, entries: Array<{ accountId: string; amount: number }>): void {
  const result = postTransaction(
    world.ledger,
    world.tick,
    'Regulator test adjustment',
    entries.map((entry) => ({ ...entry, amount: toMoney(entry.amount) })),
  );
  expect(result.ok).toBe(true);
}

function setOwnMoney(world: World, targetPence: number): void {
  const difference = targetPence - getYourMoneyBalance(world);
  if (difference === 0) return;
  if (difference > 0) {
    post(world, [
      { accountId: vaultCashAccountId(world.branches[0]), amount: difference },
      { accountId: ACCOUNT_IDS.shareCapital, amount: -difference },
    ]);
  } else {
    post(world, [
      { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: -difference },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: difference },
    ]);
  }
  expect(getYourMoneyBalance(world)).toBe(targetPence);
}

function worldWithLoan(ownMoneyPence: number, loanPence: number): World {
  const world = createWorld({ seed: 301, startingCash: loanPence });
  const loan = loanFixture(loanPence);
  if (loanPence > 0) {
    world.loans.push(loan);
    post(world, [
      { accountId: ACCOUNT_IDS.loans, amount: loanPence },
      { accountId: ACCOUNT_IDS.reserves, amount: -loanPence },
    ]);
  }
  setOwnMoney(world, ownMoneyPence);
  world.regulator.hasTakenDeposit = true;
  return world;
}

function midnightStep(world: World): SimEvent[] {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  const ticksToMidnight = minute === 0 ? 1440 : 1440 - minute;
  world.tick += ticksToMidnight - 1;
  return step(world);
}

function stepMidnightOnDay(world: World, day: number): SimEvent[] {
  // Tick zero is 08:00 on day 1; place the fixture one minute before the chosen midnight.
  world.tick = (day - 1) * 1440 - 481;
  const events = midnightStep(world);
  expect(worldTimeAtTick(world.tick).day).toBe(day);
  return events;
}

function liftFirstNotice(world: World): void {
  expect(eventsOfType(stepMidnightOnDay(world, 2), 'regulator.notice-served')).toHaveLength(1);
  setOwnMoney(world, 12_000);
  stepMidnightOnDay(world, 3);
  stepMidnightOnDay(world, 4);
  const lifted = stepMidnightOnDay(world, 5);
  expect(eventsOfType(lifted, 'regulator.notice-lifted')).toHaveLength(1);
  expect(world.regulator.lastLiftedDay).toBe(5);
}

function eventsOfType(events: SimEvent[], type: SimEvent['type']): SimEvent[] {
  return events.filter((event) => event.type === type);
}

describe('regulator', () => {
  it('does nothing before the first deposit, then keeps checking after the latch', () => {
    const world = worldWithLoan(-1, 0);
    world.regulator.hasTakenDeposit = false;

    expect(eventsOfType(midnightStep(world), 'regulator.notice-served')).toHaveLength(0);
    expect(world.regulator.state).toBe('healthy');

    world.regulator.hasTakenDeposit = true;
    const events = midnightStep(world);
    expect(eventsOfType(events, 'regulator.notice-served')).toHaveLength(1);
    expect(world.regulator.state).toBe('under-notice');
  });

  it('uses the zero-loans rule: non-negative own money is healthy and negative own money is noticed', () => {
    const healthyWorld = worldWithLoan(0, 0);
    expect(eventsOfType(midnightStep(healthyWorld), 'regulator.notice-served')).toHaveLength(0);
    expect(healthyWorld.regulator.state).toBe('healthy');

    const negativeWorld = worldWithLoan(-1, 0);
    expect(eventsOfType(midnightStep(negativeWorld), 'regulator.notice-served')).toHaveLength(1);
    expect(negativeWorld.regulator.state).toBe('under-notice');
  });

  it('warns once when the cushion is thin without serving a notice', () => {
    const world = worldWithLoan(12_000, 200_000);
    const first = midnightStep(world);
    expect(eventsOfType(first, 'regulator.warned')).toHaveLength(1);
    expect(eventsOfType(first, 'regulator.notice-served')).toHaveLength(0);
    expect(world.regulator.state).toBe('thin');

    const second = midnightStep(world);
    expect(eventsOfType(second, 'regulator.warned')).toHaveLength(0);
    expect(world.regulator.state).toBe('thin');
  });

  it('exposes current minimum failure and clear midnights needed for display', () => {
    const world = worldWithLoan(8_000, 200_000);
    const beforeLatch = getRegulatorStatus(world);
    expect(beforeLatch.hasTakenDeposit).toBe(true);
    expect(beforeLatch.belowMinimumNow).toBe(true);

    midnightStep(world);
    expect(world.regulator.state).toBe('under-notice');
    expect(getRegulatorStatus(world).clearMidnightsNeeded).toBe(3);

    setOwnMoney(world, 12_000);
    expect(getRegulatorStatus(world).belowMinimumNow).toBe(false);
    midnightStep(world);
    expect(getRegulatorStatus(world).clearMidnightsNeeded).toBe(2);

    world.regulator.hasTakenDeposit = false;
    expect(getRegulatorStatus(world).belowMinimumNow).toBe(false);
  });

  it('lifts a notice only after three consecutive clear midnights', () => {
    const world = worldWithLoan(8_000, 200_000);
    const served = midnightStep(world);
    expect(eventsOfType(served, 'regulator.notice-served')).toHaveLength(1);
    const deadlineDay = world.regulator.deadlineDay;
    expect(deadlineDay).toBe(worldTimeAtTick(world.tick).day + 14);

    setOwnMoney(world, 12_000);
    expect(eventsOfType(midnightStep(world), 'regulator.notice-lifted')).toHaveLength(0);
    expect(world.regulator.state).toBe('under-notice');
    expect(world.regulator.deadlineDay).toBe(deadlineDay);
    expect(eventsOfType(midnightStep(world), 'regulator.notice-lifted')).toHaveLength(0);
    expect(world.regulator.state).toBe('under-notice');

    const third = midnightStep(world);
    expect(eventsOfType(third, 'regulator.notice-lifted')).toHaveLength(1);
    expect(eventsOfType(third, 'regulator.warned')).toHaveLength(1);
    expect(world.regulator.state).toBe('thin');
    expect(world.regulator.deadlineDay).toBeNull();
  });

  it('does not reset the deadline for one good day and closes at the deadline', () => {
    const world = worldWithLoan(8_000, 200_000);
    midnightStep(world);
    expect(world.regulator.deadlineDay).toBe(16);

    for (let day = 3; day <= 5; day += 1) midnightStep(world);
    setOwnMoney(world, 12_000);
    midnightStep(world);
    setOwnMoney(world, 8_000);
    for (let day = 7; day <= 15; day += 1) {
      const events = midnightStep(world);
      expect(eventsOfType(events, 'regulator.closed')).toHaveLength(0);
    }
    expect(worldTimeAtTick(world.tick).day).toBe(15);
    const deadline = midnightStep(world);
    expect(worldTimeAtTick(world.tick).day).toBe(16);
    expect(eventsOfType(deadline, 'regulator.closed')).toHaveLength(1);
    expect(world.regulator.state).toBe('closed');
  });

  it('survives when clear exactly at the deadline, but closes at a later failing midnight', () => {
    const world = worldWithLoan(8_000, 200_000);
    midnightStep(world);
    for (let day = 3; day <= 15; day += 1) midnightStep(world);

    setOwnMoney(world, 12_000);
    const deadline = midnightStep(world);
    expect(worldTimeAtTick(world.tick).day).toBe(16);
    expect(eventsOfType(deadline, 'regulator.closed')).toHaveLength(0);
    expect(world.regulator.state).toBe('under-notice');

    setOwnMoney(world, 8_000);
    const later = midnightStep(world);
    expect(eventsOfType(later, 'regulator.closed')).toHaveLength(1);
  });

  it('rejects every command once closed and step changes only the tick', () => {
    const world = worldWithLoan(8_000, 200_000);
    world.regulator.state = 'closed';
    const beforeBalances = JSON.stringify(world.ledger.balances);
    const beforeRate = world.savingsRateBps;
    const beforeTick = world.tick;

    const events = applyCommand(world, { type: 'savings.set-rate', rateBps: 100 });
    expect(events).toEqual([
      {
        type: 'command.rejected',
        tick: beforeTick,
        commandType: 'savings.set-rate',
        reason: 'The regulator has closed this bank.',
      },
    ]);
    expect(world.savingsRateBps).toBe(beforeRate);

    for (let index = 0; index < 5; index += 1) expect(step(world)).toEqual([]);
    expect(world.tick).toBe(beforeTick + 5);
    expect(JSON.stringify(world.ledger.balances)).toBe(beforeBalances);
  });

  it('gives seven days for a repeat notice 14 days after a lift', () => {
    const world = worldWithLoan(8_000, 200_000);
    liftFirstNotice(world);
    setOwnMoney(world, 8_000);

    const events = stepMidnightOnDay(world, 19);
    const served = eventsOfType(events, 'regulator.notice-served')[0];
    expect(served).toMatchObject({ repeat: true, deadlineDay: 26 });
    expect(world.regulator.deadlineDay).toBe(26);
  });

  it('gives fourteen days for a repeat notice 15 days after a lift', () => {
    const world = worldWithLoan(8_000, 200_000);
    liftFirstNotice(world);
    setOwnMoney(world, 8_000);

    const events = stepMidnightOnDay(world, 20);
    const served = eventsOfType(events, 'regulator.notice-served')[0];
    expect(served).toMatchObject({ repeat: false, deadlineDay: 34 });
    expect(world.regulator.deadlineDay).toBe(34);
  });

  it('uses the most recent lift for every repeat notice', () => {
    const world = worldWithLoan(8_000, 200_000);
    liftFirstNotice(world);
    setOwnMoney(world, 8_000);
    expect(eventsOfType(stepMidnightOnDay(world, 19), 'regulator.notice-served')).toHaveLength(1);

    setOwnMoney(world, 12_000);
    stepMidnightOnDay(world, 20);
    stepMidnightOnDay(world, 21);
    expect(eventsOfType(stepMidnightOnDay(world, 22), 'regulator.notice-lifted')).toHaveLength(1);
    expect(world.regulator.lastLiftedDay).toBe(22);

    setOwnMoney(world, 8_000);
    const third = stepMidnightOnDay(world, 36);
    expect(eventsOfType(third, 'regulator.notice-served')[0]).toMatchObject({
      repeat: true,
      deadlineDay: 43,
    });
  });

  it('keeps the last lift day through save and load', () => {
    const world = worldWithLoan(0, 0);
    world.regulator.lastLiftedDay = 5;
    const loaded = deserialise(serialise(world));
    expect(loaded.regulator.lastLiftedDay).toBe(5);
    expect(loaded.regulator).toEqual(world.regulator);
  });

  it('save and load accepts a closed bank', () => {
    const world = worldWithLoan(-100, 0);
    world.regulator.state = 'under-notice';
    world.regulator.deadlineDay = 2;
    world.regulator.clearMidnights = 1;
    const events = midnightStep(world);
    expect(eventsOfType(events, 'regulator.closed')).toHaveLength(1);

    const loaded = deserialise(serialise(world));
    expect(loaded.regulator).toEqual(world.regulator);
    expect(loaded.regulator.state).toBe('closed');
  });

  it('keeps the notice deadline through save and load', () => {
    const world = worldWithLoan(-100, 0);
    midnightStep(world);
    expect(world.regulator.state).toBe('under-notice');
    const deadlineDay = world.regulator.deadlineDay;

    const loaded = deserialise(serialise(world));
    expect(loaded.regulator).toEqual(world.regulator);
    expect(loaded.regulator.deadlineDay).toBe(deadlineDay);
  });

  it('does not let emergency borrowing improve the cushion inputs', () => {
    const world = worldWithLoan(5_000, 200_000);
    const before = getRegulatorStatus(world);
    post(world, [
      { accountId: ACCOUNT_IDS.reserves, amount: 100_000 },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: -100_000 },
    ]);
    const after = getRegulatorStatus(world);
    expect(after.ownMoneyPence).toBe(before.ownMoneyPence);
    expect(after.amountLentPence).toBe(before.amountLentPence);
    expect(getYourMoneyBalance(world)).toBe(5_000);
  });

  it('reports the money and lending repair amounts needed by the screen', () => {
    const world = worldWithLoan(1_000, 100_000);
    const status = getRegulatorStatus(world);
    expect(status.ownMoneyNeededForMinimumPence).toBe(4_000);
    expect(status.lendingReductionForMinimumPence).toBe(80_000);
    expect(status.ownMoneyNeededForHealthyPence).toBe(7_000);
    expect(status.lendingReductionForHealthyPence).toBe(87_500);

    setOwnMoney(world, -1);
    expect(getRegulatorStatus(world).lendingReductionForMinimumPence).toBe(0);
  });
});
