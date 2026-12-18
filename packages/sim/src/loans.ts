import { toleranceDefaultFactorBps } from './adverseSelection.js';
import {
  drawAssessment,
  drawCreditworthiness,
  drawMeans,
  drawRateThresholdBps,
  effectiveRateThresholdBps,
  recentHighRiskAssessmentDay,
  hasDefaultedWith,
} from './borrowers.js';
import { findResident, noteAssessed, noteLoanDefaulted, noteLoanRepaid } from './residents.js';
import {
  BORROWER_RATE_REFUSAL_COOLING_OFF_DAYS,
  LOAN_AMOUNT_STEP_PENCE,
  LOAN_AMOUNT_STEPS,
  LOAN_APPLICATION_HISTORY_LIMIT,
  LOAN_ASK_BASE_MAX_PENCE,
  LOAN_ASK_MEANS_SPAN_PENCE,
  LOAN_DEFAULT_CHANCE_HIGH,
  LOAN_DEFAULT_CHANCE_LOW,
  LOAN_DEFAULT_CHANCE_MEDIUM,
  LOAN_MAX_AMOUNT_PENCE,
  LOAN_MIN_AMOUNT_PENCE,
  LOAN_RECOVERY_COLLECTION_COST_SHARE,
  LOAN_RECOVERY_DELAY_MIN_DAYS,
  LOAN_RECOVERY_DELAY_SPAN_DAYS,
  LOAN_RECOVERY_MAX_GROSS_SHARE,
  LOAN_RECOVERY_MEANS_EXPONENT,
  LOAN_RECOVERY_NOISE_EXPONENT,
  LOAN_RECOVERY_ZERO_NOISE_THRESHOLD,
  LOAN_TERM_CHOICES_DAYS,
} from './constants.js';
import {
  interestYearDays,
  oneClockEconomy,
  oneClockTermDays,
  oneClockDefaultChanceScale,
  oneClockHazardQuantile,
  oneClockNightlyHazard,
  ONE_CLOCK_TERM_MONTH_CHOICES,
  ONE_CLOCK_AFFORDABILITY_SHARE,
  ONE_CLOCK_HAZARD_LIVELIHOOD_FACTOR,
  ONE_CLOCK_LEVERS,
} from './oneClock.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import {
  effectiveCreditworthiness,
  shockHighDefaultMultiplier,
  worsenBand,
  type Livelihood,
} from './livelihoods.js';
import { averagePeriodPayPence, isPayday, payCadence } from './wages.js';
import { LIVELIHOOD_SHOCK_RULES } from './constants.js';
import {
  localEconomyDefaultFactor,
  localEconomyLoanAskFactor,
  localEconomyRecoveryFactor,
  type LocalEconomyCondition,
} from './localEconomy.js';
import { toMoney, type Money } from './money.js';
import { nextPrng } from './prng.js';
import type { LoanWrittenOffEvent } from './events.js';
import { worldTimeAtTick } from './time.js';
import {
  getEmergencyBorrowingOwed,
  getReservesBalance,
  getTotalPendingCashOrders,
  getTotalPendingShipmentFees,
  type ActiveLoan,
  type LoanApplication,
  type LoanRisk,
  type World,
} from './world.js';

export function defaultChance(risk: LoanRisk): number {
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
 * The ask a population borrower walks in with: a uniform whole-step amount
 * between the minimum and a per-borrower maximum. The maximum scales with the
 * borrower's hidden means — wealthier borrowers ask for more — and with the
 * local economy. One generator draw, exactly like the legacy flat formula.
 */
export function populationAskPence(
  borrower: { means: number },
  condition: LocalEconomyCondition,
  unit: number,
): number {
  const rawMaximum = Math.round(
    (LOAN_ASK_BASE_MAX_PENCE + LOAN_ASK_MEANS_SPAN_PENCE * borrower.means) *
      localEconomyLoanAskFactor(condition),
  );
  const maxPence = Math.min(LOAN_MAX_AMOUNT_PENCE, Math.max(LOAN_MIN_AMOUNT_PENCE, rawMaximum));
  const numSteps = Math.floor((maxPence - LOAN_MIN_AMOUNT_PENCE) / LOAN_AMOUNT_STEP_PENCE) + 1;
  return LOAN_MIN_AMOUNT_PENCE + LOAN_AMOUNT_STEP_PENCE * Math.floor(unit * numSteps);
}

/**
 * The single decision point for a loan application. Draws the ask, term and
 * risk from the seeded generator, applies strictness then the minimum reserve
 * rule, and — when approved — creates the loan, moves reserves into the loans
 * asset account and draws default behaviour. Every application is recorded.
 * The ask follows the borrower: population borrowers ask in proportion to
 * their hidden means and the economy — fixed when the applicant sets off, so
 * their hover can name it, and passed in as `askPence`; the draw is still
 * taken so the stream is unchanged — while the legacy walk-in seam (no
 * borrower record) keeps the retired flat £1,000–£15,000 formula and exactly
 * its old draw order. The bank then offers at most the decision band's cap:
 * the borrower always accepts the smaller amount, so the cap consumes no
 * draws and everything downstream — reserve check, loan principal, figures —
 * reads the offered amount.
 */
export function decideLoanApplication(
  world: World,
  borrowerId: string | null = null,
  interviewerAccuracy = 50,
  askPence?: number,
): LoanApplication {
  // The borrower lookup is draw-free and sits before the ask draw so the ask
  // can follow the borrower. Draw order is unchanged: ask, term,
  // creditworthiness (walk-in only), assessment, threshold, default/recovery.
  const borrower = borrowerId === null ? undefined : findResident(world.town.residents, borrowerId);
  const askUnit = nextPrng(world.prng);
  const requestedAmount = toMoney(
    borrower !== undefined && askPence !== undefined
      ? askPence
      : borrower === undefined
        ? LOAN_MIN_AMOUNT_PENCE + LOAN_AMOUNT_STEP_PENCE * Math.floor(askUnit * LOAN_AMOUNT_STEPS)
        : populationAskPence(borrower, world.localEconomy.condition, askUnit),
  );
  const termIndex = Math.floor(
    nextPrng(world.prng) *
      (oneClockEconomy() ? ONE_CLOCK_TERM_MONTH_CHOICES.length : LOAN_TERM_CHOICES_DAYS.length),
  );
  const termMonths = oneClockEconomy() ? (ONE_CLOCK_TERM_MONTH_CHOICES[termIndex] ?? 12) : 0;
  const termDays = oneClockEconomy()
    ? oneClockTermDays(termMonths)
    : (LOAN_TERM_CHOICES_DAYS[termIndex] ?? 28);
  // Creditworthiness is the borrower's hidden persistent truth; the interview
  // produces only a noisy assessment of it. Strictness decides on the
  // assessment — with exactly two exceptions, both memory the bank already
  // holds: a prior defaulter is always treated as high risk (fixed rule), and
  // a recent high rating binds under normal and strict (below). The assessment
  // is still drawn, displayed and remembered honestly alongside the memory.
  const truth = borrower?.creditworthiness ?? drawCreditworthiness(world.prng);
  const day = worldTimeAtTick(world.tick).day;
  // Hidden truth under a shock: applicants from the hit group really are one
  // band riskier, assessed through the same noisy interview — a good officer
  // reads it well, an average one misses some, strictness decides as always.
  // The rate tolerance below still reads the lifelong truth: the borrower's
  // outside options have not changed, only their risk.
  const assessmentTruth =
    borrower === undefined
      ? truth
      : effectiveCreditworthiness(
          truth,
          borrower.person.livelihood,
          world.livelihoodShocks.shock,
          day,
          LIVELIHOOD_SHOCK_RULES.shockDurationDays,
        );
  let assessment = drawAssessment(world.prng, assessmentTruth, interviewerAccuracy);
  // During a rumour — before anything is certain — officers are cautious:
  // some applicants from the talked-about group are written up one band worse
  // than their draw. The roll has its own stream: it fires once per applicant,
  // and applicant counts depend on the bank's behaviour, so it must not share
  // the scheduler's stream or the town's news schedule would too.
  if (
    borrower !== undefined &&
    world.livelihoodShocks.rumour !== null &&
    world.livelihoodShocks.rumour.group === borrower.person.livelihood &&
    nextPrng(world.livelihoodShocks.cautionPrng) <
      LIVELIHOOD_SHOCK_RULES.rumourAssessmentWorsenChance
  ) {
    assessment = worsenBand(assessment);
  }
  noteAssessed(world, borrowerId, assessment);
  // Underwriting memory: under Normal and Strict, a borrower this bank rated
  // high within the memory window is treated as high whatever today's
  // interview says — the interview is limited evidence, but the bank stops
  // ignoring what it already knows. Loose never consults the memory: there
  // high passes anyway, and applying it would move the borrower onto the
  // high band's rate and cap, changing Loose behavior the design leaves
  // alone. The read is draw-free, so draw order is exactly as before.
  const rememberedHighDay =
    borrower !== undefined && world.loanStrictness !== 'loose'
      ? recentHighRiskAssessmentDay(borrower, day)
      : null;
  const decisionRisk =
    (borrower !== undefined && hasDefaultedWith(borrower, 'you')) || rememberedHighDay !== null
      ? 'high'
      : assessment;
  const rateBps = world.loanRatesBps[decisionRisk];
  // The offer never exceeds the decision band's cap. The borrower always
  // accepts the smaller amount, so this consumes no draws and everything
  // below — the reserve rule, the loan principal, the figures — reads it.
  let amount = toMoney(Math.min(requestedAmount, world.loanBandCapsPence[decisionRisk]));
  if (oneClockEconomy() && borrower !== undefined) {
    // The study's affordability rule: the first-month instalment — monthly
    // principal plus a month of interest on the full amount, the heaviest
    // month of the loan — never exceeds the set share of take-home pay.
    // Weekly pay is scaled to monthly by 52/12. Takes effect after pricing
    // because the instalment depends on the rate offered.
    const monthlyPay =
      payCadence(borrower.person.livelihood) === 'weekly'
        ? (averagePeriodPayPence(borrower) * 52) / 12
        : averagePeriodPayPence(borrower);
    const cap = ONE_CLOCK_AFFORDABILITY_SHARE * monthlyPay;
    const perUnit = 1 / termMonths + rateBps / (10_000 * 12);
    const affordable = Math.floor(cap / perUnit / LOAN_AMOUNT_STEP_PENCE) * LOAN_AMOUNT_STEP_PENCE;
    amount = toMoney(Math.max(0, Math.min(amount, affordable)));
    if (amount < LOAN_MIN_AMOUNT_PENCE) {
      // Below the smallest loan the bank writes there is nothing to offer:
      // the application fails on terms, exactly as a rate refusal does.
      amount = toMoney(0);
    }
  }

  let result: LoanApplication['result'] = 'approved';
  let reason: LoanApplication['reason'] = null;
  // The lending freeze sits ahead of every other gate: while the central bank
  // is owed money no new lending happens at all, whatever the applicant
  // quality or the bank's reserves. The freeze lifts the moment the owed
  // amount reaches zero. Draw order is untouched - the ask, term,
  // creditworthiness and assessment draws above still happen, so a frozen
  // application consumes exactly what an evaluated one does.
  if (getEmergencyBorrowingOwed(world) > 0) {
    result = 'declined';
    reason = 'emergency-borrowing';
  } else if (!riskApprovedByStrictness(world, decisionRisk)) {
    result = 'declined';
    reason = 'risk';
    // Turned down on risk here: the resident may try Castlegate next time.
    if (borrower !== undefined) borrower.lastLoanSetback = { day, lender: 'you' };
  } else if (
    getReservesBalance(world) -
      getTotalPendingCashOrders(world) -
      getTotalPendingShipmentFees(world) -
      amount <
    world.loanMinimumReservePence
  ) {
    result = 'declined';
    reason = 'reserves';
  } else {
    // Population borrowers carry a persistent raw threshold. A direct walk-in
    // with no borrower record (a test/legacy seam, not normal population
    // demand) draws a one-off raw threshold only after passing the bank-side
    // gates. The creditworthiness shift itself is deterministic and consumes
    // no draws. If the applicant personally declines the quote, no loan exists
    // and therefore no default/recovery inputs are drawn.
    const drawnThreshold = borrower?.rateThresholdBps ?? drawRateThresholdBps(world.prng);
    const effectiveThreshold = effectiveRateThresholdBps(truth, drawnThreshold);
    if (rateBps > effectiveThreshold) {
      result = 'declined-terms';
      reason = 'rate';
      if (borrower !== undefined) {
        borrower.coolingUntilDay = day + BORROWER_RATE_REFUSAL_COOLING_OFF_DAYS;
        borrower.lastLoanSetback = { day, lender: 'you' };
      }
    }
  }

  if (result === 'approved' && amount <= 0) {
    result = 'declined-terms';
    reason = 'rate';
  }
  const application: LoanApplication = {
    id: `loan-${world.nextLoanNumber}`,
    day,
    amount,
    requestedAmount,
    termDays,
    assessment,
    rateBps,
    result,
    reason,
    borrowerId,
  };
  world.nextLoanNumber += 1;
  world.loanApplications.push(application);
  const excess = world.loanApplications.length - LOAN_APPLICATION_HISTORY_LIMIT;
  if (excess > 0) world.loanApplications.splice(0, excess);

  const figures = world.lendingFiguresToday;
  if (result !== 'approved') {
    if (reason === 'risk') figures.declinedRisk += 1;
    else if (reason === 'reserves') figures.declinedReserves += 1;
    else if (reason === 'emergency-borrowing') figures.declinedEmergencyBorrowing += 1;
    else {
      figures.declinedTerms += 1;
      world.loanBandStats[decisionRisk].declinedTerms += 1;
    }
    return application;
  }

  figures.approved += 1;
  figures.amountLent = toMoney(figures.amountLent + amount);
  world.loanBandStats[decisionRisk].loansMade += 1;
  world.loanBandStats[decisionRisk].amountLent = toMoney(
    world.loanBandStats[decisionRisk].amountLent + amount,
  );
  // Every approved loan draws its stress value and trouble day: the default
  // verdict is no longer predetermined at approval, it is tested against the
  // economy in force when the trouble day arrives. The stress draw sits in
  // the exact position of the retired defaults draw; the trouble-day draw is
  // now unconditional, which intentionally changes the draw count.
  const stressValue = nextPrng(world.prng);
  const troubleDayOfTerm = 1 + Math.floor(nextPrng(world.prng) * termDays);
  // Recovery inputs for every loan, since any loan can now default. Same
  // streams, same order as before: means copied from the borrower record or
  // drawn one-off for a walk-in, then noise, then delay, all from the
  // independent credit stream.
  const recoveryMeans = borrower?.means ?? drawMeans(world.creditPrng, truth);
  const recoveryNoise = nextPrng(world.creditPrng);
  const recoveryDelayDays =
    LOAN_RECOVERY_DELAY_MIN_DAYS +
    Math.floor(nextPrng(world.creditPrng) * LOAN_RECOVERY_DELAY_SPAN_DAYS);
  const rawDefaultChance =
    borrower === undefined
      ? defaultChance(truth)
      : (defaultChance(truth) * toleranceDefaultFactorBps(borrower.rateThresholdBps)) / 10_000;
  const loan: ActiveLoan = {
    id: application.id,
    amount,
    outstanding: amount,
    rateBps,
    termDays,
    assessment,
    pricingBand: decisionRisk,
    approvedDay: day,
    interestRemainder: 0,
    stressValue,
    troubleDayOfTerm,
    // Prototype (second study): the hazard quantile this loan must accrue to
    // default, derived from the same stress draw, and the accumulated hazard
    // so far. Present only when the one-clock flag is on; the default game
    // never reads them.
    ...(oneClockEconomy()
      ? { hazardQuantile: oneClockHazardQuantile(stressValue), cumHazard: 0 }
      : {}),
    baseDefaultChance: oneClockEconomy()
      ? rawDefaultChance * oneClockDefaultChanceScale(termMonths)
      : rawDefaultChance,
    recoveryMeans,
    recoveryNoise,
    recoveryDelayDays,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId,
    ...(oneClockEconomy()
      ? {
          termMonths,
          instalmentsPaid: 0,
          nextInstalmentDay: firstInstalmentDay(world, borrower ?? null, day),
          unpaidInterestPence: toMoney(0),
        }
      : {}),
  };
  world.loans.push(loan);
  if (oneClockEconomy() && ONE_CLOCK_LEVERS.arrangementFeeBps > 0) {
    // Measurement lever: an upfront arrangement fee netted from the
    // proceeds. The loan books at full principal; the fee returns to
    // reserves as income in the same minute, so the bank parts with
    // principal-minus-fee of cash. Balanced: reserves +fee, income -fee.
    const feePence = Math.floor((amount * ONE_CLOCK_LEVERS.arrangementFeeBps) / 10_000);
    if (feePence > 0) {
      postTransaction(world.ledger, world.tick, `Arrangement fee ${loan.id}`, [
        { accountId: ACCOUNT_IDS.reserves, amount: toMoney(feePence) },
        { accountId: ACCOUNT_IDS.feeIncome, amount: toMoney(0 - feePence) },
      ]);
    }
  }
  // The season's lending evidence for Castlegate's loan-rate review: only
  // the poaching margin counts, so a Castlegate customer borrowing here is
  // tallied against the society and a home borrower is unremarkable.
  if (borrower !== undefined && borrower.bank === 'castlegate') {
    world.town.rival.seasonLending.castlegateCustomersBorrowedFromYou += 1;
  }
  postTransaction(world.ledger, world.tick, `Loan approved ${application.id}`, [
    { accountId: ACCOUNT_IDS.loans, amount },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - amount) },
  ]);
  // A new loan to someone with a current account here pays into that account,
  // and what they borrowed for is bought the same day: the proceeds arrive and
  // leave by transfer, so the bank ends exactly where it does for everyone
  // else. The two ledger transactions net out on deposits; the second is what
  // moves reserves. */
  const borrowerAccount =
    borrower === undefined
      ? undefined
      : world.savingsAccounts.find(
          (account) => account.residentId === borrower.id && account.product === 'current',
        );
  if (borrowerAccount !== undefined) {
    postTransaction(world.ledger, world.tick, `Loan proceeds ${application.id}`, [
      { accountId: ACCOUNT_IDS.reserves, amount },
      { accountId: ACCOUNT_IDS.currentDeposits, amount: toMoney(0 - amount) },
    ]);
    borrowerAccount.balance = toMoney(borrowerAccount.balance + amount);
    postTransaction(world.ledger, world.tick, `Loan proceeds spent ${application.id}`, [
      { accountId: ACCOUNT_IDS.currentDeposits, amount },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - amount) },
    ]);
    borrowerAccount.balance = toMoney(borrowerAccount.balance - amount);
    world.moneyFlows.loanProceedsToCurrentPence += amount;
  }
  return application;
}

function interestAccrual(
  balance: Money,
  rateBps: number,
  remainder: number,
): { interest: Money; remainder: number } {
  const denominator = BigInt(10_000 * interestYearDays());
  const numerator = BigInt(balance) * BigInt(rateBps) + BigInt(remainder);
  return {
    interest: toMoney(Number(numerator / denominator)),
    remainder: Number(numerator % denominator),
  };
}

/** Prototype instalment scheduling: the first payday of the borrower on or
 * after thirty days from `fromDay` — the monthly interval — or exactly
 * thirty days on for a walk-in with no borrower record. Pay cadence is a
 * resident property, so a borrower who banks elsewhere still has paydays. */
function firstInstalmentDay(
  world: World,
  borrower: { person: { livelihood: Livelihood } } | null,
  fromDay: number,
): number {
  const month = fromDay + 30;
  if (borrower === null) return month;
  for (let day = month; day < month + 8; day += 1) {
    if (isPayday(borrower.person.livelihood, day)) return day;
  }
  return month;
}

/**
 * Midnight loan processing: each active loan pays interest on its outstanding
 * balance plus an equal daily share of principal (the last day takes the
 * remainder), unless it defaults that day, in which case the outstanding
 * balance is written off. Repaid and written-off loans leave the active list.
 */
/**
 * The default chance a borrower-linked loan is tested against tonight. While
 * a shock covers the borrower's group the hidden truth is one band worse —
 * high stays high but its chance is multiplied — recomputed from the borrower
 * record so the arithmetic matches the approval-time baking exactly when no
 * shock applies. Pure and draw-free.
 */
export function loanNightDefaultChance(
  loan: { borrowerId: string | null; baseDefaultChance: number },
  world: World,
  day: number,
): number {
  if (loan.borrowerId === null) return loan.baseDefaultChance;
  const shock = world.livelihoodShocks.shock;
  if (shock === null) return loan.baseDefaultChance;
  const borrower = findResident(world.town.residents, loan.borrowerId);
  if (borrower === undefined) return loan.baseDefaultChance;
  const truth = effectiveCreditworthiness(
    borrower.creditworthiness,
    borrower.person.livelihood,
    shock,
    day,
    LIVELIHOOD_SHOCK_RULES.shockDurationDays,
  );
  const multiplier = shockHighDefaultMultiplier(
    borrower.creditworthiness,
    borrower.person.livelihood,
    shock,
    day,
    LIVELIHOOD_SHOCK_RULES.shockDurationDays,
    LIVELIHOOD_SHOCK_RULES.highBandDefaultMultiplier,
  );
  // Lifelong-high borrowers in the hit group keep a high truth — there is no
  // worse band — so only the multiplier marks them; the base chance is right
  // only when neither mechanism bites.
  if (truth === borrower.creditworthiness && multiplier === 1) return loan.baseDefaultChance;
  return (
    ((defaultChance(truth) * toleranceDefaultFactorBps(borrower.rateThresholdBps)) / 10_000) *
    multiplier
  );
}

export function processLoansMidnight(world: World): LoanWrittenOffEvent | null {
  const figures = world.lendingFiguresToday;
  const day = worldTimeAtTick(world.tick).day;
  let writeOffCount = 0;
  let writtenOffPence = 0;
  for (const loan of [...world.loans]) {
    loan.daysElapsed += 1;
    const economyFactor = localEconomyDefaultFactor(world.localEconomy.condition);
    const nightChance = loanNightDefaultChance(loan, world, day);
    let troubled: boolean;
    if (oneClockEconomy() && loan.hazardQuantile !== undefined) {
      // Prototype (second study): accrue tonight's hazard — band rate scaled
      // by livelihood, the local economy and any shock multiplier — and
      // default when the accumulation crosses the loan's quantile. The shock
      // band-worsening is already inside nightChance relative to the base
      // chance, so scaling by their ratio reproduces it without new draws.
      const baseChance = loan.baseDefaultChance;
      const shockScale = baseChance > 0 ? nightChance / baseChance : 1;
      const borrowerLivelihood =
        loan.borrowerId !== null
          ? (world.town.residents.find((r) => r.id === loan.borrowerId)?.person.livelihood ??
            null)
          : null;
      const livelihoodFactor =
        borrowerLivelihood !== null
          ? (ONE_CLOCK_HAZARD_LIVELIHOOD_FACTOR[borrowerLivelihood] ?? 1)
          : 1;
      const borrowerTruth =
        loan.borrowerId !== null
          ? (world.town.residents.find((r) => r.id === loan.borrowerId)?.creditworthiness ??
            null)
          : null;
      const truth =
        borrowerTruth ??
        (loan.pricingBand === 'high' ? 'high' : loan.pricingBand === 'medium' ? 'medium' : 'low');
      loan.cumHazard =
        (loan.cumHazard ?? 0) +
        oneClockNightlyHazard(truth) * livelihoodFactor * economyFactor * shockScale;
      troubled = loan.cumHazard >= loan.hazardQuantile;
    } else {
      troubled =
        loan.troubleDayOfTerm === loan.daysElapsed && loan.stressValue < nightChance * economyFactor;
    }
    // The shock's extra chance to go bad: one scheduled check within the
    // window, tested at the worsened chance with the economy factor scaled by
    // the tunable extra-check factor, on top of the normal trouble day so the
    // shock is not diluted.
    const extraCheck = world.livelihoodShocks.extraChecks.find(
      (check) => check.loanId === loan.id && check.day === day,
    );
    const extraHit =
      !oneClockEconomy() &&
      extraCheck !== undefined &&
      extraCheck.stressValue <
        nightChance * economyFactor * LIVELIHOOD_SHOCK_RULES.extraCheckDefaultFactor;
    if (troubled || extraHit) {
      postTransaction(world.ledger, world.tick, `Loan written off ${loan.id}`, [
        { accountId: ACCOUNT_IDS.loanLosses, amount: loan.outstanding },
        { accountId: ACCOUNT_IDS.loans, amount: toMoney(0 - loan.outstanding) },
      ]);
      figures.defaults += 1;
      figures.amountWrittenOff = toMoney(figures.amountWrittenOff + loan.outstanding);
      writeOffCount += 1;
      writtenOffPence += loan.outstanding;
      world.loanBandStats[loan.pricingBand].defaulted += 1;
      world.loanBandStats[loan.pricingBand].amountWrittenOff = toMoney(
        world.loanBandStats[loan.pricingBand].amountWrittenOff + loan.outstanding,
      );
      world.pendingRecoveries.push({
        loanId: loan.id,
        borrowerId: loan.borrowerId,
        dueDay: worldTimeAtTick(world.tick).day + loan.recoveryDelayDays,
        outstandingAtDefault: loan.outstanding,
        means: loan.recoveryMeans,
        noise: loan.recoveryNoise,
        pricingBand: loan.pricingBand,
      });
      noteLoanDefaulted(world, loan.borrowerId);
      world.loans = world.loans.filter((candidate) => candidate.id !== loan.id);
      continue;
    }

    // Prototype cadence: interest accrues unpaid every night; the monthly
    // instalment — a twelfth, twenty-fourth or thirty-sixth of principal
    // plus everything accrued — debits on the borrower's payday. Default
    // game: interest posts nightly and principal shares debit every night.
    const monthly = oneClockEconomy() && loan.termMonths !== undefined;
    const accrual = interestAccrual(loan.outstanding, loan.rateBps, loan.interestRemainder);
    loan.interestRemainder = accrual.remainder;
    const finalDay = monthly
      ? (loan.instalmentsPaid ?? 0) >= (loan.termMonths ?? 1) - 1
      : loan.daysElapsed >= loan.termDays;
    if (monthly) {
      loan.unpaidInterestPence = toMoney((loan.unpaidInterestPence ?? 0) + accrual.interest);
    }
    const interest = monthly ? 0 : accrual.interest;
    const principal = monthly
      ? finalDay
        ? toMoney(loan.amount - loan.principalRepaid)
        : toMoney(Math.floor(loan.amount / (loan.termMonths ?? 1)))
      : finalDay
        ? toMoney(loan.amount - loan.principalRepaid)
        : toMoney(Math.floor(loan.amount / loan.termDays));
    const dueToday = monthly ? loan.nextInstalmentDay === day : true;
    if (monthly && !dueToday) continue;

    // Repayments come out of the borrower's current account when they bank
    // here: deposits fall instead of reserves arriving. Whatever the account
    // cannot cover still arrives from outside, as before.
    // Second study: the missed-instalment fee — a small flat charge added
    // to what is due when the borrower's account cannot cover the instalment
    // in full. Ties to the later missed-payment-default work; here it is
    // only a fee.
    const missedFee =
      monthly && ONE_CLOCK_LEVERS.missedInstalmentFeePence > 0 && loan.borrowerId !== null
        ? ONE_CLOCK_LEVERS.missedInstalmentFeePence
        : 0;
    const totalDue = monthly
      ? principal + (loan.unpaidInterestPence ?? 0)
      : principal + interest;
    const borrowerAccount =
      loan.borrowerId === null
        ? undefined
        : world.savingsAccounts.find(
            (account) => account.residentId === loan.borrowerId && account.product === 'current',
          );
    const fromAccount =
      borrowerAccount === undefined ? 0 : Math.min(borrowerAccount.balance, totalDue);
    let shortfall = totalDue - fromAccount;
    if (monthly && shortfall > 0 && missedFee > 0) {
      loan.instalmentsMissed = (loan.instalmentsMissed ?? 0) + 1;
      shortfall += missedFee;
    }
    if (borrowerAccount !== undefined) world.moneyFlows.repaymentsDue += 1;
    if (fromAccount > 0 && borrowerAccount !== undefined) {
      borrowerAccount.balance = toMoney(borrowerAccount.balance - fromAccount);
      world.moneyFlows.repaymentsFromCurrentPence += fromAccount;
    }
    if (shortfall > 0 && borrowerAccount !== undefined) {
      world.moneyFlows.repaymentShortfalls += 1;
      world.moneyFlows.repaymentShortfallPence += shortfall;
    }
    const interestPaid = monthly ? (loan.unpaidInterestPence ?? 0) : interest;
    postTransaction(world.ledger, world.tick, `Loan repayment ${loan.id}`, [
      ...(shortfall > 0 ? [{ accountId: ACCOUNT_IDS.reserves, amount: toMoney(shortfall) }] : []),
      ...(fromAccount > 0
        ? [{ accountId: ACCOUNT_IDS.currentDeposits, amount: toMoney(fromAccount) }]
        : []),
      { accountId: ACCOUNT_IDS.loans, amount: toMoney(0 - principal) },
      { accountId: ACCOUNT_IDS.loanInterestIncome, amount: toMoney(0 - interestPaid) },
      ...(monthly && shortfall > totalDue - fromAccount && missedFee > 0
        ? [{ accountId: ACCOUNT_IDS.feeIncome, amount: toMoney(0 - missedFee) }]
        : []),
    ]);
    loan.outstanding = toMoney(loan.outstanding - principal);
    loan.principalRepaid = toMoney(loan.principalRepaid + principal);
    figures.principalRepaid = toMoney(figures.principalRepaid + principal);
    figures.interestReceived = toMoney(figures.interestReceived + interestPaid);
    world.loanBandStats[loan.pricingBand].interestReceived = toMoney(
      world.loanBandStats[loan.pricingBand].interestReceived + interestPaid,
    );
    if (monthly) {
      loan.unpaidInterestPence = toMoney(0);
      loan.instalmentsPaid = (loan.instalmentsPaid ?? 0) + 1;
      const borrower =
        loan.borrowerId === null
          ? null
          : (findResident(world.town.residents, loan.borrowerId) ?? null);
      loan.nextInstalmentDay = firstInstalmentDay(world, borrower, day);
    }
    if (finalDay) {
      world.loanBandStats[loan.pricingBand].repaid += 1;
      noteLoanRepaid(world, loan.borrowerId);
      world.loans = world.loans.filter((candidate) => candidate.id !== loan.id);
    }
  }
  // Extra checks are one-shot: once their day has passed — or their loan has
  // left the book for any reason — they are moot and drop out of the state.
  // The union of both books: Castlegate's loans face the same shocks, and
  // their checks fire in the rival processing earlier this same midnight.
  const activeLoanIds = new Set(world.loans.map((loan) => loan.id));
  for (const loan of world.town.rival.loans) activeLoanIds.add(loan.id);
  world.livelihoodShocks.extraChecks = world.livelihoodShocks.extraChecks.filter(
    (check) => check.day > day && activeLoanIds.has(check.loanId),
  );
  return writeOffCount === 0
    ? null
    : {
        type: 'loan.written-off',
        tick: world.tick,
        count: writeOffCount,
        totalWrittenOffPence: toMoney(writtenOffPence),
      };
}

/**
 * Net pence recovered on a defaulted loan. The raw noise has a 15% zero floor;
 * otherwise it is rescaled and square-rooted. Means exponent 0.2 keeps wealth
 * influential but noisy. The economy-scaled gross share is re-clamped to 85%,
 * then the 20% collection cost is deducted before integer flooring.
 */
export function calculateNetRecovery(
  outstandingAtDefault: Money,
  means: number,
  noise: number,
  condition: LocalEconomyCondition,
): Money {
  if (noise < LOAN_RECOVERY_ZERO_NOISE_THRESHOLD || means <= 0) return toMoney(0);
  const scaledNoise =
    (noise - LOAN_RECOVERY_ZERO_NOISE_THRESHOLD) / (1 - LOAN_RECOVERY_ZERO_NOISE_THRESHOLD);
  const baseShare = Math.min(
    LOAN_RECOVERY_MAX_GROSS_SHARE,
    LOAN_RECOVERY_MAX_GROSS_SHARE *
      Math.pow(means, LOAN_RECOVERY_MEANS_EXPONENT) *
      Math.pow(scaledNoise, LOAN_RECOVERY_NOISE_EXPONENT),
  );
  const economicShare = Math.min(
    LOAN_RECOVERY_MAX_GROSS_SHARE,
    baseShare * localEconomyRecoveryFactor(condition),
  );
  const grossPence = Math.floor(outstandingAtDefault * economicShare);
  const netPence = Math.floor(grossPence * (1 - LOAN_RECOVERY_COLLECTION_COST_SHARE));
  return toMoney(Math.min(outstandingAtDefault, Math.max(0, netPence)));
}

/**
 * Posts recoveries whose due day has arrived. `step` calls this after the
 * midnight weather/local-economy transition and after daily figures roll, so
 * the economy factor is the condition for the due day and the income belongs
 * to that day's lending figures. Multiple due recoveries post in schedule order.
 */
export function processLoanRecoveriesMidnight(world: World): void {
  const day = worldTimeAtTick(world.tick).day;
  const due = world.pendingRecoveries.filter((recovery) => recovery.dueDay <= day);
  if (due.length === 0) return;
  const dueLoanIds = new Set(due.map((recovery) => recovery.loanId));
  world.pendingRecoveries = world.pendingRecoveries.filter(
    (recovery) => !dueLoanIds.has(recovery.loanId),
  );
  for (const recovery of due) {
    const amount = calculateNetRecovery(
      recovery.outstandingAtDefault,
      recovery.means,
      recovery.noise,
      world.localEconomy.condition,
    );
    postTransaction(world.ledger, world.tick, `Loan recovery ${recovery.loanId}`, [
      { accountId: ACCOUNT_IDS.reserves, amount },
      { accountId: ACCOUNT_IDS.recoveries, amount: toMoney(0 - amount) },
    ]);
    world.lendingFiguresToday.recovered = toMoney(world.lendingFiguresToday.recovered + amount);
    world.loanBandStats[recovery.pricingBand].recovered = toMoney(
      world.loanBandStats[recovery.pricingBand].recovered + amount,
    );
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
