/**
 * Castlegate's lending counter: the off-screen interview, decision and loan
 * book of the building society. Everything here mirrors the player's lending
 * arithmetic — the same ask, term, interview noise, adverse selection and
 * nightly default chances — with the differences the brief fixes: a flat
 * interview accuracy of 50, no high band at any price, no reserve constraint
 * (the society never runs out of money), and decisions taken at the moment
 * the borrower chooses the society rather than after a branch visit. The
 * society keeps its own records: memory reads and writes here are tagged
 * 'castlegate', and nothing in this module ever reads the player's file.
 *
 * The module never moves money. Until wages and spending exist there is
 * nothing for repayments to come out of, so the loan book is the whole of
 * it: principal amortises off the outstanding figure exactly as the player's
 * loans do, and losses simply vanish — the society's losses do not affect
 * it, for now.
 */
import { toleranceDefaultFactorBps } from './adverseSelection.js';
import {
  drawAssessment,
  effectiveRateThresholdBps,
  hasDefaultedWith,
  recentHighRiskAssessmentDay,
} from './borrowers.js';
import {
  BORROWER_RATE_REFUSAL_COOLING_OFF_DAYS,
  LIVELIHOOD_SHOCK_RULES,
  LOAN_APPLICATION_HISTORY_LIMIT,
  LOAN_AMOUNT_STEP_PENCE,
  LOAN_MAX_AMOUNT_PENCE,
  LOAN_TERM_CHOICES_DAYS,
} from './constants.js';
import {
  oneClockEconomy,
  oneClockTermDays,
  oneClockDefaultChanceScale,
  ONE_CLOCK_TERM_MONTH_CHOICES,
  ONE_CLOCK_AFFORDABILITY_SHARE,
} from './oneClock.js';
import { effectiveCreditworthiness, worsenBand, type Livelihood } from './livelihoods.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import { localEconomyDefaultFactor } from './localEconomy.js';
import { defaultChance, loanNightDefaultChance, populationAskPence } from './loans.js';
import { toMoney, type Money } from './money.js';
import { nextPrng } from './prng.js';
import { noteAssessed, noteLoanDefaulted, noteLoanRepaid, type Resident } from './residents.js';
import type { RivalLoan, RivalLoanApplication } from './rival.js';
import {
  averagePeriodPayPence,
  isPayday,
  payCadence,
  rivalLoanDailyInterestPence,
} from './wages.js';
import { worldTimeAtTick } from './time.js';
import { getReservesBalance, type World } from './world.js';

/** Castlegate's interview accuracy — about an average officer. Fixed, not
 *  a rating the society hires for. */
export const RIVAL_INTERVIEW_ACCURACY = 50;

/**
 * The off-screen decision for one application to Castlegate, taken at the
 * moment the resident chooses the society. Draws from the society's own
 * lending stream in the same order the player's interview draws: ask, term,
 * assessment (with the rumour-time caution a cautious officer anywhere
 * shows), then stress and trouble only when approved. The decision itself
 * is the cautious rule the brief fixes: read as high — by today's interview,
 * by the society's own 90-day memory, or by a default in its own file — and
 * the application is turned away; otherwise the band's rate is quoted and
 * the borrower's own tolerance decides whether they take it.
 */
export function decideRivalLoanApplication(world: World, resident: Resident): RivalLoanApplication {
  const rival = world.town.rival;
  const prng = rival.loanPrng;
  const day = worldTimeAtTick(world.tick).day;
  const askUnit = nextPrng(prng);
  const requestedAmount = toMoney(
    populationAskPence(resident, world.localEconomy.condition, askUnit),
  );
  const termIndex = Math.floor(
    nextPrng(prng) *
      (oneClockEconomy() ? ONE_CLOCK_TERM_MONTH_CHOICES.length : LOAN_TERM_CHOICES_DAYS.length),
  );
  const termMonths = oneClockEconomy() ? (ONE_CLOCK_TERM_MONTH_CHOICES[termIndex] ?? 12) : 0;
  const termDays = oneClockEconomy()
    ? oneClockTermDays(termMonths)
    : (LOAN_TERM_CHOICES_DAYS[termIndex] ?? 28);
  const truth = resident.creditworthiness;
  const assessmentTruth = effectiveCreditworthiness(
    truth,
    resident.person.livelihood,
    world.livelihoodShocks.shock,
    day,
    LIVELIHOOD_SHOCK_RULES.shockDurationDays,
  );
  let assessment = drawAssessment(prng, assessmentTruth, RIVAL_INTERVIEW_ACCURACY);
  if (
    world.livelihoodShocks.rumour !== null &&
    world.livelihoodShocks.rumour.group === resident.person.livelihood &&
    nextPrng(prng) < LIVELIHOOD_SHOCK_RULES.rumourAssessmentWorsenChance
  ) {
    assessment = worsenBand(assessment);
  }
  noteAssessed(world, resident.id, assessment, 'castlegate');

  // The cautious rule: anything read as high is turned away, however it was
  // read. The memory is the society's own — the same 90-day window as the
  // player's, over Castlegate entries only — and the defaulter override
  // reads only outcomes against Castlegate itself.
  const rememberedHighDay = recentHighRiskAssessmentDay(resident, day, 'castlegate');
  const decisionRisk =
    hasDefaultedWith(resident, 'castlegate') || rememberedHighDay !== null ? 'high' : assessment;

  let result: RivalLoanApplication['result'] = 'approved';
  let reason: RivalLoanApplication['reason'] = null;
  let rateBps: number | null = null;
  let band: 'low' | 'medium' | null = null;
  // The cap is the player's default cap per band — flat at the loan maximum —
  // never the player's current caps: the society does not follow the
  // player's policy.
  let amount = toMoney(Math.min(requestedAmount, LOAN_MAX_AMOUNT_PENCE));
  if (decisionRisk === 'high') {
    result = 'declined';
    reason = 'risk';
    resident.lastLoanSetback = { day, lender: 'castlegate' };
  } else {
    band = decisionRisk;
    rateBps = world.town.rivalLoanRatesBps[band];
    if (oneClockEconomy()) {
      // The same affordability rule as the player's bank: the society lends
      // in the same economy to the same pay packets.
      const monthlyPay =
        payCadence(resident.person.livelihood) === 'weekly'
          ? (averagePeriodPayPence(resident) * 52) / 12
          : averagePeriodPayPence(resident);
      const cap = ONE_CLOCK_AFFORDABILITY_SHARE * monthlyPay;
      const perUnit = 1 / termMonths + rateBps / (10_000 * 12);
      const affordable =
        Math.floor(cap / perUnit / LOAN_AMOUNT_STEP_PENCE) * LOAN_AMOUNT_STEP_PENCE;
      amount = toMoney(Math.max(0, Math.min(amount, affordable)));
    }
    const effectiveThreshold = effectiveRateThresholdBps(truth, resident.rateThresholdBps);
    if (rateBps > effectiveThreshold) {
      result = 'declined-terms';
      reason = 'rate';
      resident.coolingUntilDay = day + BORROWER_RATE_REFUSAL_COOLING_OFF_DAYS;
      resident.lastLoanSetback = { day, lender: 'castlegate' };
    }
  }

  if (result === 'approved' && amount <= 0) {
    result = 'declined-terms';
    reason = 'rate';
  }
  const application: RivalLoanApplication = {
    id: `castlegate-loan-${rival.nextLoanNumber}`,
    day,
    amount,
    requestedAmount,
    termDays,
    assessment,
    rateBps,
    result,
    reason,
    borrowerId: resident.id,
  };
  rival.nextLoanNumber += 1;
  rival.loanApplications.push(application);
  const excess = rival.loanApplications.length - LOAN_APPLICATION_HISTORY_LIMIT;
  if (excess > 0) rival.loanApplications.splice(0, excess);

  if (result !== 'approved' || band === null || rateBps === null) return application;

  const stressValue = nextPrng(prng);
  const troubleDayOfTerm = 1 + Math.floor(nextPrng(prng) * termDays);
  const rawChance =
    (defaultChance(truth) * toleranceDefaultFactorBps(resident.rateThresholdBps)) / 10_000;
  const loan: RivalLoan = {
    id: application.id,
    borrowerId: resident.id,
    amount,
    outstanding: amount,
    rateBps,
    termDays,
    band,
    approvedDay: day,
    stressValue,
    troubleDayOfTerm,
    baseDefaultChance: oneClockEconomy()
      ? rawChance * oneClockDefaultChanceScale(termMonths)
      : rawChance,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    ...(oneClockEconomy()
      ? {
          termMonths,
          instalmentsPaid: 0,
          nextInstalmentDay: rivalFirstInstalmentDay(resident, day),
          unpaidInterestPence: toMoney(0),
        }
      : {}),
  };
  rival.loans.push(loan);
  // The season's lending evidence: only the poaching margin counts. A
  // customer of the player's borrowing from Castlegate is evidence the
  // society is winning; a Castlegate customer borrowing here is unremarkable
  // and tallies nothing.
  if (resident.bank === 'you') {
    rival.seasonLending.yourCustomersBorrowedFromCastlegate += 1;
  }
  return application;
}

/**
 * The nightly arithmetic of the Castlegate loan book: the same trouble-day
 * test against the same economy-adjusted default chances — including shock
 * extra checks, since the society's borrowers are hit by the same shocks —
 * and the same daily principal amortisation. No ledger: nothing moves. A
 * default writes the outcome into the society's own credit memory and the
 * loan simply ends; a repayment to term records the repaid outcome and the
 * ordinary cooling-off, exactly as with the player.
 */

/** Prototype instalment scheduling for the society, mirroring the player's:
 * the borrower's first payday on or after thirty days out. */
function rivalFirstInstalmentDay(
  resident: { person: { livelihood: Livelihood } },
  fromDay: number,
): number {
  const month = fromDay + 30;
  for (let day = month; day < month + 8; day += 1) {
    if (isPayday(resident.person.livelihood, day)) return day;
  }
  return month;
}

export function processRivalLoansMidnight(world: World): void {
  const rival = world.town.rival;
  const day = worldTimeAtTick(world.tick).day;
  for (const loan of [...rival.loans]) {
    loan.daysElapsed += 1;
    const economyFactor = localEconomyDefaultFactor(world.localEconomy.condition);
    const nightChance = loanNightDefaultChance(loan, world, day);
    const troubled =
      loan.troubleDayOfTerm === loan.daysElapsed && loan.stressValue < nightChance * economyFactor;
    const extraCheck = world.livelihoodShocks.extraChecks.find(
      (check) => check.loanId === loan.id && check.day === day,
    );
    const extraHit =
      extraCheck !== undefined &&
      extraCheck.stressValue <
        nightChance * economyFactor * LIVELIHOOD_SHOCK_RULES.extraCheckDefaultFactor;
    if (troubled || extraHit) {
      noteLoanDefaulted(world, loan.borrowerId, 'castlegate');
      rival.loans = rival.loans.filter((candidate) => candidate.id !== loan.id);
      continue;
    }
    const monthly = oneClockEconomy() && loan.termMonths !== undefined;
    if (monthly) {
      loan.unpaidInterestPence = toMoney(
        (loan.unpaidInterestPence ?? 0) +
          rivalLoanDailyInterestPence(loan.outstanding, loan.rateBps),
      );
    }
    const finalDay = monthly
      ? (loan.instalmentsPaid ?? 0) >= (loan.termMonths ?? 1) - 1
      : loan.daysElapsed >= loan.termDays;
    const principal = monthly
      ? finalDay
        ? toMoney(loan.amount - loan.principalRepaid)
        : toMoney(Math.floor(loan.amount / (loan.termMonths ?? 1)))
      : finalDay
        ? toMoney(loan.amount - loan.principalRepaid)
        : toMoney(Math.floor(loan.amount / loan.termDays));
    const dueToday = monthly ? loan.nextInstalmentDay === day : true;
    if (monthly && !dueToday) continue;
    // A Castlegate loan to your customer drains your bank: the day's
    // repayment — principal plus a day's interest — leaves their current
    // account here and the reserves with it. What the account cannot cover
    // simply does not reach Castlegate today; the society does not chase it,
    // because defaults come from the existing model, not missed payments.
    const borrower = world.town.residents.find((resident) => resident.id === loan.borrowerId);
    const due = monthly
      ? principal + (loan.unpaidInterestPence ?? 0)
      : principal + rivalLoanDailyInterestPence(loan.outstanding, loan.rateBps);
    if (borrower !== undefined && borrower.bank === 'you') {
      const account = world.savingsAccounts.find(
        (candidate) => candidate.residentId === borrower.id && candidate.product === 'current',
      );
      if (account !== undefined) {
        const paid =
          account.balance > 0
            ? Math.min(account.balance, due, Math.max(0, getReservesBalance(world)))
            : 0;
        if (paid > 0) {
          account.balance = toMoney(account.balance - paid);
          postTransaction(world.ledger, world.tick, 'Castlegate loan repayment', [
            { accountId: ACCOUNT_IDS.currentDeposits, amount: toMoney(paid) },
            { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - paid) },
          ]);
          world.moneyFlows.rivalRepaymentsOutPence += paid;
        }
        world.moneyFlows.rivalRepaymentsDue += 1;
        if (paid < due) {
          world.moneyFlows.rivalRepaymentShortfalls += 1;
          world.moneyFlows.rivalRepaymentShortfallPence += due - paid;
        }
      }
    }
    loan.outstanding = toMoney(loan.outstanding - principal);
    loan.principalRepaid = toMoney(loan.principalRepaid + principal);
    if (monthly) {
      loan.unpaidInterestPence = toMoney(0);
      loan.instalmentsPaid = (loan.instalmentsPaid ?? 0) + 1;
      if (borrower !== undefined) {
        loan.nextInstalmentDay = rivalFirstInstalmentDay(borrower, day);
      }
    }
    if (finalDay) {
      noteLoanRepaid(world, loan.borrowerId, 'castlegate');
      rival.loans = rival.loans.filter((candidate) => candidate.id !== loan.id);
    }
  }
}

/** Outstanding principal across the Castlegate book — the figure the panels
 *  show. Pure and draw-free. */
export function rivalLoansOutstandingPence(loans: readonly RivalLoan[]): Money {
  return toMoney(loans.reduce((total, loan) => total + loan.outstanding, 0));
}
