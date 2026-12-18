/**
 * Wages and spending: where residents' money comes from and goes. Pay arrives
 * by transfer from the rest of the town, on a calendar schedule set by
 * livelihood; spending leaves the same way; spare money moves into savings by
 * standing order; and the few things that need the counter — cash for the
 * week, cash wages paid in, a big purchase from savings — are planned here as
 * visits that carry their reason.
 *
 * Nothing here stores a per-resident number. Pay size comes from the
 * resident's livelihood and hidden means, its week-to-week variation from a
 * stateless hash of the world seed, the resident and the pay period, and the
 * schedule from the calendar. The only new world state is the small tally of
 * cumulative flows the measurement and the tests read back.
 */
import { DAYS_PER_YEAR, LIVELIHOOD_SHOCK_RULES, RESIDENT_MONEY_RULES } from './constants.js';
import { interestYearDays, oneClockEconomy } from './oneClock.js';
import { ACCOUNT_IDS, postTransaction, type LedgerEntry } from './ledger.js';
import { shockCoversDay, type Livelihood } from './livelihoods.js';
import { toMoney } from './money.js';
import type { Personality } from './people.js';
import type { Resident } from './residents.js';
import { calendarParts, worldTimeAtTick } from './time.js';
import {
  getReservesBalance,
  type PendingTownVisit,
  type SavingsAccount,
  type World,
} from './world.js';

export const LIVELIHOOD_EMPLOYER_LABEL: Record<Livelihood, string> = {
  'trades-and-works': 'trades and works',
  'shops-and-market': 'shops and market',
  'public-jobs': 'public jobs',
  farming: 'farming',
};

/** Stateless unit hash in [0, 1): the pay variation draws no stream, so it
 * never perturbs any other randomness and needs no saved state. */
export function unitHash(seed: number, a: number, b: number, c: number): number {
  let h = (seed ^ 0x9e3779b9) | 0;
  for (const part of [a, b, c]) {
    h = Math.imul(h ^ (part | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return (h >>> 0) / 4_294_967_296;
}

export function residentNumber(resident: { id: string }): number {
  return Number(resident.id.slice('resident-'.length)) || 0;
}

export type PayCadence = 'weekly' | 'monthly';

export function payCadence(livelihood: Livelihood): PayCadence {
  return livelihood === 'public-jobs' || livelihood === 'farming' ? 'monthly' : 'weekly';
}

/** Whether pay lands on this day for this livelihood. Weekly groups are paid
 * on Friday, monthly groups on the last day of the calendar month. */
export function isPayday(livelihood: Livelihood, day: number): boolean {
  const parts = calendarParts(day);
  return payCadence(livelihood) === 'weekly'
    ? parts.weekday === RESIDENT_MONEY_RULES.weeklyPayWeekday
    : parts.dayOfMonth === parts.daysInMonth;
}

function meansMultiplier(resident: Resident): number {
  return RESIDENT_MONEY_RULES.meansPayLow + RESIDENT_MONEY_RULES.meansPaySpan * resident.means;
}

/** Pay for one period before anything varies it: livelihood base scaled by
 * the resident's means. */
export function averagePeriodPayPence(resident: Resident): number {
  return Math.floor(
    RESIDENT_MONEY_RULES.basePayPence[resident.person.livelihood] * meansMultiplier(resident),
  );
}

/** Pay landing on `day` (zero when it is not their payday). Variation is by
 * livelihood: steady for public jobs, a small wobble for trades, noticeably
 * better and worse weeks for shops, and seasonal plus luck for farming. A
 * livelihood shock in force cuts its group's pay. */
export function payForDay(world: World, resident: Resident, day: number): number {
  const livelihood = resident.person.livelihood;
  if (!isPayday(livelihood, day)) return 0;
  const parts = calendarParts(day);
  const rules = RESIDENT_MONEY_RULES;
  const seed = world.seed;
  const who = residentNumber(resident);
  const absoluteMonth = parts.year * 12 + parts.month;
  const weekIndex = Math.floor((day - 1 + 3) / 7);
  let variation = 1;
  if (livelihood === 'trades-and-works') {
    variation = 1 + (unitHash(seed, 11, who, weekIndex) * 2 - 1) * rules.tradesWobble;
  } else if (livelihood === 'shops-and-market') {
    const town = rules.shopsWeekLow + unitHash(seed, 12, weekIndex, 0) * rules.shopsWeekSpan;
    const own = 1 + (unitHash(seed, 13, who, weekIndex) * 2 - 1) * rules.shopsOwnWobble;
    variation = town * own;
  } else if (livelihood === 'farming') {
    const season = rules.farmingSeason[parts.month - 1] ?? 1;
    const town = 1 + (unitHash(seed, 14, absoluteMonth, 0) * 2 - 1) * rules.farmingTownLuck;
    const own = 1 + (unitHash(seed, 15, who, absoluteMonth) * 2 - 1) * rules.farmingOwnLuck;
    variation = season * town * own;
  }
  let pay = averagePeriodPayPence(resident) * variation;
  if (
    shockCoversDay(world.livelihoodShocks.shock, day, LIVELIHOOD_SHOCK_RULES.shockDurationDays) &&
    world.livelihoodShocks.shock?.group === livelihood
  ) {
    pay *= 1 - rules.shockPayCut;
  }
  return Math.max(0, Math.floor(pay));
}

function periodDays(livelihood: Livelihood): number {
  return payCadence(livelihood) === 'weekly' ? 7 : 30.4;
}

/** One daily spend per person, sized from their average pay — people smooth
 * their spending across lean and fat pay periods. A borrower's loan comes
 * first: what they spend is their normal spending less the day's repayment,
 * never below zero. */
export function dailySpendPence(resident: Resident, repaymentPence = 0): number {
  const livelihood = resident.person.livelihood;
  const perDay = averagePeriodPayPence(resident) / periodDays(livelihood);
  const normal = Math.floor(perDay * RESIDENT_MONEY_RULES.spendShare[resident.person.personality]);
  return Math.max(0, normal - repaymentPence);
}

/** What leaves the account over one pay period: the normal spending, or the
 * loan repayments when those are bigger. The standing-order buffer and the
 * savings-only residents' spare money are both measured against it. */
function periodOutflowPence(resident: Resident, repaymentPence: number): number {
  const normal = dailySpendPence(resident);
  return Math.floor(Math.max(normal, repaymentPence) * periodDays(resident.person.livelihood));
}

/** Days from `day` to the next payday strictly after it. On a payday itself
 * this is the whole period ahead, because the pay that landed today has to
 * last until the next one. */
function daysToNextPayday(livelihood: Livelihood, day: number): number {
  let ahead = day + 1;
  while (!isPayday(livelihood, ahead)) ahead += 1;
  return ahead - day;
}

/** The repayment money a borrower must not let leave the account: tonight's
 * debit and every night's until pay next lands, when wages arrive before the
 * debit. Protecting only one night is not budgeting — the account drains to
 * zero mid-period and every repayment shortfalls until payday — so the whole
 * reserve is protected, and spending yields before it does. */
export function repaymentReservePence(resident: Resident, day: number, repayPence: number): number {
  if (repayPence <= 0) return 0;
  return repayPence * daysToNextPayday(resident.person.livelihood, day);
}

/** The repayment each borrower owes on an ordinary day, summed over their
 * loans at either bank: a day's principal plus a day's interest. */
export function dailyRepaymentsByBorrower(world: World): Map<string, number> {
  const owed = new Map<string, number>();
  const add = (
    borrowerId: string | null,
    loan: {
      amount: number;
      termDays: number;
      outstanding: number;
      rateBps: number;
      termMonths?: number;
      nextInstalmentDay?: number;
      unpaidInterestPence?: number;
    },
    day = 0,
  ): void => {
    if (borrowerId === null) return;
    // Prototype: the obligation is the coming instalment — principal share
    // plus everything accrued — spread over the days left until it debits,
    // so the reserve machinery builds the money up in time. Default game:
    // a day's principal plus a night's interest.
    if (oneClockEconomy() && loan.termMonths !== undefined) {
      const instalment =
        Math.floor(loan.amount / loan.termMonths) + (loan.unpaidInterestPence ?? 0);
      const daysLeft = Math.max(1, (loan.nextInstalmentDay ?? day + 30) - day);
      owed.set(borrowerId, (owed.get(borrowerId) ?? 0) + Math.ceil(instalment / daysLeft));
      return;
    }
    const due =
      Math.floor(loan.amount / loan.termDays) +
      Math.floor((loan.outstanding * loan.rateBps) / (10_000 * interestYearDays()));
    owed.set(borrowerId, (owed.get(borrowerId) ?? 0) + due);
  };
  const day = worldTimeAtTick(world.tick).day;
  for (const loan of world.loans) add(loan.borrowerId, loan, day);
  for (const loan of world.town.rival.loans) add(loan.borrowerId, loan, day);
  return owed;
}

function cashSpendPence(daily: number, livelihood: Livelihood): number {
  return Math.floor(daily * RESIDENT_MONEY_RULES.cashSpendShare[livelihood]);
}

/** The standing-order rate factor: a better savings rate than Castlegate's
 * base rate means a bigger order, scaled by how much the personality cares
 * about price. It carries over the old holder-visit price tilt. */
export function savingsRateFactor(world: World, personality: Personality): number {
  const points = (world.savingsRateBps - world.town.rivalSavingsRateBps) / 100;
  const rules = RESIDENT_MONEY_RULES;
  const raw = 1 + rules.priceSensitivity[personality] * rules.ratePerPointFactor * points;
  return Math.min(rules.rateFactorMax, Math.max(rules.rateFactorMin, raw));
}

function lastInterestPence(outstanding: number, rateBps: number): number {
  return Math.floor((outstanding * rateBps) / (10_000 * interestYearDays()));
}

/** Daily interest on a Castlegate loan — the society keeps no interest
 * remainder, so this is plain floored arithmetic on the outstanding balance. */
export function rivalLoanDailyInterestPence(outstanding: number, rateBps: number): number {
  return lastInterestPence(outstanding, rateBps);
}

/** Which pay period this is, for pacing visits that happen every few
 * paydays: the week for weekly payers, the calendar month for monthly ones. */
function payPeriodIndex(livelihood: Livelihood, day: number): number {
  const parts = calendarParts(day);
  return payCadence(livelihood) === 'weekly'
    ? Math.floor((day - 1 + 3) / 7)
    : parts.year * 12 + parts.month;
}

export interface CashSavingPlan {
  /** Cash saved each payday: the cash-paid share of the spare money they
   * would save — the rest of the saving still moves by standing order. */
  perPayday: number;
  /** Paydays between visits: small amounts build up until they are worth a
   * trip, so a saver may bring several periods' worth at once. */
  every: number;
}

/** The cash a resident saves each payday and how they bring it in, or null
 * when none of their pay is cash or the sums never get worth a trip. Sized
 * from average pay, so it is steady from one payday to the next. */
export function cashSavingPlan(
  world: World,
  resident: Resident,
  repaymentPence: number,
): CashSavingPlan | null {
  const rules = RESIDENT_MONEY_RULES;
  const livelihood = resident.person.livelihood;
  const cashShare = rules.cashPayShare[livelihood];
  if (cashShare <= 0) return null;
  const spare = Math.max(
    0,
    averagePeriodPayPence(resident) - periodOutflowPence(resident, repaymentPence),
  );
  const perPayday = Math.floor(
    spare *
      rules.savingShare[resident.person.personality] *
      savingsRateFactor(world, resident.person.personality) *
      cashShare,
  );
  if (perPayday <= 0) return null;
  const every = Math.max(1, Math.ceil(rules.minVisitPence / perPayday));
  return every > rules.cashSavingMaxPaydays ? null : { perPayday, every };
}

/** The cash a saver brings in today: several periods' worth, on the day
 * their stable per-resident offset lands on, or zero. They come in on payday
 * or one of the two days after — a stable draw per resident, so the whole
 * town does not queue on the same Friday. */
export function cashSavingVisitPence(
  world: World,
  resident: Resident,
  plan: CashSavingPlan,
  day: number,
): number {
  const livelihood = resident.person.livelihood;
  const who = residentNumber(resident);
  const paydayOfTrip = day - Math.floor(unitHash(world.seed, 52, who, 0) * 3);
  if (paydayOfTrip < 1 || !isPayday(livelihood, paydayOfTrip)) return 0;
  const offset = Math.floor(unitHash(world.seed, 51, who, 0) * plan.every);
  return (payPeriodIndex(livelihood, paydayOfTrip) + offset) % plan.every === 0
    ? plan.perPayday * plan.every
    : 0;
}

/** What each borrower still owes your bank in principal. The loan money
 * landed in their current account and is not theirs to save: the standing
 * order leaves it there to meet the repayments. */
function ownLoanPrincipalByBorrower(world: World): Map<string, number> {
  const owed = new Map<string, number>();
  for (const loan of world.loans) {
    if (loan.borrowerId === null) continue;
    owed.set(loan.borrowerId, (owed.get(loan.borrowerId) ?? 0) + loan.outstanding);
  }
  return owed;
}

interface MoneyIndex {
  residents: Map<string, Resident>;
  currentByResident: Map<string, SavingsAccount>;
  savingsByResident: Map<string, SavingsAccount>;
}

function indexMoney(world: World): MoneyIndex {
  const residents = new Map<string, Resident>();
  const currentByResident = new Map<string, SavingsAccount>();
  const savingsByResident = new Map<string, SavingsAccount>();
  for (const account of world.savingsAccounts) {
    if (account.product === 'current') currentByResident.set(account.residentId, account);
    else savingsByResident.set(account.residentId, account);
  }
  for (const resident of world.town.residents) {
    if (currentByResident.has(resident.id) || savingsByResident.has(resident.id)) {
      residents.set(resident.id, resident);
    }
  }
  return { residents, currentByResident, savingsByResident };
}

function addCategory(totals: Map<string, number>, key: string, amount: number): void {
  totals.set(key, (totals.get(key) ?? 0) + amount);
}

/**
 * Midnight money flows, before the loan repayments so a payday can cover
 * them: wages land, card spending and bills leave, spare money moves to
 * savings. Every category posts one labelled ledger transaction per day.
 */
export function processResidentMoneyMidnight(world: World): void {
  if (world.savingsAccounts.length === 0) return;
  const day = worldTimeAtTick(world.tick).day;
  const index = indexMoney(world);
  const flows = world.moneyFlows;
  const rules = RESIDENT_MONEY_RULES;
  const repayments = dailyRepaymentsByBorrower(world);
  const loanMoney = ownLoanPrincipalByBorrower(world);

  // 1. Wages arrive by transfer into current accounts. The share paid in
  // cash is not here: it waits for a counter visit.
  const wages = new Map<Livelihood, number>();
  const payToday = new Map<string, number>();
  for (const [residentId, account] of index.currentByResident) {
    const resident = index.residents.get(residentId);
    if (resident === undefined || account.leaving) continue;
    const pay = payForDay(world, resident, day);
    if (pay <= 0) continue;
    payToday.set(residentId, pay);
    const electronic = pay - cashPayPence(pay, resident.person.livelihood);
    if (electronic <= 0) continue;
    account.balance = toMoney(account.balance + electronic);
    wages.set(
      resident.person.livelihood,
      (wages.get(resident.person.livelihood) ?? 0) + electronic,
    );
  }
  for (const [livelihood, total] of wages) {
    postTransaction(world.ledger, world.tick, `Wages: ${LIVELIHOOD_EMPLOYER_LABEL[livelihood]}`, [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(total) },
      { accountId: ACCOUNT_IDS.currentDeposits, amount: toMoney(0 - total) },
    ]);
    flows.wagesPence[livelihood] += total;
  }

  // 2. Standing orders on payday, evaluated before the day's spending and
  // before the cash share of pay is paid in at the counter.
  const internal: number[] = [0];
  const leaked: number[] = [0];
  const external: number[] = [0];
  for (const [residentId, account] of index.currentByResident) {
    const resident = index.residents.get(residentId);
    const savings = index.savingsByResident.get(residentId);
    if (resident === undefined || account.leaving || !payToday.has(residentId)) continue;
    const repay = repayments.get(residentId) ?? 0;
    const share = rules.savingShare[resident.person.personality];
    const buffer =
      Math.floor(periodOutflowPence(resident, repay) * rules.standingOrderBufferShare) +
      (loanMoney.get(residentId) ?? 0);
    const excess = Math.max(0, account.balance - buffer);
    if (excess <= 0) continue;
    const factor = savingsRateFactor(world, resident.person.personality);
    const cashFraction =
      savings !== undefined && !savings.leaving && cashSavingPlan(world, resident, repay) !== null
        ? rules.cashPayShare[resident.person.livelihood]
        : 0;
    const wanted = Math.floor(excess * share * (1 - cashFraction));
    if (wanted <= 0) continue;
    const toYou =
      savings === undefined || savings.leaving ? 0 : Math.min(excess, Math.floor(wanted * factor));
    const toElsewhere =
      savings === undefined || savings.leaving
        ? 0
        : factor < 1
          ? Math.floor(wanted * (1 - factor))
          : 0;
    if (toYou > 0 && savings !== undefined) {
      account.balance = toMoney(account.balance - toYou);
      savings.balance = toMoney(savings.balance + toYou);
      internal[0] = (internal[0] ?? 0) + toYou;
    }
    if (toElsewhere > 0) {
      const leave = Math.min(toElsewhere, account.balance, Math.max(0, getReservesBalance(world)));
      if (leave > 0) {
        account.balance = toMoney(account.balance - leave);
        leaked[0] = (leaked[0] ?? 0) + leave;
      }
    }
  }
  for (const [residentId, savings] of index.savingsByResident) {
    const resident = index.residents.get(residentId);
    if (
      resident === undefined ||
      savings.leaving ||
      index.currentByResident.has(residentId) ||
      !isPayday(resident.person.livelihood, day)
    ) {
      continue;
    }
    const pay = payForDay(world, resident, day);
    const repay = repayments.get(residentId) ?? 0;
    const spare = Math.max(0, pay - periodOutflowPence(resident, repay));
    const cashFraction =
      cashSavingPlan(world, resident, repay) === null
        ? 0
        : rules.cashPayShare[resident.person.livelihood];
    const amount = Math.floor(
      spare *
        rules.savingShare[resident.person.personality] *
        savingsRateFactor(world, resident.person.personality) *
        (1 - cashFraction),
    );
    if (amount <= 0) continue;
    savings.balance = toMoney(savings.balance + amount);
    external[0] = (external[0] ?? 0) + amount;
  }
  if ((internal[0] ?? 0) > 0) {
    postTransaction(world.ledger, world.tick, 'Standing orders to savings', [
      { accountId: ACCOUNT_IDS.currentDeposits, amount: toMoney(internal[0] ?? 0) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(0 - (internal[0] ?? 0)) },
    ]);
    flows.standingOrdersInternalPence += internal[0] ?? 0;
  }
  if ((leaked[0] ?? 0) > 0) {
    postTransaction(world.ledger, world.tick, 'Standing orders to savings elsewhere', [
      { accountId: ACCOUNT_IDS.currentDeposits, amount: toMoney(leaked[0] ?? 0) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - (leaked[0] ?? 0)) },
    ]);
    flows.standingOrdersElsewherePence += leaked[0] ?? 0;
  }
  if ((external[0] ?? 0) > 0) {
    postTransaction(world.ledger, world.tick, 'Standing orders from other accounts', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(external[0] ?? 0) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(0 - (external[0] ?? 0)) },
    ]);
    flows.standingOrdersExternalPence += external[0] ?? 0;
  }

  // 3. Card spending and bills leave daily and never take an account below
  // zero. They settle in reserves, so they cannot exceed what reserves hold.
  const spending = new Map<string, number>();
  let reservesLeft = Math.max(0, getReservesBalance(world));
  for (const [residentId, account] of index.currentByResident) {
    const resident = index.residents.get(residentId);
    if (resident === undefined || account.leaving || account.balance <= 0) continue;
    const livelihood = resident.person.livelihood;
    const repay = repayments.get(residentId) ?? 0;
    const daily = dailySpendPence(resident, repay);
    const nonCash = daily - cashSpendPence(daily, livelihood);
    const reserve = repaymentReservePence(resident, day, repay);
    const wanted = Math.min(Math.max(0, account.balance - reserve), nonCash);
    const paid = Math.min(wanted, reservesLeft);
    flows.spendingDeclinedPence += wanted - paid;
    if (paid <= 0) continue;
    const bills = Math.floor(paid * rules.billsShareOfCardSpend);
    account.balance = toMoney(account.balance - paid);
    reservesLeft -= paid;
    addCategory(spending, 'bills', bills);
    addCategory(spending, 'shopping', paid - bills);
  }
  for (const [category, total] of spending) {
    if (total <= 0) continue;
    postTransaction(
      world.ledger,
      world.tick,
      category === 'bills' ? 'Spending: bills' : 'Spending: shopping',
      [
        { accountId: ACCOUNT_IDS.currentDeposits, amount: toMoney(total) },
        { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - total) },
      ],
    );
    if (category === 'bills') flows.spentOnBillsPence += total;
    else flows.spentOnShoppingPence += total;
  }
}

function cashPayPence(pay: number, livelihood: Livelihood): number {
  return Math.floor(pay * RESIDENT_MONEY_RULES.cashPayShare[livelihood]);
}

export type MoneyVisitKind = Extract<
  PendingTownVisit['kind'],
  'cash-draw' | 'cash-payin' | 'savings-withdrawal' | 'saving-payin' | 'drop-in' | 'balance-check'
>;

/** Which weekday a weekly-paid resident draws their cash on: the day after
 * pay when some of the pay is cash (the pay-in comes first), else Friday or
 * Saturday by a stable per-resident draw. */
function cashDrawToday(world: World, resident: Resident, day: number): number {
  const rules = RESIDENT_MONEY_RULES;
  const livelihood = resident.person.livelihood;
  const parts = calendarParts(day);
  if (payCadence(livelihood) === 'weekly') {
    // Drawing for the week clusters on payday and the two days after — Friday
    // is genuinely busy — but exactly which day is a stable per-resident
    // draw, so the whole town does not queue at once. Someone whose pay is
    // partly cash is in on payday anyway, so their draw is the day or two
    // after.
    const base = rules.cashPayShare[livelihood] > 0 ? 1 : 0;
    const spread =
      base + Math.floor(unitHash(world.seed, 21, residentNumber(resident), 0) * (3 - base));
    return parts.weekday === (rules.weeklyPayWeekday + spread) % 7 ? 7 : 0;
  }
  return parts.dayOfMonth === rules.monthlyDrawDays[0] ||
    parts.dayOfMonth === rules.monthlyDrawDays[1]
    ? 15
    : 0;
}

/** Tonight's reasoned counter visits, planned after the day's money has
 * moved. Each carries the amount decided now, capped again at the counter by
 * what the account holds. Purely a function of the world, the calendar and
 * stateless hashes: it draws no random stream. */
export function planMoneyVisits(world: World, minuteFor: () => number): PendingTownVisit[] {
  if (world.savingsAccounts.length === 0) return [];
  const day = worldTimeAtTick(world.tick).day;
  const index = indexMoney(world);
  const rules = RESIDENT_MONEY_RULES;
  const booked = new Set<string>();
  for (const branch of world.branches) {
    for (const booking of branch.withdrawalBookings) booked.add(booking.accountId);
  }
  const inBranch = new Set<string>();
  for (const branch of world.branches) {
    for (const customer of branch.customers) {
      if (customer.accountId !== null) inBranch.add(customer.accountId);
    }
  }
  const visits: PendingTownVisit[] = [];
  const shock = world.livelihoodShocks.shock;
  const repayments = dailyRepaymentsByBorrower(world);

  for (const [residentId, account] of index.currentByResident) {
    const resident = index.residents.get(residentId);
    if (resident === undefined || account.leaving || booked.has(account.id)) continue;
    if (inBranch.has(account.id)) continue;
    const livelihood = resident.person.livelihood;
    const repay = repayments.get(residentId) ?? 0;
    const pay = payForDay(world, resident, day);
    const savings = index.savingsByResident.get(residentId);
    const saves =
      savings !== undefined && !savings.leaving ? cashSavingPlan(world, resident, repay) : null;
    const cashIn = Math.max(
      0,
      cashPayPence(pay, livelihood) - (saves !== null && pay > 0 ? saves.perPayday : 0),
    );
    if (cashIn >= rules.minVisitPence) {
      visits.push({
        kind: 'cash-payin',
        product: 'current',
        accountId: account.id,
        residentId,
        person: resident.person,
        minute: minuteFor(),
        amountPence: cashIn,
      });
    }
    const covers = cashDrawToday(world, resident, day);
    if (covers > 0) {
      const need = covers * cashSpendPence(dailySpendPence(resident, repay), livelihood);
      // The draw happens before the next debit, so tonight's is already
      // paid: one night less than the full reserve stays protected.
      const keep = repaymentReservePence(resident, day, repay) - repay;
      const amount = Math.min(Math.max(0, account.balance - Math.max(0, keep)), need);
      if (amount >= rules.minVisitPence) {
        visits.push({
          kind: 'cash-draw',
          product: 'current',
          accountId: account.id,
          residentId,
          person: resident.person,
          minute: minuteFor(),
          amountPence: amount,
        });
      }
    }
  }

  for (const [residentId, account] of index.savingsByResident) {
    const resident = index.residents.get(residentId);
    if (resident === undefined || account.leaving || booked.has(account.id)) continue;
    if (inBranch.has(account.id)) continue;
    const who = residentNumber(resident);
    const plan = cashSavingPlan(world, resident, repayments.get(residentId) ?? 0);
    const saving = plan === null ? 0 : cashSavingVisitPence(world, resident, plan, day);
    if (saving >= rules.minVisitPence) {
      visits.push({
        kind: 'saving-payin',
        product: 'savings',
        accountId: account.id,
        residentId,
        person: resident.person,
        minute: minuteFor(),
        amountPence: saving,
      });
      continue;
    }
    if (unitHash(world.seed, 61, who, day) < rules.dropInDailyChance) {
      const pays = unitHash(world.seed, 62, who, day) < rules.dropInPayInShare;
      const pounds = Math.floor(
        unitHash(world.seed, 63, who, day) * (rules.dropInPayInSpanPence / 100 + 1),
      );
      visits.push({
        kind: pays ? 'drop-in' : 'balance-check',
        product: 'savings',
        accountId: account.id,
        residentId,
        person: resident.person,
        minute: minuteFor(),
        ...(pays ? { amountPence: rules.dropInPayInMinPence + pounds * 100 } : {}),
      });
      continue;
    }
    if (account.balance < rules.bigWithdrawalMinBalancePence) continue;
    const pressured =
      shock !== null &&
      shock.group === resident.person.livelihood &&
      shockCoversDay(shock, day, LIVELIHOOD_SHOCK_RULES.saverWithdrawalWindowDays);
    const chance =
      rules.bigWithdrawalDailyChance * (pressured ? rules.shockWithdrawalChanceMultiplier : 1);
    if (unitHash(world.seed, 31, residentNumber(resident), day) >= chance) continue;
    const shareDraw = unitHash(world.seed, 32, residentNumber(resident), day);
    let share = rules.bigWithdrawalMinShare + shareDraw * rules.bigWithdrawalShareSpan;
    if (pressured) share = Math.min(1, share * rules.shockWithdrawalSizeMultiplier);
    const amount = Math.floor(account.balance * share);
    if (amount < rules.minVisitPence) continue;
    visits.push({
      kind: 'savings-withdrawal',
      product: 'savings',
      accountId: account.id,
      residentId,
      person: resident.person,
      minute: minuteFor(),
      amountPence: amount,
    });
  }
  return visits;
}

/** Marks DAYS_PER_YEAR as deliberately unused here: interest keeps its
 * 28-day year while wages follow the real calendar. */
export const WAGE_CALENDAR_IS_NOT_THE_INTEREST_YEAR = DAYS_PER_YEAR;

export type { LedgerEntry };
