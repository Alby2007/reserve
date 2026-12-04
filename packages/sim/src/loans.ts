import {
  INTEREST_DENOMINATOR,
  LOAN_AMOUNT_STEP_PENCE,
  LOAN_AMOUNT_STEPS,
  LOAN_APPLICATION_HISTORY_LIMIT,
  LOAN_DEFAULT_CHANCE_HIGH,
  LOAN_DEFAULT_CHANCE_LOW,
  LOAN_DEFAULT_CHANCE_MEDIUM,
  LOAN_LOW_RISK_WEIGHT,
  LOAN_MAX_RATE_MULTIPLIER,
  LOAN_MEDIUM_RISK_WEIGHT,
  LOAN_MIN_AMOUNT_PENCE,
  LOAN_MIN_RATE_MULTIPLIER,
  LOAN_RATE_ABOVE_RIVAL_MULTIPLIER_STEP,
  LOAN_RATE_BELOW_RIVAL_MULTIPLIER_STEP,
  LOAN_TERM_CHOICES_DAYS,
  RIVAL_LOAN_RATE_BPS,
} from './constants.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import { toMoney, type Money } from './money.js';
import { nextPrng } from './prng.js';
import { worldTimeAtTick } from './time.js';
import {
  getReservesBalance,
  getTotalPendingCashOrders,
  getTotalPendingShipmentFees,
  type ActiveLoan,
  type LoanApplication,
  type LoanRisk,
  type World,
} from './world.js';

/** Expected-applicants multiplier from the player rate against the rival rate. */
export function loanRateMultiplier(world: World): number {
  const differenceBps = world.loanRateBps - RIVAL_LOAN_RATE_BPS;
  const points = differenceBps / 100;
  const unclamped =
    points >= 0
      ? 1 - points * LOAN_RATE_ABOVE_RIVAL_MULTIPLIER_STEP
      : 1 - points * LOAN_RATE_BELOW_RIVAL_MULTIPLIER_STEP;
  return Math.min(LOAN_MAX_RATE_MULTIPLIER, Math.max(LOAN_MIN_RATE_MULTIPLIER, unclamped));
}

function defaultChance(risk: LoanRisk): number {
  if (risk === 'low') return LOAN_DEFAULT_CHANCE_LOW;
  if (risk === 'medium') return LOAN_DEFAULT_CHANCE_MEDIUM;
  return LOAN_DEFAULT_CHANCE_HIGH;
}

function riskApprovedByStrictness(world: World, risk: LoanRisk): boolean {
  if (world.loanStrictness === 'loose') return true;
  if (world.loanStrictness === 'normal') return risk !== 'high';
  return risk === 'low';
}

/**
 * The single decision point for a loan application. Draws amount, term and
 * risk from the seeded generator, applies strictness then the minimum reserve
 * rule, and — when approved — creates the loan, moves reserves into the loans
 * asset account and draws default behaviour. Every application is recorded.
 */
export function decideLoanApplication(world: World): LoanApplication {
  const amount = toMoney(
    LOAN_MIN_AMOUNT_PENCE +
      LOAN_AMOUNT_STEP_PENCE * Math.floor(nextPrng(world.prng) * LOAN_AMOUNT_STEPS),
  );
  const termDays =
    LOAN_TERM_CHOICES_DAYS[Math.floor(nextPrng(world.prng) * LOAN_TERM_CHOICES_DAYS.length)] ?? 28;
  const riskDraw = nextPrng(world.prng) * 100;
  const risk: LoanRisk =
    riskDraw < LOAN_LOW_RISK_WEIGHT
      ? 'low'
      : riskDraw < LOAN_LOW_RISK_WEIGHT + LOAN_MEDIUM_RISK_WEIGHT
        ? 'medium'
        : 'high';
  const rateBps = world.loanRateBps;
  const day = worldTimeAtTick(world.tick).day;

  let result: LoanApplication['result'] = 'approved';
  let reason: LoanApplication['reason'] = null;
  if (!riskApprovedByStrictness(world, risk)) {
    result = 'declined';
    reason = 'risk';
  } else if (
    getReservesBalance(world) -
      getTotalPendingCashOrders(world) -
      getTotalPendingShipmentFees(world) -
      amount <
    world.loanMinimumReservePence
  ) {
    result = 'declined';
    reason = 'reserves';
  }

  const application: LoanApplication = {
    id: `loan-${world.nextLoanNumber}`,
    day,
    amount,
    termDays,
    risk,
    rateBps,
    result,
    reason,
  };
  world.nextLoanNumber += 1;
  world.loanApplications.push(application);
  const excess = world.loanApplications.length - LOAN_APPLICATION_HISTORY_LIMIT;
  if (excess > 0) world.loanApplications.splice(0, excess);

  const figures = world.lendingFiguresToday;
  if (result === 'declined') {
    if (reason === 'risk') figures.declinedRisk += 1;
    else figures.declinedReserves += 1;
    return application;
  }

  figures.approved += 1;
  figures.amountLent = toMoney(figures.amountLent + amount);
  const defaults = nextPrng(world.prng) < defaultChance(risk);
  const defaultDayOfTerm = defaults ? 1 + Math.floor(nextPrng(world.prng) * termDays) : null;
  const loan: ActiveLoan = {
    id: application.id,
    amount,
    outstanding: amount,
    rateBps,
    termDays,
    risk,
    approvedDay: day,
    interestRemainder: 0,
    defaults,
    defaultDayOfTerm,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
  };
  world.loans.push(loan);
  postTransaction(world.ledger, world.tick, `Loan approved ${application.id}`, [
    { accountId: ACCOUNT_IDS.loans, amount },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - amount) },
  ]);
  return application;
}

const interestDenominator = BigInt(INTEREST_DENOMINATOR);

function interestAccrual(
  balance: Money,
  rateBps: number,
  remainder: number,
): { interest: Money; remainder: number } {
  const numerator = BigInt(balance) * BigInt(rateBps) + BigInt(remainder);
  return {
    interest: toMoney(Number(numerator / interestDenominator)),
    remainder: Number(numerator % interestDenominator),
  };
}

/**
 * Midnight loan processing: each active loan pays interest on its outstanding
 * balance plus an equal daily share of principal (the last day takes the
 * remainder), unless it defaults that day, in which case the outstanding
 * balance is written off. Repaid and written-off loans leave the active list.
 */
export function processLoansMidnight(world: World): void {
  const figures = world.lendingFiguresToday;
  for (const loan of [...world.loans]) {
    loan.daysElapsed += 1;
    if (loan.defaults && loan.defaultDayOfTerm === loan.daysElapsed) {
      postTransaction(world.ledger, world.tick, `Loan written off ${loan.id}`, [
        { accountId: ACCOUNT_IDS.loanLosses, amount: loan.outstanding },
        { accountId: ACCOUNT_IDS.loans, amount: toMoney(0 - loan.outstanding) },
      ]);
      figures.defaults += 1;
      figures.amountWrittenOff = toMoney(figures.amountWrittenOff + loan.outstanding);
      world.loans = world.loans.filter((candidate) => candidate.id !== loan.id);
      continue;
    }

    const accrual = interestAccrual(loan.outstanding, loan.rateBps, loan.interestRemainder);
    loan.interestRemainder = accrual.remainder;
    const interest = accrual.interest;
    const finalDay = loan.daysElapsed >= loan.termDays;
    const principal = finalDay
      ? toMoney(loan.amount - loan.principalRepaid)
      : toMoney(Math.floor(loan.amount / loan.termDays));

    postTransaction(world.ledger, world.tick, `Loan repayment ${loan.id}`, [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(principal + interest) },
      { accountId: ACCOUNT_IDS.loans, amount: toMoney(0 - principal) },
      { accountId: ACCOUNT_IDS.loanInterestIncome, amount: toMoney(0 - interest) },
    ]);
    loan.outstanding = toMoney(loan.outstanding - principal);
    loan.principalRepaid = toMoney(loan.principalRepaid + principal);
    figures.principalRepaid = toMoney(figures.principalRepaid + principal);
    figures.interestReceived = toMoney(figures.interestReceived + interest);
    if (finalDay) world.loans = world.loans.filter((candidate) => candidate.id !== loan.id);
  }
}

export function getActiveLoans(world: World): readonly ActiveLoan[] {
  return world.loans;
}

export function getTotalOutstandingLoans(world: World): Money {
  return toMoney(world.loans.reduce((total, loan) => total + loan.outstanding, 0));
}

export function getRecentLoanApplications(world: World): readonly LoanApplication[] {
  return world.loanApplications;
}
