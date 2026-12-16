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
  LOAN_MAX_AMOUNT_PENCE,
  LOAN_TERM_CHOICES_DAYS,
} from './constants.js';
import { effectiveCreditworthiness, worsenBand } from './livelihoods.js';
import { localEconomyDefaultFactor } from './localEconomy.js';
import { defaultChance, loanNightDefaultChance, populationAskPence } from './loans.js';
import { toMoney, type Money } from './money.js';
import { nextPrng } from './prng.js';
import { noteAssessed, noteLoanDefaulted, noteLoanRepaid, type Resident } from './residents.js';
import type { RivalLoan, RivalLoanApplication } from './rival.js';
import { worldTimeAtTick } from './time.js';
import type { World } from './world.js';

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
  const termDays =
    LOAN_TERM_CHOICES_DAYS[Math.floor(nextPrng(prng) * LOAN_TERM_CHOICES_DAYS.length)] ?? 28;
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
  const amount = toMoney(Math.min(requestedAmount, LOAN_MAX_AMOUNT_PENCE));
  if (decisionRisk === 'high') {
    result = 'declined';
    reason = 'risk';
    resident.lastLoanSetback = { day, lender: 'castlegate' };
  } else {
    band = decisionRisk;
    rateBps = world.town.rivalLoanRatesBps[band];
    const effectiveThreshold = effectiveRateThresholdBps(truth, resident.rateThresholdBps);
    if (rateBps > effectiveThreshold) {
      result = 'declined-terms';
      reason = 'rate';
      resident.coolingUntilDay = day + BORROWER_RATE_REFUSAL_COOLING_OFF_DAYS;
      resident.lastLoanSetback = { day, lender: 'castlegate' };
    }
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
    baseDefaultChance:
      (defaultChance(truth) * toleranceDefaultFactorBps(resident.rateThresholdBps)) / 10_000,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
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
    const finalDay = loan.daysElapsed >= loan.termDays;
    const principal = finalDay
      ? toMoney(loan.amount - loan.principalRepaid)
      : toMoney(Math.floor(loan.amount / loan.termDays));
    loan.outstanding = toMoney(loan.outstanding - principal);
    loan.principalRepaid = toMoney(loan.principalRepaid + principal);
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
