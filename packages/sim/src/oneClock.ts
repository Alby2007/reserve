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
  /** Second study: switch the bank-run trigger off entirely for rows that
   * measure economics rather than liquidity. The leaver arithmetic still
   * runs; the run state never activates. */
  disableBankRuns: false,
  /** Days per week the branch opens, 1-7 (7 = every day, the default). On
   * closed days no customers spawn and staff are not paid — the part-time
   * ladder step. Weekday pattern: the busiest kinds of day stay open first
   * (payday Friday, then market day), so 3 days a week is Fri + market + one
   * ordinary day rather than a uniform spread. */
  openDaysPerWeek: 7,
  /** Single-staff ladder steps: when set, only one employee is hired at the
   * hybrid wage (the officer base, since lending cannot stop), serving both
   * stations by the priority logic in staff.ts. */
  singleStaffHybrid: false,
  /** Flat missed-instalment fee in pence, charged when a monthly instalment
   * cannot be collected in full. Zero disables. */
  missedInstalmentFeePence: 0,
  /** When true, the arrangement fee enters the borrower's cost-of-credit
   * comparison (annualised over the term and added to the advertised rate
   * for lender choice) — the fee-visibility lever the first study lacked. */
  arrangementFeeInChoice: false,
};

/**
 * Second study: borrower need rates. Each would-be borrower develops a need
 * for a loan as a Poisson process at this rate per year, by livelihood. The
 * compressed game's 2.7%/day roll has every borrower in the market within
 * weeks; on the real clock needs must arrive over years or the town
 * exhausts itself in month one. Justification and citation live in the
 * findings: UK households take new unsecured borrowing roughly once every
 * 2-4 years within the credit-active population, with trades and shops
 * lumpier (shorter intervals) and public-sector steadier.
 */
export const ONE_CLOCK_NEED_PER_YEAR: Record<string, number> = {
  'trades-and-works': 0.4,
  'shops-and-market': 0.35,
  'public-jobs': 0.3,
  farming: 0.25,
};

/** Fallback need rate for any livelihood key missing from the table. */
export const ONE_CLOCK_NEED_FALLBACK_PER_YEAR = 1 / 3;

/**
 * Second study: the default hazard model. Instead of one lifetime chance
 * tested on a uniform trouble day, each loan carries a hazard quantile
 * (-ln(1-u) from the same stress draw) and accrues hazard every night at a
 * rate depending on band, livelihood, the local economy and shocks; the
 * loan defaults when the accumulated hazard crosses the quantile. This is
 * the exact inversion method for a time-varying hazard, so downturns
 * accelerate defaults without extra draws. Annual probabilities below are
 * the calm-economy targets: converted nightly as p/365 (the constant-hazard
 * approximation; exact conversion makes no measurable difference at these
 * sizes).
 */
export const ONE_CLOCK_HAZARD_PER_YEAR: Record<'low' | 'medium' | 'high', number> = {
  low: 0.012,
  medium: 0.035,
  high: 0.09,
};

/** Livelihood multipliers on the hazard: steady public employment is safest,
 * lumpy trades and seasonal farming riskier, shops in between. */
export const ONE_CLOCK_HAZARD_LIVELIHOOD_FACTOR: Record<string, number> = {
  'trades-and-works': 1.2,
  'shops-and-market': 1.0,
  'public-jobs': 0.7,
  farming: 1.2,
};

/** Nightly hazard accrual for a band at calm economy, before livelihood,
 * economy and shock multipliers. */
export function oneClockNightlyHazard(risk: 'low' | 'medium' | 'high'): number {
  return ONE_CLOCK_HAZARD_PER_YEAR[risk] / 365;
}

/** The quantile a loan must accumulate to default, from its stress draw.
 * -ln(1-u) with u clamped off 1. */
export function oneClockHazardQuantile(stressValue: number): number {
  return -Math.log(1 - Math.min(stressValue, 1 - 1e-12));
}

/** Annualised arrangement fee in basis points added to the comparison rate
 * for lender choice: fee bps spread over the term in years. */
export function oneClockAnnualisedFeeBps(feeBps: number, termMonths: number): number {
  return Math.round(feeBps / (termMonths / 12));
}

/** Weekday priority for part-time opening, in the day%7 scheme of
 * dayKind: payday Friday (2) first, market Saturday (3) next, then a
 * mid-week day and the rest. A 2-day week is Fri+Sat; a 3-day week adds
 * Wednesday. */
const OPEN_DAY_PRIORITY = [2, 3, 0, 5, 6, 1, 4];

/** Whether the branch opens at all on this day under the part-time lever.
 * Always true in the default game and at 7 days a week. */
export function oneClockBranchOpen(day: number): boolean {
  const days = ONE_CLOCK_LEVERS.openDaysPerWeek;
  if (!enabled || days >= 7) return true;
  return OPEN_DAY_PRIORITY.slice(0, Math.max(1, days)).includes(day % 7);
}
