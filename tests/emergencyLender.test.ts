import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  EMERGENCY_CALL_DAYS,
  EMERGENCY_LOAN_TERM_DAYS,
  EMERGENCY_REFUSED_CALLED,
  EMERGENCY_REFUSED_INSOLVENT,
  emergencySecurityValuePence,
  getEmergencyBorrowingOwed,
  getEmergencyLenderStatus,
  getNetWorthBalance,
  getReservesBalance,
  postTransaction,
  processEmergencyLenderMidnight,
  serialise,
  step,
  toMoney,
  worldTimeAtTick,
  type ActiveLoan,
  type Command,
  type LoanRisk,
  type SimEvent,
  type World,
} from '@reserve/sim';

const TICKS_PER_DAY = 1440;

function post(world: World, entries: Array<{ accountId: string; amount: number }>): void {
  const result = postTransaction(
    world.ledger,
    world.tick,
    'Emergency lender test adjustment',
    entries.map((entry) => ({ ...entry, amount: toMoney(entry.amount) })),
  );
  expect(result.ok).toBe(true);
}

function dayOf(world: World): number {
  return worldTimeAtTick(world.tick).day;
}

/** 10:00 on the given day. */
function setClock(world: World, day: number): void {
  world.tick = (day - 1) * TICKS_PER_DAY + 120;
}

/** The tick on which the midnight that starts `day` runs. */
function atMidnightOf(world: World, day: number): void {
  world.tick = (day - 1) * TICKS_PER_DAY - 480;
  expect(worldTimeAtTick(world.tick).minuteOfDay).toBe(0);
}

/** Runs step() across the next midnight, returning the events of that midnight tick. */
function midnightStep(world: World): SimEvent[] {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  world.tick += (minute === 0 ? TICKS_PER_DAY : TICKS_PER_DAY - minute) - 1;
  return step(world);
}

function lenderEvents(events: SimEvent[]): SimEvent[] {
  return events.filter((event) => event.type.startsWith('lender.'));
}

function ofType<T extends SimEvent['type']>(
  events: SimEvent[],
  type: T,
): Array<Extract<SimEvent, { type: T }>> {
  return events.filter((event): event is Extract<SimEvent, { type: T }> => event.type === type);
}

function addLoan(
  world: World,
  id: string,
  band: LoanRisk,
  outstanding: number,
  approvedDay = 1,
  overrides: Partial<ActiveLoan> = {},
): ActiveLoan {
  post(world, [
    { accountId: ACCOUNT_IDS.loans, amount: outstanding },
    { accountId: ACCOUNT_IDS.reserves, amount: 0 - outstanding },
  ]);
  const loan: ActiveLoan = {
    id,
    amount: toMoney(outstanding),
    outstanding: toMoney(outstanding),
    rateBps: 700,
    termDays: 84,
    assessment: band,
    pricingBand: band,
    approvedDay,
    interestRemainder: 0,
    stressValue: 0.99,
    troubleDayOfTerm: 84,
    baseDefaultChance: 0.02,
    recoveryMeans: 0.5,
    recoveryNoise: 0.5,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: null,
    ...overrides,
  };
  world.loans.push(loan);
  world.nextLoanNumber += 1;
  return loan;
}

function send(world: World, command: Command): SimEvent[] {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined && rejection.type === 'command.rejected') {
    throw new Error(`unexpected rejection: ${rejection.reason}`);
  }
  return events;
}

function rejectionOf(world: World, command: Command): string {
  const rejection = applyCommand(world, command).find((event) => event.type === 'command.rejected');
  if (rejection === undefined || rejection.type !== 'command.rejected') {
    throw new Error(`expected a rejection for ${command.type}`);
  }
  return rejection.reason;
}

function borrow(world: World, amountPence: number): SimEvent[] {
  return send(world, { type: 'reserves.borrow', amountPence });
}

function repay(world: World, amountPence: number): SimEvent[] {
  return send(world, { type: 'reserves.repay', amountPence });
}

/** A bank with nothing owed, drawing on day 3. */
function freshWorld(options: { regulatorEnabled?: boolean } = {}): World {
  const world = createWorld({ seed: 17, ...options });
  setClock(world, 3);
  return world;
}

/** Borrows `owed`, then lets the book shrink or the clock advance so the review is due. */
function worldDueForReview(owedPence: number, loanOutstanding: number): World {
  const world = freshWorld();
  addLoan(world, 'loan-1', 'low', loanOutstanding);
  borrow(world, owedPence);
  atMidnightOf(world, world.emergencyLender.dueDay!);
  return world;
}

describe('emergency lender: security by loan quality', () => {
  it('counts 60%, 50% and 30% of outstanding by the band a loan was priced at', () => {
    const world = freshWorld();
    addLoan(world, 'low', 'low', 100_000, 1, { assessment: 'high' });
    expect(emergencySecurityValuePence(world)).toBe(60_000);
    addLoan(world, 'medium', 'medium', 100_000);
    expect(emergencySecurityValuePence(world)).toBe(110_000);
    addLoan(world, 'high', 'high', 100_000, 1, { assessment: 'low' });
    expect(emergencySecurityValuePence(world)).toBe(140_000);
    expect(applyBorrowLimit(world)).toBe(140_000);
  });

  it('counts a written-off loan for nothing', () => {
    const world = freshWorld();
    addLoan(world, 'good', 'low', 100_000);
    addLoan(world, 'bad', 'high', 100_000, 1, {
      stressValue: 0,
      baseDefaultChance: 0.5,
      troubleDayOfTerm: 1,
    });
    expect(emergencySecurityValuePence(world)).toBe(90_000);
    const events = midnightStep(world);
    expect(ofType(events, 'loan.written-off')).toHaveLength(1);
    expect(world.loans.map((loan) => loan.id)).toEqual(['good']);
    expect(emergencySecurityValuePence(world)).toBeLessThan(60_000 + 1);
    expect(emergencySecurityValuePence(world)).toBeGreaterThan(0);
  });
});

function applyBorrowLimit(world: World): number {
  // A draw one step above the limit is refused with the limit in the reason.
  const reason = rejectionOf(world, { type: 'reserves.borrow', amountPence: 100_000_000 });
  const match = /current limit of £([\d,]+\.\d\d)/.exec(reason);
  expect(match).not.toBeNull();
  return Math.round(Number(match![1]!.replace(/,/g, '')) * 100);
}

describe('emergency lender: the 14-day term', () => {
  it('sets the due day on the first draw, keeps it on top-ups and clears it on full repayment', () => {
    const world = freshWorld();
    addLoan(world, 'loan-1', 'low', 500_000);
    expect(world.emergencyLender.dueDay).toBeNull();
    borrow(world, 100_000);
    expect(world.emergencyLender.dueDay).toBe(3 + EMERGENCY_LOAN_TERM_DAYS);
    setClock(world, 9);
    borrow(world, 50_000);
    expect(world.emergencyLender.dueDay).toBe(3 + EMERGENCY_LOAN_TERM_DAYS);
    repay(world, 100_000);
    expect(world.emergencyLender.dueDay).toBe(3 + EMERGENCY_LOAN_TERM_DAYS);
    repay(world, 50_000);
    expect(getEmergencyBorrowingOwed(world)).toBe(0);
    expect(world.emergencyLender.dueDay).toBeNull();
    setClock(world, 11);
    borrow(world, 10_000);
    expect(world.emergencyLender.dueDay).toBe(11 + EMERGENCY_LOAN_TERM_DAYS);
  });
});

describe('emergency lender: the review on the due day', () => {
  it('rolls over a solvent, covered loan for another term', () => {
    const world = worldDueForReview(100_000, 200_000);
    const due = world.emergencyLender.dueDay!;
    const events = lenderEvents(processEmergencyLenderMidnight(world));
    expect(events).toEqual([
      {
        type: 'lender.rolled-over',
        tick: world.tick,
        day: due,
        owedPence: 100_000,
        dueDay: due + EMERGENCY_LOAN_TERM_DAYS,
      },
    ]);
    expect(world.emergencyLender.dueDay).toBe(due + EMERGENCY_LOAN_TERM_DAYS);
    expect(world.emergencyLender.call).toBeNull();
  });

  it('does nothing before the due day', () => {
    const world = worldDueForReview(100_000, 200_000);
    atMidnightOf(world, world.emergencyLender.dueDay! - 1);
    expect(processEmergencyLenderMidnight(world)).toEqual([]);
  });

  it('calls the shortfall from a solvent bank whose loans no longer cover the debt', () => {
    const world = worldDueForReview(100_000, 200_000);
    world.loans[0]!.outstanding = toMoney(100_000);
    const due = world.emergencyLender.dueDay!;
    expect(getNetWorthBalance(world)).toBeGreaterThan(0);
    const events = processEmergencyLenderMidnight(world);
    expect(events).toEqual([
      {
        type: 'lender.called',
        tick: world.tick,
        day: due,
        amountPence: 40_000,
        deadlineDay: due + EMERGENCY_CALL_DAYS,
        reason: 'shortfall',
      },
    ]);
    expect(world.emergencyLender.call).toEqual({
      amountPence: 40_000,
      deadlineDay: due + EMERGENCY_CALL_DAYS,
      reason: 'shortfall',
    });
    expect(world.emergencyLender.dueDay).toBeNull();
  });

  it('calls everything from a bank under an insolvency warning', () => {
    const world = worldDueForReview(100_000, 200_000);
    world.insolvency.state = 'warned';
    world.insolvency.deadlineDay = dayOf(world) + 3;
    world.insolvency.reasonDebts = true;
    const [called] = ofType(processEmergencyLenderMidnight(world), 'lender.called');
    expect(called).toMatchObject({ amountPence: 100_000, reason: 'insolvent' });
  });

  it('calls everything from a bank whose net worth is below zero', () => {
    const world = worldDueForReview(100_000, 200_000);
    post(world, [
      { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: 20_000_000 },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: -20_000_000 },
    ]);
    expect(getNetWorthBalance(world)).toBeLessThan(0);
    const [called] = ofType(processEmergencyLenderMidnight(world), 'lender.called');
    expect(called).toMatchObject({ amountPence: 20_100_000, reason: 'insolvent' });
  });

  it('does not review once the bank has gone into administration', () => {
    const world = worldDueForReview(100_000, 200_000);
    world.loans[0]!.outstanding = toMoney(100_000);
    world.insolvency.state = 'administration';
    expect(processEmergencyLenderMidnight(world)).toEqual([]);
  });

  it('runs after the insolvency check in a real midnight', () => {
    const world = worldDueForReview(100_000, 200_000);
    world.regulator.hasTakenDeposit = true;
    post(world, [
      { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: 20_000_000 },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: -20_000_000 },
    ]);
    world.tick -= 1;
    const events = step(world);
    const order = events
      .filter((event) => /^(insolvency|lender)\./.test(event.type))
      .map((e) => e.type);
    expect(order).toEqual(['insolvency.warned', 'lender.called']);
    expect(ofType(events, 'lender.called')[0]!.reason).toBe('insolvent');
  });
});

/** A bank with a £400 call open: £1,000 owed against £600 of security. */
function calledWorld(): World {
  const world = worldDueForReview(100_000, 200_000);
  world.loans[0]!.outstanding = toMoney(100_000);
  processEmergencyLenderMidnight(world);
  expect(world.emergencyLender.call?.amountPence).toBe(40_000);
  return world;
}

describe('emergency lender: calls', () => {
  it('rolls over what is left when the call is met in time', () => {
    const world = calledWorld();
    const callDay = dayOf(world);
    setClock(world, callDay + 1);
    const part = repay(world, 10_000);
    expect(ofType(part, 'lender.call-met')).toHaveLength(0);
    expect(world.emergencyLender.call?.amountPence).toBe(30_000);
    const met = repay(world, 30_000);
    expect(ofType(met, 'lender.call-met')).toEqual([
      {
        type: 'lender.call-met',
        tick: world.tick,
        day: callDay + 1,
        owedPence: 60_000,
        dueDay: callDay + 1 + EMERGENCY_LOAN_TERM_DAYS,
      },
    ]);
    expect(world.emergencyLender.call).toBeNull();
    expect(world.emergencyLender.dueDay).toBe(callDay + 1 + EMERGENCY_LOAN_TERM_DAYS);
    atMidnightOf(world, callDay + EMERGENCY_CALL_DAYS);
    expect(processEmergencyLenderMidnight(world)).toEqual([]);
  });

  it('ends the episode when a call for everything is met and nothing is left', () => {
    const world = worldDueForReview(100_000, 200_000);
    world.insolvency.state = 'warned';
    world.insolvency.deadlineDay = dayOf(world) + 3;
    world.insolvency.reasonDebts = true;
    processEmergencyLenderMidnight(world);
    const met = repay(world, 100_000);
    expect(ofType(met, 'lender.call-met')[0]).toMatchObject({ owedPence: 0, dueDay: null });
    expect(world.emergencyLender).toEqual({ dueDay: null, call: null });
  });

  it('does not take loans before the deadline midnight', () => {
    const world = calledWorld();
    const callDay = dayOf(world);
    atMidnightOf(world, callDay + EMERGENCY_CALL_DAYS - 1);
    expect(processEmergencyLenderMidnight(world)).toEqual([]);
    expect(world.loans).toHaveLength(1);
  });

  it('takes loans for the unpaid part only after a partly met call', () => {
    const world = calledWorld();
    const callDay = dayOf(world);
    setClock(world, callDay + 1);
    repay(world, 10_000);
    const reservesBefore = getReservesBalance(world);
    atMidnightOf(world, callDay + EMERGENCY_CALL_DAYS);
    const [taken] = ofType(processEmergencyLenderMidnight(world), 'lender.loans-taken');
    // The one loan is worth 60,000; only the 30,000 still unpaid is applied, the rest is surplus.
    expect(taken).toMatchObject({
      loansTaken: 1,
      clearedPence: 30_000,
      surplusPence: 30_000,
      lostPence: 40_000,
      stillUnpaidPence: 0,
      owedPence: 60_000,
      dueDay: callDay + EMERGENCY_CALL_DAYS + EMERGENCY_LOAN_TERM_DAYS,
    });
    expect(getReservesBalance(world)).toBe(reservesBefore + 30_000);
    expect(world.loans).toHaveLength(0);
    expect(world.emergencyLender.call).toBeNull();
  });
});

describe('emergency lender: taking loans', () => {
  function worldWithMixedBook(): World {
    const world = freshWorld();
    addLoan(world, 'high-old', 'high', 100_000, 1);
    addLoan(world, 'low-late', 'low', 100_000, 5);
    addLoan(world, 'medium', 'medium', 100_000, 1);
    addLoan(world, 'low-early', 'low', 100_000, 2);
    borrow(world, 100_000);
    world.emergencyLender.dueDay = null;
    world.emergencyLender.call = {
      amountPence: toMoney(100_000),
      deadlineDay: 20,
      reason: 'shortfall',
    };
    atMidnightOf(world, 20);
    return world;
  }

  it('takes the lowest band first and the oldest first, whole loans only', () => {
    const world = worldWithMixedBook();
    const worthBefore = getNetWorthBalance(world);
    const reservesBefore = getReservesBalance(world);
    const [taken] = ofType(processEmergencyLenderMidnight(world), 'lender.loans-taken');
    expect(world.loans.map((loan) => loan.id).sort()).toEqual(['high-old', 'medium']);
    expect(taken).toMatchObject({
      loansTaken: 2,
      clearedPence: 100_000,
      surplusPence: 20_000,
      lostPence: 80_000,
      owedPence: 0,
      stillUnpaidPence: 0,
      dueDay: null,
    });
    expect(getEmergencyBorrowingOwed(world)).toBe(0);
    expect(getReservesBalance(world)).toBe(reservesBefore + 20_000);
    expect(getNetWorthBalance(world)).toBe(worthBefore - 80_000);
    expect(world.ledger.balances[ACCOUNT_IDS.loansSeized]).toBe(80_000);
    expect(world.ledger.balances[ACCOUNT_IDS.loanLosses]).toBe(0);
    expect(world.emergencyLender).toEqual({ dueDay: null, call: null });
  });

  it('keeps the ledger balanced and the loan account equal to the loans left', () => {
    const world = worldWithMixedBook();
    processEmergencyLenderMidnight(world);
    const sum = Object.values(world.ledger.balances).reduce((total, balance) => total + balance, 0);
    expect(sum).toBe(0);
    const loanTotal = world.loans.reduce((total, loan) => total + loan.outstanding, 0);
    expect(world.ledger.balances[ACCOUNT_IDS.loans]).toBe(loanTotal);
  });

  it('never lets a taken loan pay, default or recover for the bank afterwards', () => {
    const world = freshWorld();
    const borrower = world.town.residents[0]!;
    addLoan(world, 'taken', 'low', 100_000, 1, {
      borrowerId: borrower.id,
      stressValue: 0,
      baseDefaultChance: 0.5,
      troubleDayOfTerm: 3,
      termDays: 28,
    });
    borrow(world, 50_000);
    world.emergencyLender.dueDay = null;
    world.emergencyLender.call = {
      amountPence: toMoney(50_000),
      deadlineDay: 20,
      reason: 'shortfall',
    };
    atMidnightOf(world, 20);
    processEmergencyLenderMidnight(world);
    expect(world.loans).toHaveLength(0);
    const outcomes = borrower.creditOutcomes.length;
    const reserves = getReservesBalance(world);
    const recoveries = world.ledger.balances[ACCOUNT_IDS.recoveries];
    const interest = world.ledger.balances[ACCOUNT_IDS.loanInterestIncome];
    const events: SimEvent[] = [];
    for (let night = 0; night < 12; night += 1) events.push(...midnightStep(world));
    expect(ofType(events, 'loan.written-off')).toHaveLength(0);
    expect(world.pendingRecoveries).toHaveLength(0);
    expect(borrower.creditOutcomes).toHaveLength(outcomes);
    expect(world.ledger.balances[ACCOUNT_IDS.recoveries]).toBe(recoveries);
    expect(world.ledger.balances[ACCOUNT_IDS.loanInterestIncome]).toBe(interest);
    expect(world.ledger.balances[ACCOUNT_IDS.loans]).toBe(0);
    expect(getReservesBalance(world)).toBeGreaterThanOrEqual(reserves - 10_000_000);
  });

  it('takes every loan when there are too few, and the rest stays owed', () => {
    const world = freshWorld();
    addLoan(world, 'only', 'low', 100_000);
    borrow(world, 60_000);
    post(world, [
      { accountId: ACCOUNT_IDS.reserves, amount: 140_000 },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: -140_000 },
    ]);
    world.emergencyLender.dueDay = null;
    world.emergencyLender.call = {
      amountPence: toMoney(200_000),
      deadlineDay: 20,
      reason: 'insolvent',
    };
    atMidnightOf(world, 20);
    const [taken] = ofType(processEmergencyLenderMidnight(world), 'lender.loans-taken');
    expect(taken).toMatchObject({
      loansTaken: 1,
      clearedPence: 60_000,
      surplusPence: 0,
      lostPence: 40_000,
      stillUnpaidPence: 140_000,
      owedPence: 140_000,
      dueDay: 20 + EMERGENCY_LOAN_TERM_DAYS,
    });
    expect(world.loans).toHaveLength(0);
    expect(getEmergencyBorrowingOwed(world)).toBe(140_000);
    expect(world.emergencyLender).toEqual({ dueDay: 20 + EMERGENCY_LOAN_TERM_DAYS, call: null });
  });

  it('reviews what is still owed again on the new due day', () => {
    const world = freshWorld();
    addLoan(world, 'only', 'low', 100_000);
    borrow(world, 60_000);
    world.emergencyLender.dueDay = null;
    world.emergencyLender.call = {
      amountPence: toMoney(30_000),
      deadlineDay: 20,
      reason: 'shortfall',
    };
    atMidnightOf(world, 20);
    processEmergencyLenderMidnight(world);
    expect(getEmergencyBorrowingOwed(world)).toBe(30_000);
    atMidnightOf(world, 20 + EMERGENCY_LOAN_TERM_DAYS);
    const [called] = ofType(processEmergencyLenderMidnight(world), 'lender.called');
    expect(called).toMatchObject({ amountPence: 30_000, reason: 'shortfall' });
  });
});

describe('emergency lender: refusals', () => {
  it('refuses draws under an insolvency warning', () => {
    const world = freshWorld();
    addLoan(world, 'loan-1', 'low', 500_000);
    world.insolvency.state = 'warned';
    world.insolvency.deadlineDay = 8;
    world.insolvency.reasonDebts = true;
    expect(rejectionOf(world, { type: 'reserves.borrow', amountPence: 10_000 })).toBe(
      "The central bank won't lend to a bank that can't meet its debts.",
    );
    expect(EMERGENCY_REFUSED_INSOLVENT).toBe(
      "The central bank won't lend to a bank that can't meet its debts.",
    );
    expect(getEmergencyBorrowingOwed(world)).toBe(0);
  });

  it('refuses draws while a call is open, but still takes repayments', () => {
    const world = calledWorld();
    const owed = getEmergencyBorrowingOwed(world);
    expect(rejectionOf(world, { type: 'reserves.borrow', amountPence: 10_000 })).toBe(
      'Repay what the central bank has called in first.',
    );
    expect(EMERGENCY_REFUSED_CALLED).toBe('Repay what the central bank has called in first.');
    expect(getEmergencyBorrowingOwed(world)).toBe(owed);
    repay(world, 10_000);
    expect(getEmergencyBorrowingOwed(world)).toBe(owed - 10_000);
  });

  it('lends again once the call is met and the warning is lifted', () => {
    const world = calledWorld();
    repay(world, 40_000);
    expect(applyBorrowLimit(world)).toBe(0);
    addLoan(world, 'more', 'low', 400_000);
    borrow(world, 10_000);
    expect(getEmergencyBorrowingOwed(world)).toBe(70_000);
  });
});

describe('emergency lender: saves', () => {
  it('round-trips a due day and an open call', () => {
    const world = freshWorld();
    addLoan(world, 'loan-1', 'medium', 500_000);
    borrow(world, 100_000);
    expect(deserialise(serialise(world)).emergencyLender).toEqual(world.emergencyLender);
    world.emergencyLender.dueDay = null;
    world.emergencyLender.call = {
      amountPence: toMoney(40_000),
      deadlineDay: 9,
      reason: 'insolvent',
    };
    const loaded = deserialise(serialise(world));
    expect(loaded.emergencyLender).toEqual(world.emergencyLender);
    expect(getEmergencyLenderStatus(loaded).call).toMatchObject({ amountPence: 40_000 });
  });

  it('rejects corrupt and contradictory lender state', () => {
    const mutate = (
      build: (world: World) => void,
      change: (lender: Record<string, unknown>) => void,
    ) => {
      const world = freshWorld();
      addLoan(world, 'loan-1', 'low', 500_000);
      build(world);
      const save = JSON.parse(serialise(world)) as { world: Record<string, unknown> };
      change(save.world['emergencyLender'] as Record<string, unknown>);
      expect(() => deserialise(JSON.stringify(save))).toThrow();
    };
    const borrowed = (world: World): void => void borrow(world, 100_000);
    const called = (world: World): void => {
      borrowed(world);
      world.emergencyLender.dueDay = null;
      world.emergencyLender.call = {
        amountPence: toMoney(40_000),
        deadlineDay: 9,
        reason: 'shortfall',
      };
    };
    mutate(
      () => undefined,
      (lender) => (lender['dueDay'] = 17),
    );
    mutate(borrowed, (lender) => (lender['dueDay'] = 'soon'));
    mutate(borrowed, (lender) => (lender['dueDay'] = 0));
    mutate(called, (lender) => (lender['dueDay'] = 17));
    mutate(called, (lender) => ((lender['call'] as Record<string, unknown>)['reason'] = 'greed'));
    mutate(called, (lender) => ((lender['call'] as Record<string, unknown>)['amountPence'] = 0));
    mutate(
      called,
      (lender) => ((lender['call'] as Record<string, unknown>)['amountPence'] = 200_000),
    );
    mutate(
      called,
      (lender) => ((lender['call'] as Record<string, unknown>)['deadlineDay'] = 'tomorrow'),
    );
    mutate(
      () => undefined,
      (lender) => (lender['call'] = { amountPence: 10_000, deadlineDay: 9, reason: 'shortfall' }),
    );
    const save = JSON.parse(serialise(freshWorld())) as { world: Record<string, unknown> };
    delete save.world['emergencyLender'];
    expect(() => deserialise(JSON.stringify(save))).toThrow();
  });

  it('rejects an open call on a bank that has ended', () => {
    const world = calledWorld();
    world.insolvency.state = 'administration';
    expect(() => deserialise(serialise(world))).toThrow();
  });
});

function runChain(options: { repayInTime: boolean }): { world: World; timeline: string[] } {
  // Free run, so the regulator cannot get there first. The bank's money is almost
  // all in the loan book: four high-band loans, two of which are doomed to
  // default on day 3. The loans pay no interest, so the only thing that moves
  // net worth is what the chain itself does.
  const world = createWorld({ seed: 23, regulatorEnabled: false, startingCash: 8_000_000 });
  world.regulator.hasTakenDeposit = true;
  setClock(world, 1);
  const doomed = { stressValue: 0, baseDefaultChance: 0.5, troubleDayOfTerm: 3, rateBps: 0 };
  addLoan(world, 'loan-1', 'high', 2_000_000, 1, { rateBps: 0 });
  addLoan(world, 'loan-2', 'high', 2_000_000, 1, { rateBps: 0 });
  addLoan(world, 'loan-3', 'high', 2_000_000, 1, doomed);
  addLoan(world, 'loan-4', 'high', 2_000_000, 1, doomed);
  borrow(world, 2_400_000);
  // Reckless: the borrowed cash is spent, not kept back. A careful bank keeps most of it.
  const spend = options.repayInTime ? 1_000_000 : getReservesBalance(world);
  send(world, { type: 'debug.spend', amount: toMoney(spend) });
  const timeline: string[] = [];
  const log = (events: SimEvent[]): void => {
    for (const event of events) {
      if (/^(insolvency|lender|loan\.written-off)/.test(event.type)) {
        timeline.push(
          `day ${dayOf(world)}: ${event.type} ${JSON.stringify(event, (key, value: unknown) =>
            key === 'tick' || key === 'type' ? undefined : value,
          )} [net worth £${getNetWorthBalance(world) / 100}, owed £${getEmergencyBorrowingOwed(world) / 100}]`,
        );
      }
    }
  };
  timeline.push(
    `day 1: drew £24,000.00 against 4 high-band loans (security £${emergencySecurityValuePence(world) / 100}); due day ${world.emergencyLender.dueDay}`,
  );
  let repaid = false;
  for (let night = 0; night < 40 && world.insolvency.state !== 'administration'; night += 1) {
    const events = midnightStep(world);
    log(events);
    const call = world.emergencyLender.call;
    if (!options.repayInTime && call !== null && !repaid) {
      // The call arrives and the money is already gone: whatever cash the loan
      // book has since paid in is spent too, so the call cannot be met.
      repaid = true;
      const gone = getReservesBalance(world);
      timeline.push(`day ${dayOf(world)}: player spends the last £${gone / 100} of reserves`);
      send(world, { type: 'debug.spend', amount: toMoney(gone) });
    }
    if (options.repayInTime && call !== null && !repaid) {
      repaid = true;
      timeline.push(`day ${dayOf(world)}: player repays £${call.amountPence / 100}`);
      log(repay(world, call.amountPence));
    }
    if (options.repayInTime && repaid && world.emergencyLender.dueDay !== null) break;
  }
  return { world, timeline };
}

describe('emergency lender: the whole chain', () => {
  it('runs from reckless borrowing through bad loans, a call, seized loans and the insolvency warning to administration', () => {
    const { world, timeline } = runChain({ repayInTime: false });
    if (process.env['LENDER_CHAIN_LOG'] !== undefined) console.log(timeline.join('\n'));
    const types = timeline
      .filter((line) => !line.includes('drew'))
      .map((line) => /day \d+: (\S+)/.exec(line)![1]);
    const first = (type: string): number => types.indexOf(type);
    expect(first('loan.written-off')).toBeGreaterThanOrEqual(0);
    expect(first('lender.called')).toBeGreaterThan(first('loan.written-off'));
    expect(first('lender.loans-taken')).toBeGreaterThan(first('lender.called'));
    expect(first('insolvency.warned')).toBeGreaterThan(first('lender.loans-taken'));
    expect(first('insolvency.administration')).toBeGreaterThan(first('insolvency.warned'));
    expect(world.insolvency.state).toBe('administration');
    expect(world.loans).toHaveLength(0);
    expect(world.ledger.balances[ACCOUNT_IDS.loansSeized]).toBeGreaterThan(0);
    expect(world.regulator.state).toBe('healthy');
  });

  it('lets the same bank carry on when it repays the call in time', () => {
    const { world, timeline } = runChain({ repayInTime: true });
    if (process.env['LENDER_CHAIN_LOG'] !== undefined) console.log(timeline.join('\n'));
    const text = timeline.join('\n');
    expect(text).toContain('lender.called');
    expect(text).toContain('lender.call-met');
    expect(text).not.toContain('lender.loans-taken');
    expect(text).not.toContain('insolvency.');
    expect(world.loans).toHaveLength(2);
    expect(world.insolvency.state).toBe('none');
    expect(world.emergencyLender.call).toBeNull();
    expect(world.emergencyLender.dueDay).not.toBeNull();
    expect(world.ledger.balances[ACCOUNT_IDS.loansSeized]).toBe(0);
  });
});
