import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  cashSavingPlan,
  cashSavingVisitPence,
  completeCustomerTransaction,
  createWorld,
  dailyRepaymentsByBorrower,
  dailySpendPence,
  deserialise,
  formatCalendarDate,
  getActiveBranch,
  getBranchOpeningChecklist,
  isPayday,
  payForDay,
  planMoneyVisits,
  postTransaction,
  processResidentMoneyMidnight,
  RESIDENT_MONEY_RULES,
  savingsRateFactor,
  serialise,
  step,
  toMoney,
  type ActiveLoan,
  type Command,
  type Customer,
  type Livelihood,
  type Resident,
  type World,
} from '@reserve/sim';

import { buildPaceBank } from '../scripts/paceBank.ts';
import { customerHoverText, possessivePronoun } from '../packages/game/src/previewText';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function owner(world: World, livelihood: Livelihood): Resident {
  const resident = world.town.residents.find(
    (candidate) =>
      candidate.bank === 'castlegate' &&
      candidate.person.livelihood === livelihood &&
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
  const id = `account-${world.nextSavingsAccountNumber}`;
  world.nextSavingsAccountNumber += 1;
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
    const result = postTransaction(world.ledger, world.tick, 'Test opening deposit', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(balance) },
      {
        accountId: product === 'current' ? ACCOUNT_IDS.currentDeposits : ACCOUNT_IDS.deposits,
        amount: toMoney(-balance),
      },
    ]);
    expect(result.ok).toBe(true);
  }
  return id;
}

function addLoan(
  world: World,
  resident: Resident,
  amount: number,
  termDays: number,
  id = `loan-${resident.id}`,
): ActiveLoan {
  const loan: ActiveLoan = {
    id,
    borrowerId: resident.id,
    amount: toMoney(amount),
    outstanding: toMoney(amount),
    rateBps: 500,
    termDays,
    assessment: 'medium',
    pricingBand: 'medium',
    approvedDay: 1,
    interestRemainder: 0,
    stressValue: 0.99,
    troubleDayOfTerm: termDays,
    baseDefaultChance: 0,
    recoveryMeans: 1,
    recoveryNoise: 1,
    recoveryDelayDays: 30,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
  };
  world.loans.push(loan);
  return loan;
}

function atDay(world: World, day: number): void {
  world.tick = (day - 1) * 1440;
}

function spentTotal(world: World): number {
  return world.moneyFlows.spentOnBillsPence + world.moneyFlows.spentOnShoppingPence;
}

function ledgerSum(world: World): number {
  return Object.values(world.ledger.balances).reduce((total, balance) => total + balance, 0);
}

describe('borrowers budget for their repayments', () => {
  function pair(): { without: World; withLoan: World; resident: Resident; repay: number } {
    const without = createWorld({ seed: 5, startingCash: 500_000_000 });
    const withLoan = createWorld({ seed: 5, startingCash: 500_000_000 });
    const resident = owner(without, 'trades-and-works');
    const twin = withLoan.town.residents.find((candidate) => candidate.id === resident.id);
    if (twin === undefined) throw new Error('twin resident missing');
    twin.bank = 'you';
    addAccount(without, resident, 'current', 300_000);
    addAccount(withLoan, twin, 'current', 300_000);
    addLoan(withLoan, twin, 200_000, 100);
    const repay = dailyRepaymentsByBorrower(withLoan).get(resident.id) ?? 0;
    return { without, withLoan, resident, repay };
  }

  it('a borrower spends less than the same resident without a loan, by the repayment', () => {
    const { without, withLoan, resident, repay } = pair();
    expect(repay).toBeGreaterThan(0);
    const normal = dailySpendPence(resident);
    expect(dailySpendPence(resident, repay)).toBe(normal - repay);
    // Day 3 is a Saturday: no payday, no standing order, only the day's spending.
    atDay(without, 3);
    atDay(withLoan, 3);
    processResidentMoneyMidnight(without);
    processResidentMoneyMidnight(withLoan);
    const cashShare = RESIDENT_MONEY_RULES.cashSpendShare['trades-and-works'];
    const cardPart = (daily: number): number => daily - Math.floor(daily * cashShare);
    expect(spentTotal(without)).toBe(cardPart(normal));
    expect(spentTotal(withLoan)).toBe(cardPart(normal - repay));
    expect(spentTotal(withLoan)).toBeLessThan(spentTotal(without));
  });

  it('a borrower does not spend the repayments that fall due before payday', () => {
    const { without, withLoan, repay } = pair();
    const account = withLoan.savingsAccounts[0];
    const bare = without.savingsAccounts[0];
    if (account === undefined || bare === undefined) throw new Error('fixture accounts missing');
    // Day 3 is the day after the weekly payday: six more nightly repayments
    // fall due before pay lands again. The account holds three of them, so
    // tonight's alone would leave plenty to spend — but the loan comes first,
    // and spending it all now means shortfalls before Friday.
    expect(repay * 3).toBeGreaterThan(repay);
    account.balance = toMoney(repay * 3);
    bare.balance = toMoney(repay * 3);
    atDay(without, 3);
    atDay(withLoan, 3);
    processResidentMoneyMidnight(without);
    processResidentMoneyMidnight(withLoan);
    expect(spentTotal(withLoan)).toBe(0);
    expect(account.balance).toBe(repay * 3);
    expect(spentTotal(without)).toBeGreaterThan(0);
  });

  it('a borrower whose account holds only the repayment spends nothing from it', () => {
    const { without, withLoan, repay } = pair();
    const account = withLoan.savingsAccounts[0];
    const bare = without.savingsAccounts[0];
    if (account === undefined || bare === undefined) throw new Error('fixture accounts missing');
    account.balance = toMoney(repay);
    bare.balance = toMoney(repay);
    atDay(without, 3);
    atDay(withLoan, 3);
    processResidentMoneyMidnight(without);
    processResidentMoneyMidnight(withLoan);
    // The loan comes first: what is needed for tonight's repayment is not spent.
    expect(spentTotal(withLoan)).toBe(0);
    expect(account.balance).toBe(repay);
    expect(spentTotal(without)).toBeGreaterThan(0);
  });

  function runBorrower(amount: number, termDays: number, days: number): World {
    const world = createWorld({ seed: 8, startingCash: 500_000_000 });
    buildPaceBank(world, true, { completeLoanDesk: true, tellerCount: 2 });
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 3_000_000,
      maxVaultPence: 6_000_000,
    });
    const people: Resident[] = [];
    for (let index = 0; index < 6; index += 1) {
      const resident = owner(world, 'trades-and-works');
      addAccount(world, resident, 'current', 40_000);
      addAccount(world, resident, 'savings', 50_000);
      people.push(resident);
    }
    const borrower = people[0];
    if (borrower === undefined) throw new Error('no borrower');
    addLoan(world, borrower, amount, termDays);
    for (let tick = 0; tick < 1440 * days; tick += 1) step(world);
    return world;
  }

  it('over weeks of real repayments an affordable borrower almost never falls short', () => {
    const world = runBorrower(150_000, 84, 35);
    const flows = world.moneyFlows;
    // Repayments really happened, every day, through the current account.
    expect(flows.repaymentsDue).toBeGreaterThanOrEqual(30);
    expect(flows.repaymentsFromCurrentPence).toBeGreaterThan(0);
    // And the shortfalls — repayments the account could not cover — are rare.
    expect(flows.repaymentShortfalls).toBeLessThanOrEqual(Math.floor(flows.repaymentsDue / 10));
    expect(ledgerSum(world)).toBe(0);
  }, 120_000);

  it('a loan larger than the borrower can ever repay from pay still shows as shortfalls', () => {
    // £8,300 over 56 days is about three times a tradesperson's whole income:
    // budgeting cannot create money, so the shortfall is counted, not hidden.
    const world = runBorrower(830_000, 56, 35);
    const flows = world.moneyFlows;
    expect(flows.repaymentsDue).toBeGreaterThanOrEqual(30);
    expect(flows.repaymentShortfalls).toBeGreaterThan(Math.floor(flows.repaymentsDue / 2));
    expect(flows.repaymentShortfallPence).toBeGreaterThan(0);
  }, 120_000);
});

describe('cash savers pay in at the counter', () => {
  function saver(livelihood: Livelihood): { world: World; resident: Resident; savingsId: string } {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const resident = owner(world, livelihood);
    const savingsId = addAccount(world, resident, 'savings', 100_000);
    return { world, resident, savingsId };
  }

  it('plans several weeks of the cash part of the saving as one counter pay-in, now and then', () => {
    const { world, resident, savingsId } = saver('trades-and-works');
    const plan = cashSavingPlan(world, resident, 0);
    expect(plan).not.toBeNull();
    if (plan === null) return;
    // Small amounts build up: one weekly saving is not worth the trip alone.
    expect(plan.perPayday).toBeLessThan(RESIDENT_MONEY_RULES.minVisitPence);
    expect(plan.every).toBeGreaterThanOrEqual(2);
    const tripDays: number[] = [];
    const cycles = 20;
    for (let day = 2; day < 2 + 7 * plan.every * cycles; day += 1) {
      const brought = cashSavingVisitPence(world, resident, plan, day);
      if (brought === 0) continue;
      tripDays.push(day);
      expect(brought).toBe(plan.perPayday * plan.every);
      expect(brought).toBeGreaterThanOrEqual(RESIDENT_MONEY_RULES.minVisitPence);
      atDay(world, day);
      const planned = planMoneyVisits(world, () => 10 * 60).filter(
        (visit) => visit.accountId === savingsId && visit.kind === 'saving-payin',
      );
      expect(planned).toHaveLength(1);
      expect(planned[0]?.amountPence).toBe(brought);
      expect(planned[0]?.product).toBe('savings');
    }
    // One trip per accumulation cycle, not one a week.
    expect(tripDays.length).toBeGreaterThanOrEqual(cycles - 1);
    expect(tripDays.length).toBeLessThanOrEqual(cycles);
    for (let index = 1; index < tripDays.length; index += 1) {
      const gap = (tripDays[index] ?? 0) - (tripDays[index - 1] ?? 0);
      expect(gap).toBeGreaterThanOrEqual(7 * plan.every - 2);
      expect(gap).toBeLessThanOrEqual(7 * plan.every + 2);
    }
    // Every trip day is a payday or one of the two days after it.
    for (const day of tripDays) {
      const paydayNear = [0, 1, 2].some((back) => isPayday('trades-and-works', day - back));
      expect(paydayNear).toBe(true);
    }
  });

  it('the rest of the saving still moves by standing order, and the cash part does not', () => {
    const world = createWorld({ seed: 5, startingCash: 500_000_000 });
    const resident = owner(world, 'trades-and-works');
    const currentId = addAccount(world, resident, 'current', 600_000);
    addAccount(world, resident, 'savings', 100_000);
    const savings = world.savingsAccounts.find(
      (account) => account.residentId === resident.id && account.product === 'savings',
    );
    const current = world.savingsAccounts.find((account) => account.id === currentId);
    if (savings === undefined || current === undefined) throw new Error('fixture missing');
    const plan = cashSavingPlan(world, resident, 0);
    expect(plan).not.toBeNull();
    atDay(world, 2); // Friday payday
    const pay = payForDay(world, resident, 2);
    expect(pay).toBeGreaterThan(0);
    const cashShare = RESIDENT_MONEY_RULES.cashPayShare['trades-and-works'];
    const buffer = Math.floor(
      Math.floor(dailySpendPence(resident) * 7) * RESIDENT_MONEY_RULES.standingOrderBufferShare,
    );
    const electronic = pay - Math.floor(pay * cashShare);
    const excess = Math.max(0, 600_000 + electronic - buffer);
    const personality = resident.person.personality;
    const wanted = Math.floor(
      excess * RESIDENT_MONEY_RULES.savingShare[personality] * (1 - cashShare),
    );
    const expected = Math.min(excess, Math.floor(wanted * savingsRateFactor(world, personality)));
    const wantedAllElectronic = Math.floor(excess * RESIDENT_MONEY_RULES.savingShare[personality]);
    processResidentMoneyMidnight(world);
    expect(savings.balance - 100_000).toBe(expected);
    expect(expected).toBeGreaterThan(0);
    // Strictly less than the old all-electronic order: the cash share waits
    // for the counter instead.
    expect(expected).toBeLessThan(
      Math.min(excess, Math.floor(wantedAllElectronic * savingsRateFactor(world, personality))),
    );
    // And the cash pay-in to the current account is net of the cash saving.
    const payin = planMoneyVisits(world, () => 10 * 60).find(
      (visit) => visit.accountId === currentId && visit.kind === 'cash-payin',
    );
    const cashPay = Math.floor(pay * cashShare);
    const saved = plan?.perPayday ?? 0;
    expect(saved).toBeGreaterThan(0);
    expect(payin?.amountPence ?? 0).toBe(
      cashPay - saved >= RESIDENT_MONEY_RULES.minVisitPence ? cashPay - saved : 0,
    );
  });

  it('a public-jobs saver is paid no cash, so brings none in', () => {
    const { world, resident } = saver('public-jobs');
    expect(cashSavingPlan(world, resident, 0)).toBeNull();
  });

  it('serving the visit pays the cash into the savings account and the books balance', () => {
    const { world, resident, savingsId } = saver('trades-and-works');
    const plan = cashSavingPlan(world, resident, 0);
    expect(plan).not.toBeNull();
    const amount = (plan?.perPayday ?? 0) * (plan?.every ?? 0);
    expect(amount).toBeGreaterThan(0);
    const branch = getActiveBranch(world);
    const account = world.savingsAccounts.find((candidate) => candidate.id === savingsId);
    if (account === undefined) throw new Error('account missing');
    const before = account.balance;
    completeCustomerTransaction(world, branch, {
      visitType: 'saving-payin',
      product: 'savings',
      transactionType: 'deposit',
      transactionAmount: toMoney(amount),
      accountId: savingsId,
      residentId: resident.id,
      person: resident.person,
    } as unknown as Customer);
    expect(account.balance).toBe(before + amount);
    expect(world.moneyFlows.savingPaidInPence).toBe(amount);
    expect(ledgerSum(world)).toBe(0);
  });
});

describe('new games open with current accounts on', () => {
  it('a new world has savings and current accounts on and personal loans off', () => {
    const world = createWorld({ seed: 3, startingCash: 100_000_000 });
    expect(world.services).toEqual({ savings: true, current: true, 'personal-loans': false });
  });

  it('an older save keeps whatever its services were', () => {
    const world = createWorld({ seed: 3, startingCash: 100_000_000 });
    send(world, { type: 'service.set', service: 'current', enabled: false });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    const restored = deserialise(serialise(world));
    expect(restored.services).toEqual({ savings: true, current: false, 'personal-loans': true });
    // And the other way: a save made with current accounts on keeps them on.
    const on = deserialise(serialise(createWorld({ seed: 4, startingCash: 100_000_000 })));
    expect(on.services.current).toBe(true);
  });

  it('the opening checklist says what is on and what is off', () => {
    const world = createWorld({ seed: 3, startingCash: 100_000_000 });
    const item = getBranchOpeningChecklist(world, getActiveBranch(world)).items.find(
      (candidate) => candidate.id === 'services',
    );
    expect(item?.required).toBe(false);
    expect(item?.text).toBe(
      'services: savings accounts and current accounts are on, personal loans is off — change them in Services',
    );
    send(world, { type: 'service.set', service: 'current', enabled: false });
    const after = getBranchOpeningChecklist(world, getActiveBranch(world)).items.find(
      (candidate) => candidate.id === 'services',
    );
    expect(after?.text).toContain('savings accounts is on');
    expect(after?.text).toContain('current accounts and personal loans are off');
  });
});

describe('savers drop in now and then', () => {
  it('drop in at the chosen rate over many days, paying a little in or only checking', () => {
    const world = createWorld({ seed: 6, startingCash: 500_000_000 });
    const savers = 150;
    for (let index = 0; index < savers; index += 1) {
      // Public-jobs savers are paid no cash and hold too little for a big
      // withdrawal, so every planned visit is a drop-in.
      const resident = owner(world, 'public-jobs');
      addAccount(world, resident, 'savings', 10_000);
    }
    const days = 200;
    let payIns = 0;
    let checks = 0;
    let other = 0;
    for (let day = 1; day <= days; day += 1) {
      atDay(world, day);
      for (const visit of planMoneyVisits(world, () => 10 * 60)) {
        if (visit.kind === 'drop-in') {
          payIns += 1;
          const amount = visit.amountPence ?? 0;
          expect(amount).toBeGreaterThanOrEqual(RESIDENT_MONEY_RULES.dropInPayInMinPence);
          expect(amount).toBeLessThanOrEqual(
            RESIDENT_MONEY_RULES.dropInPayInMinPence + RESIDENT_MONEY_RULES.dropInPayInSpanPence,
          );
          expect(amount % 100).toBe(0);
        } else if (visit.kind === 'balance-check') {
          checks += 1;
          expect(visit.amountPence).toBeUndefined();
        } else {
          other += 1;
        }
      }
    }
    const dropIns = payIns + checks;
    // The rate is pinned in absolute terms, not scaled off the constant under
    // test: the chosen design value is one drop-in per saver per 40 days, and
    // halving or doubling it must fail here. The band is the noise a seeded
    // 150-saver, 200-day sample actually shows.
    const rate = dropIns / (savers * days);
    expect(other).toBe(0);
    expect(rate).toBeGreaterThan(0.021);
    expect(rate).toBeLessThan(0.029);
    expect(payIns / dropIns).toBeGreaterThan(0.4);
    expect(payIns / dropIns).toBeLessThan(0.6);
  });

  it('a balance check moves no money and a drop-in pays in what it says', () => {
    const world = createWorld({ seed: 6, startingCash: 500_000_000 });
    const resident = owner(world, 'public-jobs');
    const accountId = addAccount(world, resident, 'savings', 10_000);
    const account = world.savingsAccounts.find((candidate) => candidate.id === accountId);
    if (account === undefined) throw new Error('account missing');
    const branch = getActiveBranch(world);
    const visit = (
      visitType: 'balance-check' | 'drop-in',
      amount: number,
    ): Parameters<typeof completeCustomerTransaction>[2] =>
      ({
        visitType,
        product: 'savings',
        transactionType: 'deposit',
        transactionAmount: toMoney(amount),
        accountId,
        residentId: resident.id,
        person: resident.person,
      }) as unknown as Customer;
    const ledgerBefore = JSON.stringify(world.ledger.balances);
    const transactionsBefore = world.ledger.transactions.length;
    completeCustomerTransaction(world, branch, visit('balance-check', 0));
    expect(JSON.stringify(world.ledger.balances)).toBe(ledgerBefore);
    expect(world.ledger.transactions).toHaveLength(transactionsBefore);
    expect(account.balance).toBe(10_000);
    expect(world.moneyFlows.balanceChecks).toBe(1);
    completeCustomerTransaction(world, branch, visit('drop-in', 2_000));
    expect(account.balance).toBe(12_000);
    expect(world.moneyFlows.dropInPaidInPence).toBe(2_000);
    expect(world.moneyFlows.balanceChecks).toBe(1);
    expect(ledgerSum(world)).toBe(0);
  });
});

describe('every visitor shows their errand on hover', () => {
  it('knows a pronoun for every name the register can draw', () => {
    const world = createWorld({ seed: 11, startingCash: 100_000_000 });
    const firstNames = new Set(
      world.town.residents.map((resident) => resident.person.name.split(' ')[0] ?? ''),
    );
    expect(firstNames.size).toBeGreaterThan(40);
    for (const name of firstNames) {
      expect(['her', 'his']).toContain(possessivePronoun(name));
    }
    expect(possessivePronoun('Rose Baker')).toBe('her');
    expect(possessivePronoun('Walter Baker')).toBe('his');
    expect(possessivePronoun('Zed Baker')).toBe('their');
  });

  const person = {
    name: 'Rose Baker',
    personality: 'ordinary',
    livelihood: 'trades-and-works',
  } as const;
  const details = (visitType: Customer['visitType'], amount: number, extra: object = {}) => ({
    status: 'queuing' as const,
    waitedTicks: 2,
    transactionType: 'deposit' as const,
    transactionAmount: toMoney(amount),
    visitType,
    product: 'savings' as const,
    person,
    ...extra,
  });

  it('puts the errand directly under the name, before the status', () => {
    const lines = customerHoverText(details('balance-check', 0), 'content').split('\n');
    expect(lines).toEqual([
      'Rose Baker — ordinary — content',
      'Checking her balance',
      'queuing 2 min',
    ]);
  });

  it('writes one short line with the real amount, pronoun and dd/mm/yy date', () => {
    const errand = (text: string): string => text.split('\n')[1] ?? '';
    expect(errand(customerHoverText(details('joiner', 10_000, { transactionType: 'open' })))).toBe(
      'Opening a savings account with £100.00',
    );
    expect(
      errand(
        customerHoverText(
          details('leaver', 123_400, { transactionType: 'close', product: 'current' }),
        ),
      ),
    ).toBe('Closing her current account (£1,234.00)');
    expect(
      errand(
        customerHoverText(details('loan', 400_000, { transactionType: 'none', product: null })),
      ),
    ).toBe('Applying for a £4,000 loan');
    expect(
      errand(customerHoverText(details('part-move', 25_000, { transactionType: 'withdraw' }))),
    ).toBe('Moving £250.00 of her savings to Castlegate');
    expect(
      errand(
        customerHoverText(
          details('collection', 250_000, { transactionType: 'withdraw', bookedDay: 34 }),
        ),
      ),
    ).toBe(`Collecting £2,500.00 booked on ${formatCalendarDate(34)}`);
    expect(formatCalendarDate(34)).toMatch(/^\d\d\/\d\d\/\d\d$/);
    expect(errand(customerHoverText(details('saving-payin', 12_000)))).toBe(
      'Paying in £120.00 of savings',
    );
    expect(errand(customerHoverText(details('drop-in', 800)))).toBe('Paying in £8.00 of cash');
    expect(
      errand(
        customerHoverText(details('savings-withdrawal', 620_000, { transactionType: 'withdraw' })),
      ),
    ).toBe('Withdrawing £6,200.00 from savings');
  });

  it('in a long run every kind of visit occurs, and each one’s hover text matches its visit', () => {
    const world = createWorld({ seed: 21, startingCash: 500_000_000 });
    buildPaceBank(world, true, { completeLoanDesk: true, tellerCount: 2 });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 3_000_000,
      maxVaultPence: 6_000_000,
    });
    send(world, { type: 'cash.set-notice-threshold', enabled: true, thresholdPence: 200_000 });
    // A thin rate keeps Castlegate attractive, so some savers move part of
    // their savings there.
    send(world, { type: 'savings.set-rate', rateBps: 100 });
    const seen = new Map<string, number>();
    const mismatches: string[] = [];
    const expectedPattern: Record<Customer['visitType'], RegExp> = {
      joiner: /^Opening a (savings|current) account with £[\d,]+\.\d\d$/,
      leaver: /^Closing (her|his|their) (savings|current) account \(£[\d,]+\.\d\d\)$/,
      loan: /^Applying for a £[\d,]+ loan$/,
      collection:
        /^Collecting (her|his|their closing balance of )?.*£[\d,]+\.\d\d( booked on \d\d\/\d\d\/\d\d)?$/,
      'part-move': /^Moving £[\d,]+\.\d\d of (her|his|their) savings to Castlegate$/,
      'cash-draw': /^Taking out £[\d,]+\.\d\d cash for the week$/,
      'cash-payin': /^Paying in £[\d,]+\.\d\d of cash wages$/,
      'saving-payin': /^Paying in £[\d,]+\.\d\d of savings$/,
      'drop-in': /^Paying in £[\d,]+\.\d\d of cash$/,
      'balance-check': /^Checking (her|his|their) balance$/,
      'savings-withdrawal': /^Withdrawing £[\d,]+\.\d\d from savings$/,
    };
    const lastDay = 150;
    for (let tick = 0; tick < lastDay * 1440; tick += 1) {
      step(world);
      if (tick % 1440 === 480) {
        // Keep the counter staffed and supplied so the run stays busy.
        const branch = getActiveBranch(world);
        if (
          branch.staff.filter((member) => member.role === 'loan-officer' && !member.fired)
            .length === 0
        ) {
          send(world, { type: 'staff.hire', role: 'loan-officer' });
        }
      }
      for (const branch of world.branches) {
        for (const customer of branch.customers) {
          const booking = branch.withdrawalBookings.find(
            (candidate) => candidate.accountId === customer.accountId,
          );
          const text = customerHoverText({ ...customer, bookedDay: booking?.bookedDay ?? null });
          const lines = text.split('\n');
          const errand = lines[1] ?? '';
          seen.set(customer.visitType, (seen.get(customer.visitType) ?? 0) + 1);
          if (errand === '' || !expectedPattern[customer.visitType].test(errand)) {
            mismatches.push(`${customer.visitType}: ${errand}`);
          }
        }
      }
    }
    expect(mismatches.slice(0, 5)).toEqual([]);
    for (const visitType of Object.keys(expectedPattern)) {
      expect(seen.get(visitType) ?? 0, `no ${visitType} visit ever appeared`).toBeGreaterThan(0);
    }
  }, 600_000);
});
