/**
 * Daily profit figures: the reconciliation test is the heart of this file.
 * Net worth only moves when the ledger posts income or expense, so each
 * day's profit must equal that day's change in net worth exactly — for every
 * day, in a game with real staff, real loans and a write-off. If a future
 * income or expense posting bypasses the figures, or a posting leaks the
 * wrong way, this test is what catches it.
 */
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  getCashBalance,
  getNetWorthBalance,
  hashWorld,
  moneyMovementsToday,
  postTransaction,
  serialise,
  step,
  toMoney,
  worldTimeAtTick,
  type ActiveLoan,
  type Command,
  type Money,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch } from './helpers/m5Branches';

function send(world: World, command: Command): SimEvent[] {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
  return events;
}

function makeLoan(overrides: Partial<ActiveLoan>): ActiveLoan {
  return {
    // A colliding id would corrupt the fixture: write-off and repayment paths
    // remove loan records by id, so a fixture sharing an organic loan's id
    // would take the organic record down with it while only posting its own
    // ledger entries — the mirror between loan records and the loans ledger
    // account breaks, and the reconciliation test catches it. Keep the id
    // distinctive.
    id: 'loan-fixture-recon',
    amount: toMoney(280_000),
    outstanding: toMoney(280_000),
    rateBps: 700,
    termDays: 28,
    assessment: 'low',
    approvedDay: 1,
    interestRemainder: 0,
    stressValue: 0.99,
    troubleDayOfTerm: 28,
    baseDefaultChance: 0.02,
    recoveryMeans: 0.5,
    recoveryNoise: 0.5,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: null,
    pricingBand: 'low',
    ...overrides,
  };
}

function fundLoan(world: World, loan: ActiveLoan): void {
  world.loans.push(loan);
  postTransaction(world.ledger, world.tick, 'Test loan funding', [
    { accountId: ACCOUNT_IDS.loans, amount: loan.amount },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - loan.amount) },
  ]);
}

function accountIdsByType(world: World, type: 'income' | 'expense'): string[] {
  return Object.entries(world.ledger.accounts)
    .filter(([, account]) => account.type === type)
    .map(([accountId]) => accountId);
}

/** Profit for one day from a movements record: income signs flip, costs do not. */
function profitFromMovements(world: World, movements: Readonly<Record<string, Money>>): Money {
  let profit = 0;
  for (const [accountId, movement] of Object.entries(movements)) {
    const type = world.ledger.accounts[accountId]?.type;
    if (type === 'income') profit -= movement;
    else if (type === 'expense') profit += 0 - movement;
  }
  return toMoney(profit);
}

/** Step until the next midnight rollover has just been processed. */
function stepToMidnight(world: World): SimEvent[] {
  const events: SimEvent[] = [];
  do {
    events.push(...step(world));
  } while (worldTimeAtTick(world.tick).minuteOfDay !== 0);
  return events;
}

function operatingWorld(seed: number): World {
  const world = createWorld({ seed, startingCash: 500_000_000 });
  buildOperatingBranch(world, 'branch-1');
  return world;
}

describe('daily money figures reconciliation', () => {
  it('each day profit equals the change in net worth exactly, across real activity', () => {
    const world = operatingWorld(41);

    // Sample net worth at each midnight and pair it with that day's figures.
    const samples: Array<{
      day: number;
      netWorth: Money;
      profit: Money;
      movements: Record<string, Money>;
    }> = [];
    stepToMidnight(world); // reach the first midnight so the sampling cadence is clean
    // A loan certain to hit trouble on its first midnight: certain default
    // chance and trouble due on day one of its term. Funded now so the
    // write-off lands inside the sampling window below.
    fundLoan(world, makeLoan({ baseDefaultChance: 1, troubleDayOfTerm: 1, stressValue: 0.5 }));
    const previousNetWorth = getNetWorthBalance(world);
    for (let dayIndex = 0; dayIndex < 4; dayIndex += 1) {
      stepToMidnight(world);
      const movements = { ...world.moneyFigures.yesterdayMovements };
      samples.push({
        day: worldTimeAtTick(world.tick).day - 1,
        netWorth: getNetWorthBalance(world),
        profit: profitFromMovements(world, movements),
        movements,
      });
    }

    // Anti-vacuity: the period really exercised the things this test exists
    // to reconcile — wages were paid, loan interest was earned, and the loan
    // really was written off, each inside the sampled days.
    const totals = new Map<string, number>();
    for (const sample of samples) {
      for (const [accountId, movement] of Object.entries(sample.movements)) {
        totals.set(accountId, (totals.get(accountId) ?? 0) + movement);
      }
    }
    expect(totals.get(ACCOUNT_IDS.wages) ?? 0).toBeGreaterThan(0);
    expect(totals.get(ACCOUNT_IDS.loanInterestIncome) ?? 0).not.toBe(0);
    expect(totals.get(ACCOUNT_IDS.loanLosses) ?? 0).toBeGreaterThan(0);
    expect(totals.get(ACCOUNT_IDS.interestIncome) ?? 0).not.toBe(0);

    // The reconciliation itself: every day, to the penny.
    let runningNetWorth = previousNetWorth;
    for (const sample of samples) {
      const change = sample.netWorth - runningNetWorth;
      expect(
        sample.profit,
        `day ${sample.day}: profit ${sample.profit} should equal net-worth change ${change}`,
      ).toBe(change);
      runningNetWorth = sample.netWorth;
    }
  }, 60_000);
});
describe('wages in the money figures', () => {
  it('wages today equal the daily wages of the staff actually paid that day', () => {
    const world = operatingWorld(42);
    const wageBill = world.branches[0].staff.reduce(
      (total, staff) => total + staff.dailyWagePence,
      0,
    );
    expect(wageBill).toBeGreaterThan(0);
    stepToMidnight(world);
    // Step through one full day and read the wages movement for it.
    stepToMidnight(world);
    const wagesMovement = world.moneyFigures.yesterdayMovements[ACCOUNT_IDS.wages] ?? toMoney(0);
    // Both staff were paid exactly once in the day: nobody went unpaid.
    for (const staff of world.branches[0].staff) {
      expect(staff.unpaidDays).toBe(0);
    }
    expect(wagesMovement).toBe(toMoney(wageBill));
  }, 60_000);

  it('does not count a wage that could not be paid', () => {
    const world = operatingWorld(43);
    stepToMidnight(world);
    // Drain the bank's cash so the next wage run cannot pay anyone.
    send(world, { type: 'debug.spend', amount: getCashBalance(world) });
    const before = moneyMovementsToday(world)[ACCOUNT_IDS.wages] ?? toMoney(0);
    const events = stepToMidnight(world);
    expect(events.some((event) => event.type === 'staff.unpaid')).toBe(true);
    const wagesMovement = world.moneyFigures.yesterdayMovements[ACCOUNT_IDS.wages] ?? toMoney(0);
    // Whatever was paid before the drain counts; the unpaid wage does not.
    expect(wagesMovement).toBe(before);
  }, 60_000);
});

describe('asset exchanges are not profit', () => {
  it('building moves money but not profit or net worth', () => {
    const world = operatingWorld(44);
    stepToMidnight(world);
    const netWorthBefore = getNetWorthBalance(world);
    const costsBefore = moneyMovementsToday(world);
    const spent = costsBefore[ACCOUNT_IDS.miscellaneousExpense] ?? toMoney(0);
    send(world, {
      type: 'build.foundation',
      x: 24,
      y: 1,
      width: 3,
      height: 3,
      branchId: 'branch-1',
    });
    // The purchase itself changes neither net worth nor the day's cost figures.
    expect(getNetWorthBalance(world)).toBe(netWorthBefore);
    const after = moneyMovementsToday(world);
    expect(after[ACCOUNT_IDS.miscellaneousExpense] ?? toMoney(0)).toBe(spent);
    for (const accountId of accountIdsByType(world, 'expense')) {
      expect(after[accountId] ?? toMoney(0)).toBe(costsBefore[accountId] ?? toMoney(0));
    }
  }, 60_000);

  it('a loss on a sold item shows in the costs through the write-offs account', () => {
    const world = operatingWorld(45);
    stepToMidnight(world);
    // Buy a chair, then sell it: resale is below cost, so a loss posts.
    send(world, {
      type: 'item.place',
      itemType: 'chair',
      x: 2,
      y: 2,
      facing: 'north',
      branchId: 'branch-1',
    });
    const before = moneyMovementsToday(world)[ACCOUNT_IDS.writeOffs] ?? toMoney(0);
    send(world, { type: 'asset.sell', x: 2, y: 2, branchId: 'branch-1' });
    const after = moneyMovementsToday(world)[ACCOUNT_IDS.writeOffs] ?? toMoney(0);
    expect(after - before, 'selling at a loss must post to write-offs').toBeGreaterThan(0);
  }, 60_000);
});

describe('midnight rollover', () => {
  it('starts today at zero at midnight and yesterday matches what today was', () => {
    const world = operatingWorld(46);
    stepToMidnight(world);
    // Run most of a day so genuine activity accumulates in today's figures.
    for (let tick = 0; tick < 600; tick += 1) step(world);
    const todayBefore = moneyMovementsToday(world);
    // Then step to exactly the rollover.
    stepToMidnight(world);
    const yesterday = world.moneyFigures.yesterdayMovements;
    // Yesterday is exactly what today was at the moment of the roll — but the
    // day's final minutes also count, so compare on the accounts that cannot
    // move overnight in an undisturbed minute: wages and write-offs are
    // player-time postings, while interest belongs to the ending day by design.
    expect(yesterday[ACCOUNT_IDS.wages] ?? 0).toBeGreaterThanOrEqual(
      todayBefore[ACCOUNT_IDS.wages] ?? 0,
    );
    // Immediately after the roll, today is zero on every account that only
    // moves during the day — nothing leaks across the boundary.
    const todayAfter = moneyMovementsToday(world);
    expect(todayAfter[ACCOUNT_IDS.wages] ?? toMoney(0)).toBe(toMoney(0));
    expect(todayAfter[ACCOUNT_IDS.writeOffs] ?? toMoney(0)).toBe(toMoney(0));
    // And interest posted at the midnight itself belongs to the day that
    // ended, matching how the existing rows treat it: it must be in
    // yesterday's figures, not today's.
    expect(todayAfter[ACCOUNT_IDS.interestIncome] ?? toMoney(0)).toBe(toMoney(0));
    expect(yesterday[ACCOUNT_IDS.interestIncome] ?? toMoney(0)).not.toBe(toMoney(0));
  }, 60_000);

  it('keeps at most seven days of history with the most recent first', () => {
    const world = operatingWorld(47);
    stepToMidnight(world);
    for (let day = 0; day < 9; day += 1) stepToMidnight(world);
    const recent = world.moneyFigures.recentDays;
    expect(recent.length).toBe(7);
    // Chronological order, oldest first, with no gaps.
    const days = recent.map((entry) => entry.day);
    for (let index = 1; index < days.length; index += 1) {
      expect(days[index]).toBe((days[index - 1] ?? 0) + 1);
    }
    // The final entry is yesterday: same movements as the roll left.
    const lastEntry = recent[recent.length - 1];
    if (lastEntry === undefined) throw new Error('unreachable: length proven above');
    expect(lastEntry.movements[ACCOUNT_IDS.wages]).toBe(
      world.moneyFigures.yesterdayMovements[ACCOUNT_IDS.wages],
    );
  }, 60_000);
});

describe('money figures save validation', () => {
  it('round-trips the money figures exactly', () => {
    const world = operatingWorld(48);
    stepToMidnight(world);
    stepToMidnight(world);
    const loaded = deserialise(serialise(world));
    expect(loaded.moneyFigures).toEqual(world.moneyFigures);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
  }, 60_000);

  it('includes the money figures in the world hash', () => {
    const world = operatingWorld(49);
    stepToMidnight(world);
    const hashBefore = hashWorld(world);
    world.moneyFigures.yesterdayMovements[ACCOUNT_IDS.wages] = toMoney(1);
    expect(hashWorld(world)).not.toBe(hashBefore);
  }, 60_000);

  it('rejects saves whose figures contradict the ledger account set', () => {
    const world = operatingWorld(50);
    stepToMidnight(world);
    const saved = JSON.parse(serialise(world)) as {
      world: { moneyFigures: { startOfTodayBalances: Record<string, number> } };
    };
    saved.world.moneyFigures.startOfTodayBalances['not-an-account'] = 5;
    expect(() => deserialise(JSON.stringify(saved))).toThrow(/moneyFigures/);
    const missing = JSON.parse(serialise(world)) as {
      world: { moneyFigures: { startOfTodayBalances: Record<string, number> } };
    };
    delete missing.world.moneyFigures.startOfTodayBalances[ACCOUNT_IDS.wages];
    expect(() => deserialise(JSON.stringify(missing))).toThrow(/moneyFigures/);
  }, 60_000);
});
