/**
 * One-clock study, section 2: do loan sizes fit incomes?
 *
 * Pure arithmetic over the town register as it stands — no stepping, no
 * simulation change. For each resident the script reads livelihood, means,
 * creditworthiness and borrowing disposition straight from the generated
 * world, then answers:
 *
 *  - the annual pay each livelihood implies, at each resident's own means
 *    and at the base rate (means multiplier 1.0), with the spread;
 *  - the largest loan whose first-month instalment — monthly principal plus
 *    a month of interest on the full amount, the heaviest month — is no more
 *    than a set share of take-home pay, at 7% and 10% over 12/24/36 months,
 *    at 35% with 25% and 45% sensitivities, summed across the town;
 *  - the same sums under a wider, right-skewed pay spread proposal;
 *  - today's ask distribution for comparison.
 *
 * The affordability arithmetic is exported pure so tests can pin it.
 */
import { createWorld, averagePeriodPayPence, payCadence, type Resident } from '@reserve/sim';

/** Monthly take-home in pence: weekly pay scaled by 52/12, monthly as is. */
export function monthlyPayPence(periodPayPence: number, cadence: 'weekly' | 'monthly'): number {
  return cadence === 'weekly' ? (periodPayPence * 52) / 12 : periodPayPence;
}

/** The first-month instalment on a loan: a termth of principal plus one
 * month of interest on the full amount — the heaviest month of the loan,
 * since interest falls as principal repays. */
export function firstMonthInstalmentPence(
  amountPence: number,
  rateBps: number,
  termMonths: number,
): number {
  return amountPence / termMonths + (amountPence * rateBps) / (10_000 * 12);
}

/** The largest loan in whole £100 steps whose first-month instalment is no
 * more than `share` of monthly take-home. Inverting the instalment formula:
 * amount x (1/term + rate/1200) <= share x pay. */
export function maxAffordableLoanPence(
  monthlyPayPenceValue: number,
  rateBps: number,
  termMonths: number,
  share: number,
): number {
  const perUnit = 1 / termMonths + rateBps / (10_000 * 12);
  const exact = (share * monthlyPayPenceValue) / perUnit;
  return Math.max(0, Math.floor(exact / 10_000) * 10_000);
}

/** Today's means-to-pay multiplier: 0.75 + 0.5 x means, a narrow band. */
export function currentMeansMultiplier(means: number): number {
  return 0.75 + 0.5 * means;
}

/** The wider, right-skewed proposal: pay is livelihood base times
 * 0.3 + 2.25 x means^2. The square makes the spread right-skewed — most
 * residents sit below the base rate, a few well above it: at means 0 pay is
 * 30% of base, at the median means (about 0.5) about 86%, at means 1 it is
 * 2.55x. The coefficients are mean-preserving against the register as it
 * stands: E[means^2] measures 0.31, so the town's total pay is unchanged at
 * 0.3 + 2.25 x 0.31 = 1.0 — the proposal moves pay across people, it does
 * not invent it. The shape follows UK earnings, where the 90th percentile
 * of full-time pay is roughly treble the 10th within most occupations,
 * rather than today's +-25% band. */
export function proposedMeansMultiplier(means: number): number {
  return 0.3 + 2.25 * means * means;
}

interface ResidentRow {
  livelihood: string;
  means: number;
  creditworthiness: string;
  wouldEverBorrow: boolean;
  periodPayPence: number;
  annualPayPence: number;
  monthlyPayPence: number;
}

function residentRow(resident: Resident): ResidentRow {
  const periodPay = averagePeriodPayPence(resident);
  const cadence = payCadence(resident.person.livelihood);
  const monthly = monthlyPayPence(periodPay, cadence);
  return {
    livelihood: resident.person.livelihood,
    means: resident.means,
    creditworthiness: resident.creditworthiness,
    wouldEverBorrow: resident.wouldEverBorrow,
    periodPayPence: periodPay,
    annualPayPence: monthly * 12,
    monthlyPayPence: monthly,
  };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[index] ?? 0;
}

function median(values: readonly number[]): number {
  return percentile(
    [...values].sort((a, b) => a - b),
    50,
  );
}

function mean(values: readonly number[]): number {
  return values.reduce((t, v) => t + v, 0) / Math.max(values.length, 1);
}

interface Args {
  seeds: number[];
  counterfactualMultiplier: 'current' | 'proposed' | 'both';
}

function parseArgs(argv: readonly string[]): Args {
  let seedStart = 1;
  let seedEnd = 10;
  let counterfactualMultiplier: Args['counterfactualMultiplier'] = 'both';
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = argv[index + 1];
    if (arg === '--seeds' && value !== undefined) {
      const match = /^(\d+)-(\d+)$/.exec(value);
      if (match === null) throw new Error('--seeds must be START-END');
      seedStart = Number(match[1]);
      seedEnd = Number(match[2]);
      index += 1;
    } else if (arg === '--multiplier' && value !== undefined) {
      if (value !== 'current' && value !== 'proposed' && value !== 'both') {
        throw new Error('--multiplier must be current, proposed or both');
      }
      counterfactualMultiplier = value;
      index += 1;
    }
  }
  return {
    seeds: Array.from({ length: seedEnd - seedStart + 1 }, (_, i) => seedStart + i),
    counterfactualMultiplier,
  };
}

const RATES_BPS = [700, 1000] as const;
const TERMS_MONTHS = [12, 24, 36] as const;
const SHARES = [0.25, 0.35, 0.45] as const;

export interface AffordabilityCell {
  rateBps: number;
  termMonths: number;
  share: number;
  borrowersCounted: number;
  borrowersWithAnyAffordable: number;
  townTotalPence: number;
  medianMaxLoanPence: number;
}

/** The affordability matrix over a set of resident rows: for each resident
 * who would ever borrow, the largest affordable loan at each combination,
 * summed across the town. Rows carry their own monthly pay, so the two pay
 * spreads are just two ways of building the rows. */
export function affordabilityMatrix(
  rows: ReadonlyArray<Pick<ResidentRow, 'wouldEverBorrow' | 'monthlyPayPence'>>,
): AffordabilityCell[] {
  const cells: AffordabilityCell[] = [];
  const borrowers = rows.filter((row) => row.wouldEverBorrow);
  for (const rateBps of RATES_BPS) {
    for (const termMonths of TERMS_MONTHS) {
      for (const share of SHARES) {
        const maximums = borrowers.map((row) =>
          maxAffordableLoanPence(row.monthlyPayPence, rateBps, termMonths, share),
        );
        cells.push({
          rateBps,
          termMonths,
          share,
          borrowersCounted: borrowers.length,
          borrowersWithAnyAffordable: maximums.filter((m) => m >= 100_000).length,
          townTotalPence: maximums.reduce((t, v) => t + v, 0),
          medianMaxLoanPence: median(maximums),
        });
      }
    }
  }
  return cells;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const rows: ResidentRow[] = [];
  let townCount = 0;
  for (const seed of args.seeds) {
    const world = createWorld({ seed, startingCash: 5_000_000, plotId: 'high-street' });
    townCount = world.town.residents.length;
    for (const resident of world.town.residents) {
      rows.push(residentRow(resident));
    }
  }
  const towns = args.seeds.length;
  const perTown = rows.length / towns;

  const livelihoods = [...new Set(rows.map((row) => row.livelihood))].sort();
  const payStats = livelihoods.map((livelihood) => {
    const group = rows.filter((row) => row.livelihood === livelihood);
    const annual = group.map((row) => row.annualPayPence).sort((a, b) => a - b);
    const meansSorted = group.map((row) => row.means).sort((a, b) => a - b);
    const baseAnnual = mean(
      group.map((row) => row.annualPayPence / currentMeansMultiplier(row.means)),
    );
    return {
      livelihood,
      residentsPerTown: group.length / towns,
      meanAnnualAtOwnMeansPence: mean(annual),
      p10AnnualPence: percentile(annual, 10),
      medianAnnualPence: percentile(annual, 50),
      p90AnnualPence: percentile(annual, 90),
      baseAnnualPence: baseAnnual,
      meansP10: percentile(meansSorted, 10),
      meansMedian: median(group.map((row) => row.means)),
      meansP90: percentile(meansSorted, 90),
      borrowersShare: group.filter((row) => row.wouldEverBorrow).length / Math.max(group.length, 1),
    };
  });

  // Counterfactual pay spread: rebuild monthly pay with the candidate
  // multiplier and run the same matrix, so both spreads price the same
  // people. annualPayPence embeds the current multiplier; divide it out.
  const rebuild = (multiplier: (means: number) => number) =>
    rows.map((row) => {
      const baseMonthly = row.monthlyPayPence / currentMeansMultiplier(row.means);
      return {
        wouldEverBorrow: row.wouldEverBorrow,
        monthlyPayPence: baseMonthly * multiplier(row.means),
      };
    });

  const matrices: Record<string, AffordabilityCell[]> = {};
  if (args.counterfactualMultiplier !== 'proposed') {
    matrices['current'] = affordabilityMatrix(rows);
  }
  if (args.counterfactualMultiplier !== 'current') {
    matrices['proposed'] = affordabilityMatrix(rebuild(proposedMeansMultiplier));
  }

  // Today's asks: the ask formula is means-driven with a uniform unit draw;
  // evaluated at unit 0.5 — the centre of the distribution — per risk band,
  // at the neutral economy factor of 1. Constants mirror the sim: base max
  // £5,200, means span £21,350, min £1,000, step £100, hard max £25,000.
  const askStats = ['low', 'medium', 'high'].map((band) => {
    const group = rows.filter((row) => row.creditworthiness === band && row.wouldEverBorrow);
    const asks = group.map((row) => {
      const rawMax = Math.round(520_000 + 2_135_000 * row.means);
      const maxPence = Math.min(2_500_000, Math.max(100_000, rawMax));
      const steps = Math.floor((maxPence - 100_000) / 10_000) + 1;
      return 100_000 + 10_000 * Math.floor(0.5 * steps);
    });
    return {
      band,
      borrowersPerTown: group.length / towns,
      meanCentralAskPence: mean(asks),
      medianCentralAskPence: median(asks),
    };
  });

  const output = {
    seeds: args.seeds,
    residentsPerTown: perTown,
    townCount,
    borrowersPerTown: rows.filter((row) => row.wouldEverBorrow).length / towns,
    payStats,
    matrices,
    askStats,
  };
  console.log(JSON.stringify(output, null, 2));
}

const isMain = process.argv[1]?.endsWith('incomeAndAffordability.ts') === true;
if (isMain) main();
