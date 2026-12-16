import {
  formatCalendarDate,
  formatMoney,
  LOAN_MIN_AMOUNT_PENCE,
  recentHighRiskAssessmentDay,
  type LoanApplication,
  type LoanRisk,
  type Money,
} from '@reserve/sim';

/** Free to lend: reserves minus any pending cash order minus the minimum reserve, floored at 0. */
export function freeToLendPence(
  reservesPence: number,
  pendingCashOrderPence: number,
  loanMinimumReservePence: number,
): number {
  return Math.max(0, reservesPence - pendingCashOrderPence - loanMinimumReservePence);
}

export interface LendingWarningInput {
  hasLoanOfficer: boolean;
  hasUsableLoanDesk: boolean;
  freeToLendPence: number;
}

/** Warning messages for lending states that need the player's attention. */
export function lendingWarnings(input: LendingWarningInput): string[] {
  const warnings: string[] = [];
  if (!input.hasLoanOfficer) {
    warnings.push('No loan officer: no loans will happen.');
  }
  if (!input.hasUsableLoanDesk) {
    warnings.push('No usable loan desk: no loans will happen.');
  }
  if (input.freeToLendPence < LOAN_MIN_AMOUNT_PENCE) {
    warnings.push(
      'Free to lend is below £1,000, the smallest loan: every application will be declined.',
    );
  }
  return warnings;
}

const STRICTNESS_ACCEPTED_BANDS: Record<'strict' | 'normal' | 'loose', readonly LoanRisk[]> = {
  strict: ['low'],
  normal: ['low', 'medium'],
  loose: ['low', 'medium', 'high'],
};

/** Warning when one capped loan accepted by the current strictness exceeds own money. */
export function loanCapWipeOutWarning(
  capsPence: Record<LoanRisk, Money>,
  strictness: 'strict' | 'normal' | 'loose',
  ownMoneyPence: Money,
): string | null {
  if (ownMoneyPence <= 0) return null;
  return STRICTNESS_ACCEPTED_BANDS[strictness].some((band) => capsPence[band] > ownMoneyPence)
    ? 'One bad loan at this cap could wipe out your own money.'
    : null;
}

/** Which risks a strictness accepts, for the control labels. */
export function strictnessAcceptsLine(strictness: 'strict' | 'normal' | 'loose'): string {
  if (strictness === 'strict') return 'accepts low risk only';
  if (strictness === 'normal') return 'accepts low and medium risk';
  return 'accepts all risks';
}

/**
 * The day of the high-risk rating the bank remembered when it declined this
 * application, or null when memory played no part. Pure derivation from the
 * bank's own records: memory is only ever the reason when the interview
 * itself was not high, and the read is anchored at the application day, so
 * the answer is what the decision saw. One edge is unresolvable from the
 * records alone: when a borrower manages a repeat application the same day
 * (rare, but possible), a high recorded by the later visit is indistinguishable
 * from one the earlier decision genuinely consulted — the label can then
 * credit memory for what the prior-defaulter override did. Either way it names
 * a real high rating in the bank's own records, never the hidden truth.
 */
export function applicationMemoryDeclineDay(
  application: Pick<LoanApplication, 'result' | 'reason' | 'assessment' | 'day' | 'borrowerId'>,
  borrower:
    | { assessments: readonly { day: number; risk: LoanRisk; lender: 'you' | 'castlegate' }[] }
    | undefined,
): number | null {
  if (application.result !== 'declined' || application.reason !== 'risk') return null;
  if (application.assessment === 'high') return null;
  if (application.borrowerId === null || borrower === undefined) return null;
  return recentHighRiskAssessmentDay(borrower, application.day);
}

/** Result label for a recorded application in the history list. */
export function applicationResultLabel(
  result: LoanApplication['result'],
  reason: LoanApplication['reason'],
  memoryDeclineDay: number | null = null,
): string {
  if (result === 'approved') return 'Approved';
  if (result === 'declined-terms') return 'Applicant declined the rate';
  if (reason === 'risk') {
    return memoryDeclineDay !== null
      ? `Declined: rated high risk on ${formatCalendarDate(memoryDeclineDay)}`
      : 'Declined: too risky';
  }
  return 'Declined: not enough reserves';
}

/**
 * Lending to Castlegate customers: the count and outstanding principal of
 * active loans whose borrower banks with the rival. Pure aggregation over
 * already-resolved affiliations — the caller decides who banks where.
 */
export function countCastlegateLending(
  loans: readonly { borrowerId: string | null; outstanding: Money }[],
  banksWithCastlegate: (borrowerId: string) => boolean,
): { count: number; outstandingPence: Money } {
  let count = 0;
  let outstandingPence = 0;
  for (const loan of loans) {
    if (loan.borrowerId === null || !banksWithCastlegate(loan.borrowerId)) continue;
    count += 1;
    outstandingPence += loan.outstanding;
  }
  return { count, outstandingPence: outstandingPence as Money };
}

/** The panel line, e.g. "To Castlegate customers: 7 loans, £41,200.00". */
export function castlegateLendingText(count: number, outstandingPence: Money): string {
  const noun = count === 1 ? 'loan' : 'loans';
  return `To Castlegate customers: ${count} ${noun}, ${formatMoney(outstandingPence)}`;
}

/** The reverse-direction panel line, e.g. "Castlegate lends to your
 *  customers: 5 loans, £28,400.00" — the same aggregation over the society's
 *  loan book, filtered to borrowers who bank with you. */
export function rivalLendingToYouText(count: number, outstandingPence: Money): string {
  const noun = count === 1 ? 'loan' : 'loans';
  return `Castlegate lends to your customers: ${count} ${noun}, ${formatMoney(outstandingPence)}`;
}

/** Borrowers currently in the market at the player rate against everyone
 * who would ever borrow, e.g. "142 borrowers in market, of 318 who would
 * ever borrow". The second number is the demand universe — most of the
 * town never borrows at any rate, so measuring against raw population
 * would read as if the market were untapped when it is saturated. */
export function inMarketBorrowersText(count: number, wouldEverBorrow: number): string {
  return `${count} borrowers in market, of ${wouldEverBorrow} who would ever borrow`;
}

export interface RiskCounts {
  low: number;
  medium: number;
  high: number;
}

/** Active loan counts by risk band. */
export function countLoansByRisk(
  loans: readonly { assessment: 'low' | 'medium' | 'high' }[],
): RiskCounts {
  const counts: RiskCounts = { low: 0, medium: 0, high: 0 };
  for (const loan of loans) counts[loan.assessment] += 1;
  return counts;
}
