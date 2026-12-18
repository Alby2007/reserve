/**
 * PROTOTYPE ONLY — the one-clock measurement economy, never to merge.
 * A process-wide switch, off by default, so the default game's determinism
 * snapshots cannot move: nothing reads the flag unless a harness sets it
 * once at process start, and the test suite never does. When on: interest
 * uses a 365-day year, loan terms are 12/24/36 months with monthly
 * instalments on the borrower's payday, asks cap at the affordability rule,
 * and per-loan default chances scale for the longer exposure.
 */

let enabled = false;

export function setOneClockEconomy(on: boolean): void {
  enabled = on;
}

export function oneClockEconomy(): boolean {
  return enabled;
}

/** Days in the interest year: the compressed 28 of the default game, or the
 * real 365 of the prototype. */
export function interestYearDays(): number {
  return enabled ? 365 : 28;
}

/** Term choices in months under the prototype; the default game keeps its
 * 28/56/84-day choices and never consults this. */
export const ONE_CLOCK_TERM_MONTH_CHOICES = [12, 24, 36] as const;

/** Real days per prototype term month count: the game year is exactly 365
 * days, so a year-term is exactly 365. */
export function oneClockTermDays(termMonths: number): number {
  return Math.floor((termMonths * 365) / 12);
}

/** The affordability cap from the study: a borrower's first-month instalment
 * never exceeds this share of their take-home pay. */
export const ONE_CLOCK_AFFORDABILITY_SHARE = 0.35;

/** Per-loan default chance scaling: the prototype charges base x months/24,
 * so a 12-month loan carries half the base chance, 24 months the base, and
 * 36 months 1.5x. The old per-term chances were tested over 1-3 months, so
 * per-year exposure roughly halves — real-world unsecured annual default
 * rates are low single digits, not the compressed clock's implied 25%+.
 * Linear rather than compounded: simple, and slightly conservative for the
 * longer terms. */
export function oneClockDefaultChanceScale(termMonths: number): number {
  return termMonths / 24;
}

/** Measurement levers for the study, mutable process-wide so the harness can
 * set them once per run like the rules overrides. Every default is the
 * no-op value; nothing reads them when the flag is off. They exist to answer
 * "what would it take", never to ship. */
export const ONE_CLOCK_LEVERS = {
  /** Upfront arrangement fee in basis points of principal, netted from the
   * proceeds at creation: the bank disburses the full amount and the fee
   * returns to reserves as income the same minute. */
  arrangementFeeBps: 0,
  /** Multipliers on the teller and loan-officer daily wage bases — the
   * "how many staff does a small town need, paid what" lever. */
  tellerWageScale: 1,
  officerWageScale: 1,
  /** Multiplier on the share of townsfolk who would ever borrow — the
   * borrower-participation lever. */
  borrowShareScale: 1,
  /** Multiplier on first-deposit sizes — the savings-held-per-resident
   * lever. */
  savingsScale: 1,
};
