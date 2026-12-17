import { afterEach, describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  BANK_RUN_RULES,
  applyCommand,
  createWorld,
  deserialise,
  getNetWorthBalance,
  getYourMoneyBalance,
  leaverCapShare,
  leaverChances,
  noteBadNews,
  postTransaction,
  queueTrustLoss,
  serialise,
  step,
  toMoney,
  vaultCashAccountId,
  worldTimeAtTick,
  type Command,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch } from './helpers/m5Branches.js';
import { testPerson } from './helpers/people.js';
import { allocateResidentOwner } from './helpers/residents.js';

const TICKS_PER_DAY = 1440;

function post(world: World, entries: Array<{ accountId: string; amount: number }>): void {
  const result = postTransaction(
    world.ledger,
    world.tick,
    'Bank-run test adjustment',
    entries.map((entry) => ({ ...entry, amount: toMoney(entry.amount) })),
  );
  expect(result.ok).toBe(true);
}

function eventsOfType(events: SimEvent[], type: SimEvent['type']): SimEvent[] {
  return events.filter((event) => event.type === type);
}

function midnightStep(world: World): SimEvent[] {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  const ticksToMidnight = minute === 0 ? TICKS_PER_DAY : TICKS_PER_DAY - minute;
  world.tick += ticksToMidnight - 1;
  return step(world);
}

function stepMidnightOnDay(world: World, day: number): SimEvent[] {
  world.tick = (day - 1) * TICKS_PER_DAY - 481;
  const events = midnightStep(world);
  expect(worldTimeAtTick(world.tick).day).toBe(day);
  return events;
}

/** Moves own money to a target by booking an expense against central-bank borrowing. */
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

function addSavingsAccount(
  world: World,
  id: string,
  balancePence: number,
  personality: 'ordinary' | 'worrier' | 'loyal' | 'bargain' | 'impatient' = 'ordinary',
): void {
  const owner = allocateResidentOwner(world, personality);
  world.savingsAccounts.push({
    id,
    product: 'savings',
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood: 70,
    balance: toMoney(balancePence),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    leaving: false,
  });
}

describe('bank runs: bad news costs trust', () => {
  it('noteBadNews takes the cost off once and clamps at zero', () => {
    const world = createWorld({ seed: 11 });
    world.town.trust = 50;
    noteBadNews(world, 8);
    expect(world.town.trust).toBe(42);
    noteBadNews(world, 8);
    expect(world.town.trust).toBe(34);
    noteBadNews(world, 100);
    expect(world.town.trust).toBe(0);
    noteBadNews(world, 0);
    expect(world.town.trust).toBe(0);
  });

  it('a regulator notice costs its trust on the night it is served', () => {
    const world = createWorld({ seed: 301, startingCash: 80_000_000 });
    buildOperatingBranch(world, 'branch-1');
    world.regulator.hasTakenDeposit = true;
    world.town.trust = 100;
    // Negative own money with positive net worth (the building, land and
    // equipment): the regulator notices but the insolvency check does not fire.
    setOwnMoney(world, -1000);
    expect(getNetWorthBalance(world)).toBeGreaterThan(0);
    const events = stepMidnightOnDay(world, 2);
    expect(eventsOfType(events, 'regulator.notice-served')).toHaveLength(1);
    expect(eventsOfType(events, 'insolvency.warned')).toHaveLength(0);
    expect(world.town.trust).toBe(100 - BANK_RUN_RULES.trustCostNoticeServed);
  });

  it('an insolvency warning costs its trust on the night it is served', () => {
    const world = createWorld({ seed: 91, regulatorEnabled: false });
    world.regulator.hasTakenDeposit = true;
    world.town.trust = 100;
    post(world, [
      { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: 20_000_000 },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: -20_000_000 },
    ]);
    expect(getNetWorthBalance(world)).toBeLessThan(0);
    const events = stepMidnightOnDay(world, 2);
    expect(eventsOfType(events, 'insolvency.warned')).toHaveLength(1);
    expect(world.town.trust).toBe(100 - BANK_RUN_RULES.trustCostInsolvencyWarned);
  });

  it('trust never drops below zero when news hits a nervous town', () => {
    const world = createWorld({ seed: 91, regulatorEnabled: false });
    world.regulator.hasTakenDeposit = true;
    world.town.trust = 5;
    post(world, [
      { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: 20_000_000 },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: -20_000_000 },
    ]);
    stepMidnightOnDay(world, 2);
    expect(world.town.trust).toBe(0);
  });
});

describe('bank runs: queues spread fear', () => {
  it('queueTrustLoss scales past the threshold and caps per night', () => {
    const { queueThreshold, queueTrustCostPerPerson, queueTrustCostCapPerNight } = BANK_RUN_RULES;
    expect(queueTrustLoss(queueThreshold - 1)).toBe(0);
    expect(queueTrustLoss(queueThreshold)).toBe(0);
    expect(queueTrustLoss(queueThreshold + 1)).toBe(queueTrustCostPerPerson);
    expect(queueTrustLoss(queueThreshold + 4)).toBe(4 * queueTrustCostPerPerson);
    expect(queueTrustLoss(queueThreshold + 100)).toBe(queueTrustCostCapPerNight);
  });

  it("a queue under the threshold costs nothing; over it, yesterday's peak costs trust", () => {
    const world = createWorld({ seed: 11 });
    world.town.trust = 100;
    world.closingQueuePeaksToday = { 'branch-1': BANK_RUN_RULES.queueThreshold };
    midnightStep(world);
    expect(world.town.trust).toBe(100);

    const world2 = createWorld({ seed: 11 });
    world2.town.trust = 100;
    world2.closingQueuePeaksToday = { 'branch-1': BANK_RUN_RULES.queueThreshold + 3 };
    midnightStep(world2);
    expect(world2.town.trust).toBe(100 - 3 * BANK_RUN_RULES.queueTrustCostPerPerson);
  });

  it('only waiting account-closing customers count towards the peak', () => {
    const world = createWorld({ seed: 11 });
    const branch = world.branches[0];
    const base = {
      x: 3,
      y: 4,
      counterId: null,
      arrivedTick: 0,
      queueOrdinal: null,
      waitedTicks: 0,
      patienceRemainingTicks: 100,
      serviceStartedTick: null,
      serviceDurationTicks: null,
      served: false,
      joinerLossCounted: false,
      product: 'savings' as const,
      accountId: null,
      borrowerId: null,
      residentId: null,
      person: testPerson(),
      transactionAmount: toMoney(0),
      path: [],
      pathTargetX: null,
      pathTargetY: null,
      pathLayoutRevision: -1,
      routeFailedLayoutRevision: -1,
      routeFailedTargetX: null,
      routeFailedTargetY: null,
      leavingSinceTick: null,
      unstaffedSinceTick: null,
      queueRouteFailedSinceTick: null,
      arrivalEnd: 'south' as const,
      departureEnd: null,
    };
    let n = 0;
    const push = (
      transactionType: 'open' | 'deposit' | 'withdraw' | 'close' | 'none',
      status: 'walking-in' | 'queuing' | 'being-served' | 'leaving',
      visitType: 'joiner' | 'leaver' | 'cash-draw' | 'loan' | 'collection' = 'cash-draw',
    ): void => {
      n += 1;
      branch.customers.push({ ...base, id: `c-${n}`, transactionType, status, visitType });
    };
    // Counting: waiting account closures only.
    for (let i = 0; i < 2; i += 1) push('close', 'walking-in');
    for (let i = 0; i < 3; i += 1) push('close', 'queuing');
    // Not counting: routine withdrawals, depositors, openers, loan visitors,
    // the served and the leaving.
    for (let i = 0; i < 4; i += 1) push('withdraw', 'queuing');
    push('deposit', 'queuing');
    push('open', 'queuing', 'joiner');
    push('none', 'queuing', 'loan');
    push('close', 'leaving');
    step(world);
    expect(world.closingQueuePeaksToday['branch-1']).toBe(5);
  });

  it('the peak rolls into yesterday at midnight and resets', () => {
    const world = createWorld({ seed: 11 });
    world.closingQueuePeaksToday = { 'branch-1': 9 };
    midnightStep(world);
    expect(world.closingQueuePeakYesterday).toBe(9);
    // The same midnight tick counts again, so today re-accumulates from zero.
    expect(world.closingQueuePeaksToday['branch-1'] ?? 0).toBe(0);
  });
});

describe('bank runs: the leaver cap rises as trust falls', () => {
  it('is 15% at or above the floor and 30% at trust zero, evenly between', () => {
    expect(leaverCapShare(100)).toBeCloseTo(0.15);
    expect(leaverCapShare(BANK_RUN_RULES.leaverCapTrustFloor)).toBeCloseTo(0.15);
    expect(leaverCapShare(0)).toBeCloseTo(0.3);
    expect(leaverCapShare(10)).toBeCloseTo(0.225);
  });

  it('lets a larger share of accounts leave in one night when trust is low', () => {
    const world = createWorld({ seed: 11 });
    for (let i = 0; i < 100; i += 1) {
      addSavingsAccount(world, `account-${i}`, 100_000, 'worrier');
    }
    world.town.trust = 0;
    const chances = leaverChances(world, 'savings');
    let total = 0;
    for (const chance of chances.values()) total += chance;
    // 30% of 100 accounts may leave in one night, where the flat cap allowed 15.
    expect(total).toBeLessThanOrEqual(30 + 1e-9);
    expect(total).toBeGreaterThan(15);
  });
});

describe('bank runs: run state', () => {
  it('a queue over the threshold starts a run at midnight', () => {
    const world = createWorld({ seed: 11 });
    world.closingQueuePeaksToday = { 'branch-1': BANK_RUN_RULES.queueThreshold + 1 };
    midnightStep(world);
    expect(world.bankRun.active).toBe(true);
  });

  it('a tenth of accounts deciding to leave in one night starts a run', () => {
    const world = createWorld({ seed: 11 });
    for (let i = 0; i < 40; i += 1) {
      addSavingsAccount(world, `account-${i}`, 100_000, 'worrier');
    }
    world.town.trust = 0;
    midnightStep(world);
    expect(world.town.lastNightLeavers).toBeGreaterThanOrEqual(
      BANK_RUN_RULES.leaverWaveMinimumAccounts,
    );
    expect(world.bankRun.active).toBe(true);
  });

  it('one closure in a small new bank is not a run', () => {
    // 10% of a ten-account bank is a single account: ordinary small-town
    // churn, not a run. Seed 11 leaves exactly one worrier at trust zero.
    const world = createWorld({ seed: 11 });
    for (let i = 0; i < 10; i += 1) {
      addSavingsAccount(world, `account-${i}`, 100_000, 'worrier');
    }
    world.town.trust = 0;
    midnightStep(world);
    const leavers = world.town.lastNightLeavers;
    expect(leavers).toBeGreaterThanOrEqual(1);
    expect(leavers).toBeLessThan(BANK_RUN_RULES.leaverWaveMinimumAccounts);
    expect(leavers / 10).toBeGreaterThanOrEqual(0.1);
    expect(world.bankRun.active).toBe(false);
  });

  it('clears after two consecutive days below both triggers', () => {
    const world = createWorld({ seed: 11 });
    world.closingQueuePeaksToday = { 'branch-1': BANK_RUN_RULES.queueThreshold + 1 };
    midnightStep(world);
    expect(world.bankRun.active).toBe(true);
    // First calm day: still active.
    midnightStep(world);
    expect(world.bankRun.active).toBe(true);
    // Second calm day in a row: the run is over.
    midnightStep(world);
    expect(world.bankRun.active).toBe(false);
    expect(world.bankRun.calmDays).toBe(0);
  });

  it('a trigger day resets the calm count', () => {
    const world = createWorld({ seed: 11 });
    world.closingQueuePeaksToday = { 'branch-1': BANK_RUN_RULES.queueThreshold + 1 };
    midnightStep(world);
    midnightStep(world); // one calm day
    expect(world.bankRun.active).toBe(true);
    world.closingQueuePeaksToday = { 'branch-1': BANK_RUN_RULES.queueThreshold + 2 };
    midnightStep(world); // trigger again
    midnightStep(world);
    expect(world.bankRun.active).toBe(true);
    midnightStep(world);
    midnightStep(world);
    expect(world.bankRun.active).toBe(false);
  });
});

describe('bank runs: the trust shock debug command', () => {
  it('sets town trust to the given level', () => {
    const world = createWorld({ seed: 11 });
    world.town.trust = 60;
    const events = applyCommand(world, { type: 'debug.set-trust', trust: 15 });
    expect(world.town.trust).toBe(15);
    expect(events.some((event) => event.type === 'command.accepted')).toBe(true);
  });

  it('rejects out-of-range trust without mutating the world', () => {
    const world = createWorld({ seed: 11 });
    world.town.trust = 60;
    for (const trust of [-1, 101, 15.5]) {
      const events = applyCommand(world, { type: 'debug.set-trust', trust });
      expect(events.some((event) => event.type === 'command.rejected')).toBe(true);
      expect(world.town.trust).toBe(60);
    }
  });

  it('lives in the debug namespace, away from player-facing commands', () => {
    // The shock stands in for a major piece of bad news in measurement only:
    // players must never be able to set the town's mood by command, so the
    // command exists solely in the debug namespace the UI never offers.
    const command: Command = { type: 'debug.set-trust', trust: 15 };
    expect(command.type.startsWith('debug.')).toBe(true);
  });
});

describe('bank runs: saves', () => {
  it('round-trips the run state and queue figures', () => {
    const world = createWorld({ seed: 11 });
    world.bankRun = { active: true, calmDays: 1 };
    world.closingQueuePeaksToday = { 'branch-1': 9 };
    world.closingQueuePeakYesterday = 7;
    const restored = deserialise(serialise(world));
    expect(restored.bankRun).toEqual({ active: true, calmDays: 1 });
    expect(restored.closingQueuePeaksToday).toEqual({ 'branch-1': 9 });
    expect(restored.closingQueuePeakYesterday).toBe(7);
  });

  it('rejects a save with calm days but no active run', () => {
    const world = createWorld({ seed: 11 });
    const saved = JSON.parse(serialise(world)) as { world: Record<string, unknown> };
    saved.world['bankRun'] = { active: false, calmDays: 1 };
    expect(() => deserialise(JSON.stringify(saved))).toThrow();
  });

  it('rejects a save with a negative or missing queue peak', () => {
    const world = createWorld({ seed: 11 });
    const saved = JSON.parse(serialise(world)) as { world: Record<string, unknown> };
    saved.world['closingQueuePeakYesterday'] = -1;
    expect(() => deserialise(JSON.stringify(saved))).toThrow();
    const saved2 = JSON.parse(serialise(world)) as { world: Record<string, unknown> };
    delete saved2.world['closingQueuePeaksToday'];
    expect(() => deserialise(JSON.stringify(saved2))).toThrow();
  });
});

describe('bank runs: zeroed rules switch the new costs off', () => {
  // The measurement harness and the fixed-seed attribution proofs tune through
  // BANK_RUN_RULES overrides. These tests are a controlled experiment on those
  // override points: with the news costs at zero, the queue cost at zero and
  // both cap shares equal, the specific mechanisms they tune — the trust costs
  // and the trust-scaled leaver cap — take nothing and scale nothing. That is
  // all they show. This is not the game as it was before bank runs: the
  // milestone's state, processing and save shape are still present, and no
  // claim is made about anything beyond the zeroed mechanisms themselves.
  const original = { ...BANK_RUN_RULES };

  // Belt and braces: every test in this file that tunes the global rules must
  // hand them back even when it fails, or one failure would silently rewrite
  // the rules for every later test in the file. The per-test try/finally
  // blocks restore on the happy and unhappy paths; this afterEach catches
  // anything a future test forgets.
  afterEach(() => {
    Object.assign(BANK_RUN_RULES, original);
  });

  function useZeroedRules(): void {
    BANK_RUN_RULES.trustCostNoticeServed = 0;
    BANK_RUN_RULES.trustCostLenderCalled = 0;
    BANK_RUN_RULES.trustCostLoansTaken = 0;
    BANK_RUN_RULES.trustCostInsolvencyWarned = 0;
    BANK_RUN_RULES.queueTrustCostPerPerson = 0;
    BANK_RUN_RULES.queueTrustCostCapPerNight = 0;
    BANK_RUN_RULES.leaverCapShareAtZeroTrust = BANK_RUN_RULES.leaverCapShareNormal;
    BANK_RUN_RULES.leaverCapTrustFloor = 0;
  }

  function restoreRules(): void {
    Object.assign(BANK_RUN_RULES, original);
  }

  it('a regulator notice costs no trust when its cost is zero', () => {
    useZeroedRules();
    try {
      const world = createWorld({ seed: 301, startingCash: 80_000_000 });
      buildOperatingBranch(world, 'branch-1');
      world.regulator.hasTakenDeposit = true;
      world.town.trust = 100;
      setOwnMoney(world, -1000);
      const events = stepMidnightOnDay(world, 2);
      expect(eventsOfType(events, 'regulator.notice-served')).toHaveLength(1);
      // With the cost tuned to zero the notice itself takes nothing: trust
      // moves only by the ordinary nightly service gain in this experiment.
      expect(world.town.trust).toBeGreaterThanOrEqual(100);
    } finally {
      restoreRules();
    }
  });

  it('a queue over the threshold costs nothing when the queue cost is zero', () => {
    useZeroedRules();
    try {
      expect(queueTrustLoss(BANK_RUN_RULES.queueThreshold + 20)).toBe(0);
    } finally {
      restoreRules();
    }
  });

  it('the leaver cap is flat at every trust when both shares are equal', () => {
    useZeroedRules();
    try {
      expect(leaverCapShare(100)).toBeCloseTo(0.15);
      expect(leaverCapShare(10)).toBeCloseTo(0.15);
      expect(leaverCapShare(0)).toBeCloseTo(0.15);
    } finally {
      restoreRules();
    }
  });

  it('restores the starting values afterwards', () => {
    expect(BANK_RUN_RULES.trustCostNoticeServed).toBe(original.trustCostNoticeServed);
    expect(BANK_RUN_RULES.leaverCapShareAtZeroTrust).toBeCloseTo(0.3);
  });
});
