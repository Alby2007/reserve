import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  calendarParts,
  createWorld,
  dailySpendPence,
  deserialise,
  DAYS_PER_YEAR,
  isPayday,
  payForDay,
  planMoneyVisits,
  postTransaction,
  processLoansMidnight,
  processResidentMoneyMidnight,
  processRivalLoansMidnight,
  savingsRateFactor,
  serialise,
  step,
  toMoney,
  unitHash,
  type ActiveLoan,
  type Command,
  type Livelihood,
  type Resident,
  type World,
} from '@reserve/sim';
import { allocateResidentOwner } from './helpers/residents.js';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

/** Resident of a given livelihood who banks with you, drawn from the register
 *  so validation and hashes treat them as real. */
function owner(
  world: World,
  livelihood: Livelihood,
  personality?: Resident['person']['personality'],
): Resident {
  const resident = world.town.residents.find(
    (candidate) =>
      candidate.bank === 'castlegate' &&
      candidate.person.livelihood === livelihood &&
      (personality === undefined || candidate.person.personality === personality) &&
      !world.savingsAccounts.some((account) => account.residentId === candidate.id),
  );
  if (resident === undefined) throw new Error(`no unbanked ${livelihood} resident in the register`);
  resident.bank = 'you';
  return resident;
}

function addAccount(
  world: World,
  resident: Resident,
  product: 'savings' | 'current',
  balance: number,
): string {
  const number = world.nextSavingsAccountNumber;
  world.nextSavingsAccountNumber += 1;
  const id = `account-${number}`;
  world.savingsAccounts.push({
    id,
    product,
    openedDay: 1,
    residentId: resident.id,
    person: { ...resident.person },
    mood: 70,
    balance: toMoney(balance),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    leaving: false,
    lastPartMoveDay: null,
  });
  if (balance > 0) {
    const ledgerAccountId =
      product === 'current' ? ACCOUNT_IDS.currentDeposits : ACCOUNT_IDS.deposits;
    const result = postTransaction(world.ledger, world.tick, 'Test opening deposit', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(balance) },
      { accountId: ledgerAccountId, amount: toMoney(-balance) },
    ]);
    expect(result.ok).toBe(true);
  }
  return id;
}

/** Put the clock inside `day` (1-based) — midnight processing reads the day
 *  the tick is in. */
function atDay(world: World, day: number): void {
  world.tick = (day - 1) * 1440;
}

function ledgerSum(world: World): number {
  return Object.values(world.ledger.balances).reduce((total, balance) => total + balance, 0);
}

describe('paydays follow the calendar', () => {
  it('pays trades and shops on Fridays and never on other weekdays', () => {
    // Day 2 of the game is Friday 2 January 2026.
    expect(calendarParts(2).weekday).toBe(4);
    expect(isPayday('trades-and-works', 2)).toBe(true);
    expect(isPayday('shops-and-market', 2)).toBe(true);
    expect(isPayday('public-jobs', 2)).toBe(false);
    expect(isPayday('farming', 2)).toBe(false);
    for (let day = 3; day <= 8; day += 1) {
      expect(isPayday('trades-and-works', day)).toBe(false);
    }
    expect(isPayday('trades-and-works', 9)).toBe(true);
  });

  it('pays public jobs and farming on the last day of each month', () => {
    // January 2026 has 31 days: day 31 is 31/01/26, day 59 is 28/02/26.
    expect(calendarParts(31).dayOfMonth).toBe(31);
    expect(isPayday('public-jobs', 31)).toBe(true);
    expect(isPayday('farming', 31)).toBe(true);
    expect(isPayday('trades-and-works', 31)).toBe(false);
    expect(isPayday('public-jobs', 30)).toBe(false);
    expect(calendarParts(59).dayOfMonth).toBe(28);
    expect(calendarParts(59).month).toBe(2);
    expect(isPayday('public-jobs', 59)).toBe(true);
    // 2028 is a leap year: 29/02/28 is day 790 and is a monthly payday.
    expect(calendarParts(790).dayOfMonth).toBe(29);
    expect(calendarParts(790).month).toBe(2);
    expect(isPayday('public-jobs', 790)).toBe(true);
  });

  it('weekly pay varies a little week to week and monthly farming pay is seasonal', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const trades = owner(world, 'trades-and-works');
    const farmer = owner(world, 'farming');
    const fridays = [2, 9, 16, 23, 30].map((day) => payForDay(world, trades, day));
    expect(fridays.every((pay) => pay > 0)).toBe(true);
    // A small wobble: never more than a few percent either way around the mean.
    const mean = fridays.reduce((a, b) => a + b, 0) / fridays.length;
    for (const pay of fridays) {
      expect(Math.abs(pay - mean) / mean).toBeLessThan(0.06);
    }
    // Farming in September (season 1.7) far outearns February (season 0.5).
    const winter = payForDay(world, farmer, 59); // 28/02/26
    const autumn = payForDay(world, farmer, 273); // 30/09/26
    expect(calendarParts(273).month).toBe(9);
    expect(autumn).toBeGreaterThan(winter * 2);
  });

  it('a livelihood shock cuts the hit group pay and no one else', () => {
    const hit = createWorld({ seed: 5, startingCash: 500_000_000 });
    const calm = createWorld({ seed: 5, startingCash: 500_000_000 });
    hit.livelihoodShocks.shock = { group: 'trades-and-works', startDay: 1, lineIndex: 0 };
    const hitTrades = owner(hit, 'trades-and-works');
    const calmTrades = calm.town.residents.find((r) => r.id === hitTrades.id);
    if (calmTrades === undefined) throw new Error('same-register resident missing');
    const hitPay = payForDay(hit, hitTrades, 2);
    const calmPay = payForDay(calm, calmTrades, 2);
    expect(calmPay).toBeGreaterThan(0);
    expect(hitPay).toBeLessThan(calmPay * 0.75);
    expect(hitPay).toBeGreaterThan(calmPay * 0.65);
    // A shopkeeper in the same world is untouched.
    const hitShop = owner(hit, 'shops-and-market');
    const calmShop = calm.town.residents.find((r) => r.id === hitShop.id);
    if (calmShop === undefined) throw new Error('same-register resident missing');
    expect(payForDay(hit, hitShop, 2)).toBe(payForDay(calm, calmShop, 2));
  });
});

describe('wages land without a counter visit', () => {
  it('Friday midnight moves trades pay into current accounts with no customer at all', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const trades = owner(world, 'trades-and-works');
    addAccount(world, trades, 'current', 0);
    atDay(world, 2); // Friday
    const reservesBefore = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    processResidentMoneyMidnight(world);
    const account = world.savingsAccounts[0];
    // Pay in cash stays out for the counter: only the electronic share lands.
    const expected = payForDay(world, trades, 2);
    expect(expected).toBeGreaterThan(0);
    expect(account?.balance).toBeLessThanOrEqual(expected);
    expect(account?.balance).toBeGreaterThan(expected * 0.5);
    // Reserves rise by exactly what landed: wages come from outside both banks.
    const reservesAfter = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    expect(reservesAfter - reservesBefore).toBe(account?.balance);
    // The wages flow is the gross electronic pay — before the same midnight's
    // spending comes back out of the account.
    const grossWages = world.moneyFlows.wagesPence['trades-and-works'];
    expect(grossWages).toBeLessThanOrEqual(expected);
    expect(grossWages).toBeGreaterThan(expected * 0.5);
    expect(grossWages).toBeGreaterThanOrEqual(account?.balance ?? 0);
    // No customer was created anywhere.
    expect(world.branches.every((branch) => branch.customers.length === 0)).toBe(true);
    expect(ledgerSum(world)).toBe(0);
  });

  it('the wage ledger lines carry the livelihood label', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const trades = owner(world, 'trades-and-works');
    addAccount(world, trades, 'current', 0);
    atDay(world, 2);
    processResidentMoneyMidnight(world);
    const line = world.ledger.transactions.find((transaction) =>
      transaction.description.startsWith('Wages:'),
    );
    expect(line?.description).toBe('Wages: trades and works');
  });
});

describe('spending never takes an account below zero', () => {
  it('card spending is capped by the balance and counts the decline', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const trades = owner(world, 'trades-and-works');
    // A balance far below one day's non-cash spend.
    addAccount(world, trades, 'current', 10);
    atDay(world, 3); // not a payday: nothing arrives
    processResidentMoneyMidnight(world);
    const account = world.savingsAccounts[0];
    expect(account?.balance).toBe(0);
    expect(dailySpendPence(trades)).toBeGreaterThan(10);
    // What little there was still left as spending: the cap is the balance.
    expect(world.moneyFlows.spentOnBillsPence + world.moneyFlows.spentOnShoppingPence).toBe(10);
    expect(ledgerSum(world)).toBe(0);
  });

  it('never spends reserves the bank does not hold', () => {
    const world = createWorld({ seed: 5, startingCash: 10_000 });
    const trades = owner(world, 'trades-and-works');
    addAccount(world, trades, 'current', 500_000);
    // Drain reserves below the balance: the rest of the spend must be declined.
    const reservesNow = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    const drain = postTransaction(world.ledger, world.tick, 'Test drain', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(5 - reservesNow) },
      { accountId: ACCOUNT_IDS.loans, amount: toMoney(reservesNow - 5) },
    ]);
    expect(drain.ok).toBe(true);
    atDay(world, 3);
    processResidentMoneyMidnight(world);
    const account = world.savingsAccounts[0];
    expect(account?.balance).toBeGreaterThanOrEqual(0);
    expect(world.ledger.balances[ACCOUNT_IDS.reserves]).toBeGreaterThanOrEqual(0);
    expect(world.moneyFlows.spendingDeclinedPence).toBeGreaterThan(0);
    expect(ledgerSum(world)).toBe(0);
  });
});

describe('standing orders answer the savings rate', () => {
  it('the factor rises above rate parity and falls below it', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    world.town.rivalSavingsRateBps = 200;
    world.savingsRateBps = 200;
    expect(savingsRateFactor(world, 'bargain')).toBe(1);
    world.savingsRateBps = 300;
    expect(savingsRateFactor(world, 'bargain')).toBeGreaterThan(1);
    world.savingsRateBps = 100;
    expect(savingsRateFactor(world, 'bargain')).toBeLessThan(1);
    // Bargain hunters care more than the loyal.
    world.savingsRateBps = 300;
    expect(savingsRateFactor(world, 'bargain')).toBeGreaterThan(savingsRateFactor(world, 'loyal'));
  });

  it('a payday standing order moves spare money from current into savings', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    world.town.rivalSavingsRateBps = 200;
    world.savingsRateBps = 300; // better rate: the order runs in full
    const trades = owner(world, 'trades-and-works');
    addAccount(world, trades, 'current', 0);
    addAccount(world, trades, 'savings', 0);
    atDay(world, 2);
    processResidentMoneyMidnight(world);
    const current = world.savingsAccounts.find((account) => account.product === 'current');
    const savings = world.savingsAccounts.find((account) => account.product === 'savings');
    expect(savings?.balance).toBeGreaterThan(0);
    expect(world.moneyFlows.standingOrdersInternalPence).toBe(savings?.balance);
    // The buffer stays behind in the current account.
    expect(current?.balance).toBeGreaterThan(0);
    expect(ledgerSum(world)).toBe(0);
  });

  it("a savings-only customer's standing order arrives as reserves", () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    world.town.rivalSavingsRateBps = 200;
    world.savingsRateBps = 300;
    const trades = owner(world, 'trades-and-works');
    // Savings account only — no current account — so payday saving comes
    // straight from pay, through the bank rather than between its accounts.
    addAccount(world, trades, 'savings', 0);
    const reservesBefore = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    atDay(world, 2);
    processResidentMoneyMidnight(world);
    const savings = world.savingsAccounts.find((account) => account.product === 'savings');
    expect(savings?.balance).toBeGreaterThan(0);
    expect(world.moneyFlows.standingOrdersExternalPence).toBe(savings?.balance);
    const reservesAfter = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    expect(reservesAfter - reservesBefore).toBe(savings?.balance);
    expect(ledgerSum(world)).toBe(0);
  });

  it('a worse rate than Castlegate leaks part of the order out of the bank', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    world.town.rivalSavingsRateBps = 300;
    world.savingsRateBps = 100; // much worse: the factor sits at its floor
    const bargain = owner(world, 'trades-and-works', 'bargain');
    addAccount(world, bargain, 'current', 0);
    addAccount(world, bargain, 'savings', 0);
    atDay(world, 2);
    processResidentMoneyMidnight(world);
    expect(world.moneyFlows.standingOrdersElsewherePence).toBeGreaterThan(0);
    const savings = world.savingsAccounts.find((account) => account.product === 'savings');
    expect(savings?.balance ?? 0).toBeLessThan(world.moneyFlows.standingOrdersElsewherePence);
    expect(ledgerSum(world)).toBe(0);
  });
});

describe('loan repayments move through current accounts', () => {
  function addLoan(world: World, resident: Resident, amount: number, daysElapsed = 0): ActiveLoan {
    const loan: ActiveLoan = {
      id: `loan-${resident.id}`,
      borrowerId: resident.id,
      amount: toMoney(amount),
      outstanding: toMoney(amount),
      rateBps: 500,
      termDays: 300,
      assessment: 'medium',
      pricingBand: 'medium',
      approvedDay: 1,
      interestRemainder: 0,
      stressValue: 0.99,
      troubleDayOfTerm: 300,
      baseDefaultChance: 0,
      recoveryMeans: 1,
      recoveryNoise: 1,
      recoveryDelayDays: 30,
      daysElapsed,
      principalRepaid: toMoney(0),
    };
    world.loans.push(loan);
    return loan;
  }

  function loanWorld(): { world: World; resident: Resident } {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const resident = owner(world, 'trades-and-works');
    return { world, resident };
  }

  it('an account with enough covers the whole repayment and deposits fall', () => {
    const { world, resident } = loanWorld();
    addAccount(world, resident, 'current', 5_000_000);
    const loan = addLoan(world, resident, 300_000);
    atDay(world, 3);
    const before = world.savingsAccounts[0]?.balance ?? 0;
    processLoansMidnight(world);
    const after = world.savingsAccounts[0]?.balance ?? 0;
    const dailyPrincipal = Math.floor(300_000 / 300);
    const interest = Math.floor((300_000 * 500) / (10_000 * DAYS_PER_YEAR));
    expect(before - after).toBe(dailyPrincipal + interest);
    expect(world.moneyFlows.repaymentsFromCurrentPence).toBe(dailyPrincipal + interest);
    expect(world.moneyFlows.repaymentShortfalls).toBe(0);
    expect(loan.principalRepaid).toBe(dailyPrincipal);
    expect(ledgerSum(world)).toBe(0);
  });

  it('a short account pays what it has and the rest arrives from outside, counted', () => {
    const { world, resident } = loanWorld();
    addAccount(world, resident, 'current', 100);
    const loan = addLoan(world, resident, 300_000);
    atDay(world, 3);
    processLoansMidnight(world);
    const dailyPrincipal = Math.floor(300_000 / 300);
    const interest = Math.floor((300_000 * 500) / (10_000 * DAYS_PER_YEAR));
    expect(world.moneyFlows.repaymentsFromCurrentPence).toBe(100);
    expect(world.moneyFlows.repaymentShortfalls).toBe(1);
    expect(world.moneyFlows.repaymentShortfallPence).toBe(dailyPrincipal + interest - 100);
    // The loan still progresses in full.
    expect(loan.principalRepaid).toBe(dailyPrincipal);
    expect(world.savingsAccounts[0]?.balance).toBe(0);
    expect(ledgerSum(world)).toBe(0);
  });

  it('a borrower with no current account repays entirely from outside, uncounted as a shortfall', () => {
    const { world, resident } = loanWorld();
    const loan = addLoan(world, resident, 300_000);
    atDay(world, 3);
    processLoansMidnight(world);
    expect(world.moneyFlows.repaymentsFromCurrentPence).toBe(0);
    expect(world.moneyFlows.repaymentShortfalls).toBe(0);
    expect(loan.principalRepaid).toBe(Math.floor(300_000 / 300));
    expect(ledgerSum(world)).toBe(0);
  });

  it('the final repayment settles the loan through the account and closes it', () => {
    const { world, resident } = loanWorld();
    addAccount(world, resident, 'current', 5_000_000);
    addLoan(world, resident, 300_000, 299);
    atDay(world, 3);
    processLoansMidnight(world);
    expect(world.loans).toHaveLength(0);
    expect(world.moneyFlows.repaymentsFromCurrentPence).toBeGreaterThan(0);
    expect(ledgerSum(world)).toBe(0);
  });
});

describe('Castlegate repayments drain your bank', () => {
  it('a Castlegate loan to your customer takes the repayment from their current account and the reserves', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const resident = owner(world, 'trades-and-works');
    addAccount(world, resident, 'current', 5_000_000);
    world.town.rival.loans.push({
      id: 'rival-loan-1',
      borrowerId: resident.id,
      amount: toMoney(300_000),
      outstanding: toMoney(300_000),
      rateBps: 500,
      termDays: 300,
      band: 'low',
      approvedDay: 1,
      stressValue: 0.99,
      troubleDayOfTerm: 300,
      baseDefaultChance: 0,
      daysElapsed: 0,
      principalRepaid: toMoney(0),
    });
    atDay(world, 3);
    const reservesBefore = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    const balanceBefore = world.savingsAccounts[0]?.balance ?? 0;
    processRivalLoansMidnight(world);
    const paid = balanceBefore - (world.savingsAccounts[0]?.balance ?? 0);
    expect(paid).toBeGreaterThan(0);
    expect(world.moneyFlows.rivalRepaymentsOutPence).toBe(paid);
    // Both the deposit and the reserves fell by the same amount: money left.
    const reservesAfter = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    expect(reservesBefore - reservesAfter).toBe(paid);
    expect(ledgerSum(world)).toBe(0);
  });

  it('a customer of Castlegate with no account here pays nothing through your bank', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const resident = world.town.residents.find((candidate) => candidate.bank === 'castlegate');
    if (resident === undefined) throw new Error('no Castlegate resident in the register');
    world.town.rival.loans.push({
      id: 'rival-loan-2',
      borrowerId: resident.id,
      amount: toMoney(300_000),
      outstanding: toMoney(300_000),
      rateBps: 500,
      termDays: 300,
      band: 'low',
      approvedDay: 1,
      stressValue: 0.99,
      troubleDayOfTerm: 300,
      baseDefaultChance: 0,
      daysElapsed: 0,
      principalRepaid: toMoney(0),
    });
    atDay(world, 3);
    processRivalLoansMidnight(world);
    expect(world.moneyFlows.rivalRepaymentsOutPence).toBe(0);
    // The loan still progresses: the society is paid from elsewhere.
    expect(world.town.rival.loans[0]?.principalRepaid).toBe(Math.floor(300_000 / 300));
    expect(ledgerSum(world)).toBe(0);
  });
});

describe('reasoned money visits', () => {
  it('plans cash pay-ins on payday with concrete amounts', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const trades = owner(world, 'trades-and-works');
    addAccount(world, trades, 'current', 500_000);
    atDay(world, 2); // Friday payday
    const visits = planMoneyVisits(world, () => 10 * 60);
    const payin = visits.find((visit) => visit.kind === 'cash-payin');
    // Trades pay is part cash: someone is in on Friday to pay it in.
    expect(payin).toBeDefined();
    expect(payin?.amountPence ?? 0).toBeGreaterThan(0);
    expect(payin?.product).toBe('current');
    // Every planned visit carries a concrete amount worth the trip.
    for (const visit of visits) {
      expect(['cash-draw', 'cash-payin', 'savings-withdrawal']).toContain(visit.kind);
      expect(visit.amountPence ?? 0).toBeGreaterThanOrEqual(1_500);
    }
  });

  it('a cash draw is capped by what the account holds', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const farmer = owner(world, 'farming');
    // Nearly empty: the fortnight's cash need is far more than this.
    addAccount(world, farmer, 'current', 2_000);
    expect(dailySpendPence(farmer) * 15).toBeGreaterThan(2_000);
    let sawCapped = false;
    // Monthly payers draw on the 2nd and the 17th.
    for (const day of [33, 48]) {
      expect(calendarParts(day).dayOfMonth === 2 || calendarParts(day).dayOfMonth === 17).toBe(
        true,
      );
      atDay(world, day);
      const visits = planMoneyVisits(world, () => 10 * 60);
      for (const visit of visits) {
        if (visit.kind === 'cash-draw') {
          sawCapped = true;
          expect(visit.amountPence ?? 0).toBeLessThanOrEqual(2_000);
        }
      }
    }
    expect(sawCapped).toBe(true);
  });

  it('never double-books an account already inside the branch', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const trades = owner(world, 'trades-and-works');
    const accountId = addAccount(world, trades, 'current', 500_000);
    // A customer for this account is inside right now.
    world.branches[0].customers.push({ accountId } as never);
    atDay(world, 2);
    const visits = planMoneyVisits(world, () => 10 * 60);
    expect(visits.some((visit) => visit.accountId === accountId)).toBe(false);
  });
});

describe('the money system over a simulated fortnight', () => {
  it('moves wages in and spending out through reserves, keeping the ledger at zero', () => {
    const world = createWorld({ seed: 8, startingCash: 500_000_000 });
    send(world, { type: 'service.set', service: 'current', enabled: true });
    const borrowers: Resident[] = [];
    for (let index = 0; index < 20; index += 1) {
      const resident = allocateResidentOwner(world);
      addAccount(world, resident, 'current', 20_000);
      addAccount(world, resident, 'savings', 50_000);
      borrowers.push(resident);
    }
    // One borrower carries a loan, so the fortnight exercises repayments too.
    const borrower = borrowers[0];
    if (borrower === undefined) throw new Error('no borrower allocated');
    world.loans.push({
      id: 'loan-fortnight',
      borrowerId: borrower.id,
      amount: toMoney(100_000),
      outstanding: toMoney(100_000),
      rateBps: 500,
      termDays: 300,
      assessment: 'medium',
      pricingBand: 'medium',
      approvedDay: 1,
      interestRemainder: 0,
      stressValue: 0.99,
      troubleDayOfTerm: 300,
      baseDefaultChance: 0,
      recoveryMeans: 1,
      recoveryNoise: 1,
      recoveryDelayDays: 30,
      daysElapsed: 0,
      principalRepaid: toMoney(0),
    });
    // Step a day at a time and watch for a current account hitting zero:
    // the non-vacuity evidence the brief asks for, since end-state balances
    // would hide mid-run zeros refilled by the next payday.
    let sawZero = false;
    for (let day = 0; day < 14; day += 1) {
      for (let tick = 0; tick < 1440; tick += 1) step(world);
      if (
        world.savingsAccounts.some(
          (account) => account.product === 'current' && account.balance === 0,
        )
      ) {
        sawZero = true;
      }
    }
    // All four money movements really happened — pay, spending, standing
    // orders and a repayment through a current account.
    expect(world.moneyFlows.wagesPence['trades-and-works']).toBeGreaterThan(0);
    expect(
      world.moneyFlows.spentOnBillsPence + world.moneyFlows.spentOnShoppingPence,
    ).toBeGreaterThan(0);
    expect(
      world.moneyFlows.standingOrdersInternalPence +
        world.moneyFlows.standingOrdersElsewherePence +
        world.moneyFlows.standingOrdersExternalPence,
    ).toBeGreaterThan(0);
    expect(world.moneyFlows.repaymentsFromCurrentPence).toBeGreaterThan(0);
    // Every account balance is still non-negative, and the books balance
    // exactly at the end of it all.
    for (const account of world.savingsAccounts) {
      expect(account.balance).toBeGreaterThanOrEqual(0);
    }
    expect(sawZero).toBe(true);
    expect(ledgerSum(world)).toBe(0);
  });

  it('serialises and deserialises the money state byte-identically', () => {
    const world = createWorld({ seed: 8, startingCash: 500_000_000 });
    send(world, { type: 'service.set', service: 'current', enabled: true });
    const resident = allocateResidentOwner(world);
    addAccount(world, resident, 'current', 20_000);
    for (let tick = 0; tick < 1440 * 2; tick += 1) step(world);
    const before = serialise(world);
    const restored = deserialise(before);
    expect(serialise(restored)).toBe(before);
  });
});

describe('stateless variation draws no stream', () => {
  it('the unit hash is deterministic and inside [0, 1)', () => {
    for (const [seed, a, b, c] of [
      [1, 11, 42, 7],
      [999, 15, 3, 800],
      [5, 31, 77, 365],
    ] as const) {
      const first = unitHash(seed, a, b, c);
      expect(first).toBe(unitHash(seed, a, b, c));
      expect(first).toBeGreaterThanOrEqual(0);
      expect(first).toBeLessThan(1);
    }
    // Different inputs give different draws (at least sometimes).
    expect(unitHash(1, 11, 42, 7)).not.toBe(unitHash(1, 11, 43, 7));
  });

  it('pay variation does not consume the world prng streams', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const reference = createWorld({ seed: 5, startingCash: 500_000_000 });
    const trades = owner(world, 'trades-and-works');
    const prngBefore = JSON.stringify(world.prng);
    for (let day = 2; day < 40; day += 1) {
      payForDay(world, trades, day);
    }
    expect(JSON.stringify(world.prng)).toBe(prngBefore);
    expect(JSON.stringify(world.prng)).toBe(JSON.stringify(reference.prng));
  });
});
