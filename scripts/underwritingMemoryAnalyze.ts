/**
 * Analysis for the underwriting-memory measurement. Reads merged driver
 * outputs (scripts/underwritingMemoryMeasure.ts) and prints the comparison
 * the brief asks for, as markdown rows ready for docs/lean-bank-findings.md:
 *
 *   node scripts/underwritingMemoryAnalyze.ts --window 90 \
 *     before-50=.artifacts/measure/before-acc50-s1-50.json \
 *     after-50=.artifacts/measure/after90-acc50-s1-50.json [...more pairs]
 *
 * Definitions, exactly as the brief states them:
 * - "Loans approved to truly high-risk borrowers": applications with result
 *   approved whose borrower truth is high, counted per loan, with the share
 *   of all approved loans.
 * - "Declined because of an old rating": declined for risk with an interview
 *   that was not high, while a remembered high rating sat within the window
 *   of the application day — under Normal both low and medium pass on the
 *   interview alone, so the memory is the only possible cause. Counted here
 *   only for borrowers whose truth is low or medium: the cost of the rule.
 * - Write-offs use the harness's per-loan recovery-start records.
 * - Loan interest is the median per-run total over the run's elapsed days;
 *   day-120 money is the median across runs (closed banks keep their closing
 *   figure, matching every other lean-bank table).
 * - Closures plus administrations counts runs with either ending.
 */

import { readFileSync } from 'node:fs';

interface ApplicationRecord {
  day: number;
  result: string;
  assessment: string;
  reason: string | null;
  truth: string | null;
  rememberedHighDay: number | null;
}

interface RunRecord {
  seed: number;
  closedDay: number | null;
  administrationDay: number | null;
  elapsedDays: number;
  applications: ApplicationRecord[];
  writeOffs: Array<{ day: number; amountPence: number }>;
  snapshots: Record<string, { ownMoneyPence: number }>;
  perDayPence: { loanInterest: number };
}

function load(path: string): RunRecord[] {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as { runs: RunRecord[] };
  return parsed.runs;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function pounds(pence: number): string {
  return `£${Math.round(pence / 100).toLocaleString('en-GB')}`;
}

export interface RowMeasurement {
  highApproved: number;
  approved: number;
  memoryDeclineCostCount: number;
  memoryDeclineTotalCount: number;
  writeOffCount: number;
  writeOffPence: number;
  medianLoanInterestPence: number;
  medianDay120Pence: number;
  closuresPlusAdministrations: number;
  runs: number;
}

export function measureRuns(runs: readonly RunRecord[], windowDays: number): RowMeasurement {
  let highApproved = 0;
  let approved = 0;
  let memoryDeclineCostCount = 0;
  let memoryDeclineTotalCount = 0;
  let writeOffCount = 0;
  let writeOffPence = 0;
  for (const run of runs) {
    writeOffCount += run.writeOffs.length;
    writeOffPence += run.writeOffs.reduce((total, writeOff) => total + writeOff.amountPence, 0);
    for (const application of run.applications) {
      if (application.result === 'approved') {
        approved += 1;
        if (application.truth === 'high') highApproved += 1;
      }
      const memoryCaused =
        application.result === 'declined' &&
        application.reason === 'risk' &&
        application.assessment !== 'high' &&
        application.rememberedHighDay !== null &&
        application.day - application.rememberedHighDay <= windowDays;
      if (memoryCaused) {
        memoryDeclineTotalCount += 1;
        if (application.truth === 'low' || application.truth === 'medium') {
          memoryDeclineCostCount += 1;
        }
      }
    }
  }
  return {
    highApproved,
    approved,
    memoryDeclineCostCount,
    memoryDeclineTotalCount,
    writeOffCount,
    writeOffPence,
    medianLoanInterestPence: median(
      runs.map((run) => run.perDayPence.loanInterest * run.elapsedDays),
    ),
    medianDay120Pence: median(runs.map((run) => run.snapshots['120']?.ownMoneyPence ?? 0)),
    closuresPlusAdministrations: runs.filter(
      (run) => run.closedDay !== null || run.administrationDay !== null,
    ).length,
    runs: runs.length,
  };
}

const args = process.argv.slice(2);
let windowDays = 90;
const pairs: Array<{ label: string; path: string }> = [];
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--window') {
    const value = args[index + 1];
    if (value === undefined) throw new Error('missing --window value');
    windowDays = Number(value);
    if (!Number.isSafeInteger(windowDays)) throw new Error('--window must be an integer');
    index += 1;
    continue;
  }
  const match = /^([^=]+)=(.+)$/.exec(arg ?? '');
  if (match === null) throw new Error(`bad argument: ${String(arg)}`);
  pairs.push({ label: match[1] as string, path: match[2] as string });
}
if (pairs.length === 0) throw new Error('no input files');

console.log(`window: ${windowDays} days`);
console.log('');
console.log(
  '| row | high-truth loans approved | share of approved | memory declines (cost / total) | write-offs (count, all seeds) | mean written off per run | median loan interest | median day-120 money | closures+admin |',
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const pair of pairs) {
  const measurement = measureRuns(load(pair.path), windowDays);
  const share =
    measurement.approved === 0
      ? '—'
      : `${((measurement.highApproved / measurement.approved) * 100).toFixed(1)}%`;
  console.log(
    `| ${pair.label} | ${measurement.highApproved} of ${measurement.approved} | ${share} | ` +
      `${measurement.memoryDeclineCostCount} / ${measurement.memoryDeclineTotalCount} | ` +
      `${measurement.writeOffCount} | ${pounds(measurement.writeOffPence / measurement.runs)} | ` +
      `${pounds(measurement.medianLoanInterestPence)} | ${pounds(measurement.medianDay120Pence)} | ` +
      `${measurement.closuresPlusAdministrations}/${measurement.runs} |`,
  );
}
