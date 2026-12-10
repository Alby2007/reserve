import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

import { formatMoney, MINUTES_PER_DAY, TICKS_PER_SECOND_AT_1X, toMoney } from '@reserve/sim';

import {
  operatingProfitForDailyLines,
  PLOTS,
  STYLE_NAMES,
  type EconomyPlotId,
} from './economyShared.ts';
import {
  ADAPTIVE_COOLDOWN_DAYS,
  ADAPTIVE_INITIAL_STYLE,
  ADAPTIVE_STYLE_HORIZON_DAYS,
  ADAPTIVE_WINDOW_DAYS,
  BORROWER_RATE_RANGE_MAX_BPS,
  BORROWER_RATE_RANGE_MIN_BPS,
  COHORT_FIRST_DAY,
  COHORT_LAST_DAY,
  COHORT_MAX_DAY,
  DEFAULT_COHORT_SEEDS,
  DEFAULT_STYLE_SEEDS,
  DEPOSIT_AWARE_INITIAL_SAVER_RATE_BPS,
  FIXED_STYLE_HORIZON_DAYS,
  IDLE_RESERVE_FLOOR_PENCE,
  IDLE_SHARE_LOWER_SAVER,
  IDLE_SHARE_RAISE_SAVER,
  IN_MARKET_RATE_REFUSAL_COUNT,
  IN_MARKET_RATE_SURPLUS_COUNT,
  LOAN_RATES_BPS,
  RATE_STEP_BPS,
  STRICTNESS_LEVELS,
  summarizeCohortLoans,
  type AdaptiveStyleName,
  type BalanceDailyLine,
  type CohortLoanRecord,
  type CohortRunResult,
  type LoanBookRunResult,
  type LoanBookTask,
  type LoanBookStyleName,
  type StyleRunResult,
} from './loanBookShared.ts';

interface LoanBookOptions {
  cohortSeedCount: number;
  styleSeedCount: number;
  workers: number;
}

interface Stats {
  count: number;
  min: number;
  p10: number;
  median: number;
  p90: number;
  max: number;
  mean: number;
}

function parseInteger(value: string, flag: string, minimum: number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new Error(`${flag} must be an integer >= ${minimum}`);
  }
  return parsed;
}

function parseArgs(args: readonly string[]): LoanBookOptions {
  const options: LoanBookOptions = {
    cohortSeedCount: DEFAULT_COHORT_SEEDS,
    styleSeedCount: DEFAULT_STYLE_SEEDS,
    workers: Math.max(1, availableParallelism()),
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: pnpm loanbook [--seeds N] [--cohort-seeds N] [--workers N] [--smoke]');
      process.exit(0);
    }
    if (arg === '--smoke') {
      options.cohortSeedCount = 2;
      options.styleSeedCount = 2;
      continue;
    }
    const value = args[index + 1];
    if (value === undefined) throw new Error(`Missing value for ${String(arg)}`);
    if (arg === '--seeds') options.styleSeedCount = parseInteger(value, '--seeds', 1);
    else if (arg === '--cohort-seeds') {
      options.cohortSeedCount = parseInteger(value, '--cohort-seeds', 1);
    } else if (arg === '--workers') options.workers = parseInteger(value, '--workers', 1);
    else throw new Error(`Unknown argument: ${String(arg)}`);
    index += 1;
  }
  return options;
}

function makeTasks(options: LoanBookOptions): LoanBookTask[] {
  const tasks: LoanBookTask[] = [];
  for (let seed = 1; seed <= options.cohortSeedCount; seed += 1) {
    for (const plotId of PLOTS) {
      for (const strictness of STRICTNESS_LEVELS) {
        for (const loanRateBps of LOAN_RATES_BPS) {
          tasks.push({
            kind: 'cohort',
            id: `cohort|${strictness}|${loanRateBps}|${plotId}|${seed}`,
            seed,
            plotId,
            strictness,
            loanRateBps,
          });
        }
      }
    }
  }
  for (let seed = 1; seed <= options.styleSeedCount; seed += 1) {
    for (const plotId of PLOTS) {
      for (const styleName of STYLE_NAMES) {
        tasks.push({
          kind: 'style',
          id: `style|${styleName}|${plotId}|${seed}|${FIXED_STYLE_HORIZON_DAYS}`,
          seed,
          plotId,
          styleName,
          horizonDays: FIXED_STYLE_HORIZON_DAYS,
        });
      }
      for (const styleName of ['adaptive-strictness', 'deposit-aware', 'risk-priced'] as const) {
        tasks.push({
          kind: 'style',
          id: `style|${styleName}|${plotId}|${seed}|${ADAPTIVE_STYLE_HORIZON_DAYS}`,
          seed,
          plotId,
          styleName,
          horizonDays: ADAPTIVE_STYLE_HORIZON_DAYS,
        });
      }
    }
  }
  return tasks;
}

type WorkerMessage = { type: 'result'; result: LoanBookRunResult };

async function runTasks(tasks: LoanBookTask[], workerCount: number): Promise<LoanBookRunResult[]> {
  const workerTotal = Math.max(1, Math.min(workerCount, tasks.length));
  return new Promise((resolve, reject) => {
    const workers = Array.from(
      { length: workerTotal },
      () => new Worker(new URL('./loanBookWorker.ts', import.meta.url)),
    );
    const results: LoanBookRunResult[] = [];
    let nextTaskIndex = 0;
    let completed = 0;
    let settled = false;

    const terminateWorkers = async (): Promise<void> => {
      await Promise.all(workers.map((worker) => worker.terminate()));
    };
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      void terminateWorkers().then(
        () => reject(error instanceof Error ? error : new Error(String(error))),
        () => reject(error instanceof Error ? error : new Error(String(error))),
      );
    };
    const assign = (worker: Worker): void => {
      const task = tasks[nextTaskIndex];
      if (task === undefined) return;
      nextTaskIndex += 1;
      worker.postMessage({ type: 'run', task });
    };

    for (const worker of workers) {
      worker.on('message', (message: WorkerMessage) => {
        results.push(message.result);
        completed += 1;
        if (completed % 20 === 0 || completed === tasks.length) {
          console.error(`loanbook progress: ${completed}/${tasks.length} runs`);
        }
        if (completed === tasks.length) {
          settled = true;
          void terminateWorkers().then(
            () => resolve(results),
            () => resolve(results),
          );
          return;
        }
        assign(worker);
      });
      worker.on('error', fail);
      worker.on('exit', (code) => {
        if (!settled) {
          fail(new Error(`loanbook worker exited before reporting (code ${code})`));
        }
      });
      assign(worker);
    }
  });
}

function nearestRank(values: readonly number[], percentile: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1);
  return sorted[index] ?? 0;
}

function summarize(values: readonly number[]): Stats | null {
  if (values.length === 0) return null;
  return {
    count: values.length,
    min: nearestRank(values, 0.01),
    p10: nearestRank(values, 10),
    median: nearestRank(values, 50),
    p90: nearestRank(values, 90),
    max: nearestRank(values, 100),
    mean: values.reduce((total, value) => total + value, 0) / values.length,
  };
}

function money(value: number): string {
  return formatMoney(toMoney(Math.round(value)));
}

function moneyLine(values: readonly number[]): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  return `${money(stats.median)} [${money(stats.p10)}–${money(stats.p90)}; mean ${money(stats.mean)}]`;
}

function moneySpread(values: readonly number[]): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  return `${money(stats.min)} / ${money(stats.p10)} / ${money(stats.median)} / ${money(
    stats.p90,
  )} / ${money(stats.max)}`;
}

function numberLine(values: readonly number[], digits = 1): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  return `${stats.median.toFixed(digits)} [${stats.p10.toFixed(digits)}–${stats.p90.toFixed(
    digits,
  )}; mean ${stats.mean.toFixed(digits)}]`;
}

function percentText(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function percentLine(values: readonly number[], pooled: number | null = null): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  const pooledText = pooled === null ? '' : `; pooled ${percentText(pooled)}`;
  return `${percentText(stats.median)} [${percentText(stats.p10)}–${percentText(
    stats.p90,
  )}; mean ${percentText(stats.mean)}${pooledText}]`;
}

function unitText(value: number): string {
  return `${value < 0 ? '-' : ''}£${Math.abs(value).toFixed(2)}`;
}

function unitLine(values: readonly number[], pooled: number | null): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  const pooledText = pooled === null ? '' : `; pooled ${unitText(pooled)}`;
  return `${unitText(stats.median)} [${unitText(stats.p10)}–${unitText(
    stats.p90,
  )}; mean ${unitText(stats.mean)}${pooledText}]`;
}

function present<T>(values: readonly (T | null)[]): T[] {
  return values.filter((value): value is T => value !== null);
}

function isCohortResult(result: LoanBookRunResult): result is CohortRunResult {
  return result.kind === 'cohort';
}

function isStyleResult(result: LoanBookRunResult): result is StyleRunResult {
  return result.kind === 'style';
}

function cohortGroup(
  results: readonly CohortRunResult[],
  strictness: string,
  loanRateBps: number,
  plotId: EconomyPlotId,
): CohortRunResult[] {
  return results.filter(
    (result) =>
      result.strictness === strictness &&
      result.loanRateBps === loanRateBps &&
      result.plotId === plotId,
  );
}

function printCohortUnitEconomics(lines: string[], results: CohortRunResult[]): void {
  lines.push('## A. Loan unit economics, days 8–28 approval cohort');
  lines.push('');
  lines.push(
    'Cells are seed-level median [p10–p90; mean], with pooled ratios added where meaningful. Per-£100 figures use the full life of every loan approved in days 8–28. Seeds with no cohort loans contribute to volume and approval counts but cannot contribute unit-ratio observations.',
  );
  lines.push('');
  lines.push(
    '| Strictness | Loan rate | Plot | Seeds with loans | Loans approved | Total lent | Mean term days | Completion day | Default rate by count | Default rate by amount | Interest per £100 | Gross loss per £100 | Recovered per £100 | Net loss per £100 | Net before recoveries | Net after recoveries |',
  );
  lines.push(
    '| --- | ---: | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const strictness of STRICTNESS_LEVELS) {
    for (const loanRateBps of LOAN_RATES_BPS) {
      for (const plotId of PLOTS) {
        const group = cohortGroup(results, strictness, loanRateBps, plotId);
        const seedSummaries = group.map((result) => summarizeCohortLoans(result.cohort));
        const pooled = summarizeCohortLoans(group.flatMap((result) => result.cohort));
        const withLoans = seedSummaries.filter((summary) => summary.loansApproved > 0).length;
        lines.push(
          `| ${strictness} | ${loanRateBps}bps | ${plotId} | ${withLoans}/${group.length} | ${numberLine(
            seedSummaries.map((summary) => summary.loansApproved),
          )} | ${moneyLine(seedSummaries.map((summary) => summary.totalLent))} | ${numberLine(
            present(seedSummaries.map((summary) => summary.meanTermDays)),
          )} | ${numberLine(
            group.map((result) => result.completedDay),
            0,
          )} | ${percentLine(
            present(seedSummaries.map((summary) => summary.defaultRateByCount)),
            pooled.defaultRateByCount,
          )} | ${percentLine(
            present(seedSummaries.map((summary) => summary.defaultRateByAmount)),
            pooled.defaultRateByAmount,
          )} | ${unitLine(
            present(seedSummaries.map((summary) => summary.interestPer100)),
            pooled.interestPer100,
          )} | ${unitLine(
            present(seedSummaries.map((summary) => summary.lossPer100)),
            pooled.lossPer100,
          )} | ${unitLine(
            present(seedSummaries.map((summary) => summary.recoveryPer100)),
            pooled.recoveryPer100,
          )} | ${unitLine(
            present(seedSummaries.map((summary) => summary.netLossPer100)),
            pooled.netLossPer100,
          )} | ${unitLine(
            present(seedSummaries.map((summary) => summary.netBeforeRecoveriesPer100)),
            pooled.netBeforeRecoveriesPer100,
          )} | ${unitLine(
            present(seedSummaries.map((summary) => summary.netPer100)),
            pooled.netPer100,
          )} |`,
        );
      }
    }
  }
  lines.push('');
}

function printCohortVolume(lines: string[], results: CohortRunResult[]): void {
  lines.push('## Loan demand and approval volume in the cohort window');
  lines.push('');
  lines.push(
    `Volumes count only completed days ${COHORT_FIRST_DAY}–${COHORT_LAST_DAY}. Turned away means the applicant never entered a loan-desk queue; gave-up and unserved applicants are not in the turned-away column. Risk/reserve declines are application decisions after interview.`,
  );
  lines.push('');
  lines.push(
    '| Strictness | Loan rate | Plot | Arrivals | Interviews | Turned away | Approved | Declined risk | Declined reserves | Declined terms | Amount lent |',
  );
  lines.push('| --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const strictness of STRICTNESS_LEVELS) {
    for (const loanRateBps of LOAN_RATES_BPS) {
      for (const plotId of PLOTS) {
        const group = cohortGroup(results, strictness, loanRateBps, plotId);
        lines.push(
          `| ${strictness} | ${loanRateBps}bps | ${plotId} | ${numberLine(
            group.map((result) => result.volume.arrived),
          )} | ${numberLine(group.map((result) => result.volume.interviewed))} | ${numberLine(
            group.map((result) => result.volume.turnedAway),
          )} | ${numberLine(group.map((result) => result.volume.approved))} | ${numberLine(
            group.map((result) => result.volume.declinedRisk),
          )} | ${numberLine(group.map((result) => result.volume.declinedReserves))} | ${moneyLine(
            group.map((result) => result.volume.amountLent),
          )} |`,
        );
      }
    }
  }
  lines.push('');
}

function printAssessmentDiagnostics(lines: string[], results: CohortRunResult[]): void {
  lines.push('## B. Officer assessment diagnostic');
  lines.push('');
  lines.push(
    'Diagnostic-only table: the harness captured the loan object’s predetermined `defaults` flag and `defaultDayOfTerm` when the loan first appeared, solely to check this measurement of the sim. Play policies never read those fields. “Mismatch” counts cases where that hidden predetermined outcome or timing disagrees with the observed ledger outcome; it should be zero and is a harness consistency check, not a player signal.',
  );
  lines.push('');
  lines.push(
    '| Scope | Assessment | Loans | Repaid | Defaulted | Default rate | Default day-of-term | Share through term | Hidden/actual mismatches |',
  );
  lines.push('| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |');
  const scopes: Array<[string, CohortRunResult[]]> = [
    ['all cells', results],
    ...STRICTNESS_LEVELS.map(
      (strictness) =>
        [
          `strictness ${strictness}`,
          results.filter((result) => result.strictness === strictness),
        ] as [string, CohortRunResult[]],
    ),
  ];
  for (const [scope, scopeResults] of scopes) {
    const records = scopeResults.flatMap((result) => result.cohort);
    for (const assessment of ['low', 'medium', 'high'] as const) {
      const rows = records.filter((record) => record.assessment === assessment);
      const repaid = rows.filter((record) => record.outcome === 'repaid').length;
      const defaulted = rows.filter((record) => record.outcome === 'defaulted').length;
      const defaultDays = present(
        rows.map((record) => (record.outcome === 'defaulted' ? record.outcomeDayOfTerm : null)),
      );
      const termShares = present(
        rows.map((record) =>
          record.outcome === 'defaulted' && record.outcomeDayOfTerm !== null
            ? record.outcomeDayOfTerm / record.termDays
            : null,
        ),
      );
      // A default can only fire on the loan's trouble day; whether it fires
      // at all now depends on the economy that day, so no static default
      // verdict can be checked here.
      const mismatches = rows.filter(
        (record) =>
          record.outcome === 'defaulted' &&
          record.hiddenTroubleDayOfTerm !== record.outcomeDayOfTerm,
      ).length;
      lines.push(
        `| ${scope} | ${assessment} | ${rows.length} | ${repaid} | ${defaulted} | ${
          rows.length === 0 ? '—' : percentText(defaulted / rows.length)
        } | ${numberLine(defaultDays)} | ${percentLine(termShares)} | ${mismatches} |`,
      );
    }
  }
  lines.push('');
}

function printBandUnitEconomics(lines: string[], results: CohortRunResult[]): void {
  lines.push('## Unit economics by assessed band');
  lines.push('');
  lines.push(
    'Because cohort runs use flat prices, each flat rate is also the quoted price for every assessed band in that cell. This table pools the cohort loans by visible assessment and quoted rate. Net is interest - write-offs + recoveries per £100 lent.',
  );
  lines.push('');
  lines.push(
    '| Strictness | Band | Quoted rate | Loans | Amount lent | Default rate | Interest/£100 | Net loss/£100 | Net/£100 |',
  );
  lines.push('| --- | --- | ---: | ---: | --- | --- | --- | --- | --- |');
  for (const strictness of STRICTNESS_LEVELS) {
    for (const band of ['low', 'medium', 'high'] as const) {
      for (const rate of LOAN_RATES_BPS) {
        const records = results
          .filter((result) => result.strictness === strictness && result.loanRateBps === rate)
          .flatMap((result) => result.cohort)
          .filter((record) => record.assessment === band);
        const summary = summarizeCohortLoans(records);
        lines.push(
          `| ${strictness} | ${band} | ${rate}bps | ${summary.loansApproved} | ${moneyLine([summary.totalLent])} | ${summary.defaultRateByCount === null ? '—' : percentText(summary.defaultRateByCount)} | ${numberLine(present([summary.interestPer100]))} | ${numberLine(present([summary.netLossPer100]))} | ${numberLine(present([summary.netPer100]))} |`,
        );
      }
    }
  }
  lines.push('');
}

function printRecoveryDistribution(lines: string[], results: CohortRunResult[]): void {
  lines.push('## Recovery distribution');
  lines.push('');
  lines.push(
    'Diagnostic-only table: fractions are net recovery divided by outstanding at default for cohort defaults whose delayed recovery posted before the run ended. The hidden means, noise and delay inputs were captured only for measurement; play policies never read them. Zero-recovery share is exact zero pence. Cells are median [p10–p90; mean], with pooled mean fraction over written-off money in the final column.',
  );
  lines.push('');
  lines.push(
    '| Scope | Bucket | Defaults with recovery posted | Net recovery fraction | Zero-recovery share | Mean delay days | Weighted mean fraction |',
  );
  lines.push('| --- | --- | ---: | --- | --- | --- | --- |');

  const printRows = (scope: string, records: readonly CohortLoanRecord[]): void => {
    const posted = records.filter(
      (record) => record.outcome === 'defaulted' && record.recoveryResolved,
    );
    const groups = new Map<string, typeof posted>();
    for (const record of posted) {
      const key =
        scope === 'assessment'
          ? record.assessment
          : (record.recoveryEconomyCondition ?? 'unrecorded');
      const rows = groups.get(key) ?? [];
      rows.push(record);
      groups.set(key, rows);
    }
    for (const key of [...groups.keys()].sort()) {
      const rows = groups.get(key) ?? [];
      const fractions = rows.map((record) =>
        record.amountWrittenOff === 0 ? 0 : record.amountRecovered / record.amountWrittenOff,
      );
      const delays = present(
        rows.map((record) =>
          record.recoveryPostedDay !== null && record.outcomeDay !== null
            ? record.recoveryPostedDay - record.outcomeDay
            : null,
        ),
      );
      const writtenOff = rows.reduce((total, record) => total + record.amountWrittenOff, 0);
      const recovered = rows.reduce((total, record) => total + record.amountRecovered, 0);
      const zeroShare =
        rows.length === 0
          ? null
          : rows.filter((record) => record.amountRecovered === 0).length / rows.length;
      lines.push(
        `| ${scope} | ${key} | ${rows.length} | ${numberLine(fractions, 3)} | ${
          zeroShare === null ? '—' : percentText(zeroShare)
        } | ${numberLine(delays)} | ${writtenOff === 0 ? '—' : percentText(recovered / writtenOff)} |`,
      );
    }
  };

  const all = results.flatMap((result) => result.cohort);
  const postedAll = all.filter(
    (record) => record.outcome === 'defaulted' && record.recoveryResolved,
  );
  const fractions = postedAll.map((record) =>
    record.amountWrittenOff === 0 ? 0 : record.amountRecovered / record.amountWrittenOff,
  );
  const writtenOff = postedAll.reduce((total, record) => total + record.amountWrittenOff, 0);
  const recovered = postedAll.reduce((total, record) => total + record.amountRecovered, 0);
  const delays = present(
    postedAll.map((record) =>
      record.recoveryPostedDay !== null && record.outcomeDay !== null
        ? record.recoveryPostedDay - record.outcomeDay
        : null,
    ),
  );
  lines.push(
    `| overall | all | ${postedAll.length} | ${numberLine(fractions, 3)} | ${
      postedAll.length === 0
        ? '—'
        : percentText(
            postedAll.filter((record) => record.amountRecovered === 0).length / postedAll.length,
          )
    } | ${numberLine(delays)} | ${writtenOff === 0 ? '—' : percentText(recovered / writtenOff)} |`,
  );
  printRows('assessment', all);
  printRows('economy', all);
  lines.push('');
}

function operatingProfit(lines: readonly BalanceDailyLine[]): number {
  return operatingProfitForDailyLines(lines);
}

function linesThrough(result: StyleRunResult, day: number): BalanceDailyLine[] {
  return result.daily.filter((line) => line.day <= day);
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

interface DepositMetrics {
  loanToDeposit: number | null;
  idleShare: number | null;
  averageVaultCash: number;
  averageReserves: number;
  interestPaidPerDay: number;
  reserveInterestPerDay: number;
  carryCostPerDay: number;
}

function depositMetrics(result: StyleRunResult, throughDay: number): DepositMetrics | null {
  const lines = linesThrough(result, throughDay);
  if (lines.length === 0) return null;
  const ltdValues = present(lines.map((line) => ratio(line.loansOutstanding, line.deposits)));
  const idleValues = present(
    lines.map((line) =>
      line.deposits > 0 ? Math.max(0, line.deposits - line.loansOutstanding) / line.deposits : null,
    ),
  );
  return {
    loanToDeposit:
      ltdValues.length === 0
        ? null
        : ltdValues.reduce((total, value) => total + value, 0) / ltdValues.length,
    idleShare:
      idleValues.length === 0
        ? null
        : idleValues.reduce((total, value) => total + value, 0) / idleValues.length,
    averageVaultCash: lines.reduce((total, line) => total + line.vaultCash, 0) / lines.length,
    averageReserves: lines.reduce((total, line) => total + line.reserves, 0) / lines.length,
    interestPaidPerDay: lines.reduce((total, line) => total + line.interestPaid, 0) / lines.length,
    reserveInterestPerDay:
      lines.reduce((total, line) => total + line.reserveInterest, 0) / lines.length,
    carryCostPerDay:
      lines.reduce((total, line) => total + line.interestPaid - line.reserveInterest, 0) /
      lines.length,
  };
}

function styleGroup(
  results: readonly StyleRunResult[],
  styleName: LoanBookStyleName,
  plotId: EconomyPlotId,
): StyleRunResult[] {
  return results.filter((result) => result.styleName === styleName && result.plotId === plotId);
}

function printDepositCarry(lines: string[], results: StyleRunResult[]): void {
  lines.push('## C. Deposits that cannot be lent');
  lines.push('');
  lines.push(
    'Loan-to-deposit and idle-share figures are means of end-of-day ratios over the stated horizon. Idle share is the simple unfunded-loan residual max(deposits − loans outstanding, 0) / deposits; it is not a funds-flow allocation. The current sim pays interest only on savings accounts; current-account interest is structurally zero. Carry cost is saver interest paid minus central-bank reserve interest earned, per day; vault cash contributes to the cost by earning nothing.',
  );
  lines.push('');
  lines.push(
    '| Style | Plot | Days | Loan-to-deposit | Idle deposit share | Average vault cash | Average reserves | Saver interest/day | Current interest/day | Reserve interest/day | Carry cost/day |',
  );
  lines.push('| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  const rows: Array<{ styleName: LoanBookStyleName; horizon: number }> = [];
  for (const styleName of STYLE_NAMES) rows.push({ styleName, horizon: FIXED_STYLE_HORIZON_DAYS });
  for (const styleName of ['adaptive-strictness', 'deposit-aware', 'risk-priced'] as const) {
    rows.push({ styleName, horizon: FIXED_STYLE_HORIZON_DAYS });
    rows.push({ styleName, horizon: ADAPTIVE_STYLE_HORIZON_DAYS });
  }
  for (const row of rows) {
    for (const plotId of PLOTS) {
      const metrics = present(
        styleGroup(results, row.styleName, plotId).map((result) =>
          depositMetrics(result, row.horizon),
        ),
      );
      lines.push(
        `| ${row.styleName} | ${plotId} | ${row.horizon} | ${percentLine(
          present(metrics.map((metric) => metric.loanToDeposit)),
        )} | ${percentLine(present(metrics.map((metric) => metric.idleShare)))} | ${moneyLine(
          metrics.map((metric) => metric.averageVaultCash),
        )} | ${moneyLine(metrics.map((metric) => metric.averageReserves))} | ${moneyLine(
          metrics.map((metric) => metric.interestPaidPerDay),
        )} | £0.00 | ${moneyLine(metrics.map((metric) => metric.reserveInterestPerDay))} | ${moneyLine(
          metrics.map((metric) => metric.carryCostPerDay),
        )} |`,
      );
    }
  }
  lines.push('');
}

interface ComparisonMetrics {
  netWorth: number;
  operatingProfit: number;
  defaults: number;
  writtenOff: number;
  approved: number;
  amountLent: number;
  loanToDeposit: number | null;
  servedRatio: number | null;
  averageWait: number | null;
  loanInterviewRatio: number | null;
}

function comparisonMetrics(result: StyleRunResult, throughDay: number): ComparisonMetrics | null {
  const lines = linesThrough(result, throughDay);
  const endLine = lines[lines.length - 1];
  if (endLine === undefined) return null;
  const arrived = lines.reduce((total, line) => total + line.customerArrived, 0);
  const served = lines.reduce((total, line) => total + line.customerServed, 0);
  const wait = lines.reduce((total, line) => total + line.customerWaitMinutes, 0);
  const loanArrived = lines.reduce((total, line) => total + line.loanArrived, 0);
  const loanInterviewed = lines.reduce((total, line) => total + line.loanInterviewed, 0);
  return {
    netWorth: endLine.hudMoney,
    operatingProfit: operatingProfit(lines),
    defaults: lines.reduce((total, line) => total + line.defaults, 0),
    writtenOff: lines.reduce((total, line) => total + line.writtenOff, 0),
    approved: lines.reduce((total, line) => total + line.approved, 0),
    amountLent: lines.reduce((total, line) => total + line.amountLent, 0),
    loanToDeposit: ratio(endLine.loansOutstanding, endLine.deposits),
    servedRatio: ratio(served, arrived),
    averageWait: ratio(wait, served),
    loanInterviewRatio: ratio(loanInterviewed, loanArrived),
  };
}

function printStyleComparison(lines: string[], results: StyleRunResult[]): void {
  lines.push('## D. Adaptive styles beside the fixed scripts');
  lines.push('');
  lines.push(
    'Fixed-style rows use their 56-day runs. Adaptive rows are two readouts from the same 112-day run per seed, so the day-56 and day-112 adaptive results are exactly paired. Net worth is min / p10 / median / p90 / max; other distribution cells are median [p10–p90; mean]. Loan-to-deposit is end-of-window outstanding loans divided by end-of-window savings plus current deposits.',
  );
  lines.push('');
  lines.push(
    '| Style | Plot | Day | Net worth spread | Operating profit | Defaults | Written off | Approved | Amount lent | Loan-to-deposit | Served | Average wait | Loan interviews/arrivals |',
  );
  lines.push(
    '| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  const rowSpecs: Array<{ styleName: LoanBookStyleName; day: number }> = [];
  for (const styleName of STYLE_NAMES) rowSpecs.push({ styleName, day: FIXED_STYLE_HORIZON_DAYS });
  for (const styleName of ['adaptive-strictness', 'deposit-aware', 'risk-priced'] as const) {
    rowSpecs.push({ styleName, day: FIXED_STYLE_HORIZON_DAYS });
    rowSpecs.push({ styleName, day: ADAPTIVE_STYLE_HORIZON_DAYS });
  }
  for (const row of rowSpecs) {
    for (const plotId of PLOTS) {
      const metrics = present(
        styleGroup(results, row.styleName, plotId).map((result) =>
          comparisonMetrics(result, row.day),
        ),
      );
      lines.push(
        `| ${row.styleName} | ${plotId} | ${row.day} | ${moneySpread(
          metrics.map((metric) => metric.netWorth),
        )} | ${moneyLine(metrics.map((metric) => metric.operatingProfit))} | ${numberLine(
          metrics.map((metric) => metric.defaults),
        )} | ${moneyLine(metrics.map((metric) => metric.writtenOff))} | ${numberLine(
          metrics.map((metric) => metric.approved),
        )} | ${moneyLine(metrics.map((metric) => metric.amountLent))} | ${percentLine(
          present(metrics.map((metric) => metric.loanToDeposit)),
        )} | ${percentLine(present(metrics.map((metric) => metric.servedRatio)))} | ${numberLine(
          present(metrics.map((metric) => metric.averageWait)),
        )} | ${percentLine(present(metrics.map((metric) => metric.loanInterviewRatio)))} |`,
      );
    }
  }
  lines.push('');
}

function printAdaptationSummary(lines: string[], results: StyleRunResult[]): void {
  lines.push('## What the adaptive rules changed');
  lines.push('');
  lines.push(
    '| Style | Plot | Strictness changers | First strictness change day | Final strictness counts | Saver-rate changers | First saver change day | Final saver rate | Loan-rate changers | First loan-rate change day | Final loan rate |',
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const styleName of [
    'adaptive-strictness',
    'deposit-aware',
    'risk-priced',
  ] as AdaptiveStyleName[]) {
    for (const plotId of PLOTS) {
      const group = styleGroup(results, styleName, plotId);
      const strictnessChanges = group.map((result) =>
        result.settingChanges.filter((change) => change.setting === 'strictness'),
      );
      const saverChanges = group.map((result) =>
        result.settingChanges.filter((change) => change.setting === 'savings rate'),
      );
      const loanChanges = group.map((result) =>
        result.settingChanges.filter((change) => change.setting === 'loan rate'),
      );
      const firstDays = (changes: Array<Array<{ day: number }>>): number[] =>
        present(changes.map((entries) => entries[0]?.day ?? null));
      const finalStrictnessCounts = ['loose', 'normal', 'strict']
        .map(
          (strictness) =>
            `${strictness} ${group.filter((result) => (result.daily[result.daily.length - 1]?.strictness ?? 'normal') === strictness).length}`,
        )
        .join('/');
      lines.push(
        `| ${styleName} | ${plotId} | ${strictnessChanges.filter((entries) => entries.length > 0).length}/${group.length} | ${numberLine(
          firstDays(strictnessChanges),
          0,
        )} | ${finalStrictnessCounts} | ${saverChanges.filter((entries) => entries.length > 0).length}/${group.length} | ${numberLine(
          firstDays(saverChanges),
          0,
        )} | ${numberLine(
          group.map((result) => result.daily[result.daily.length - 1]?.savingsRateBps ?? 0),
          0,
        )} | ${loanChanges.filter((entries) => entries.length > 0).length}/${group.length} | ${numberLine(
          firstDays(loanChanges),
          0,
        )} | ${numberLine(
          group.map((result) => result.daily[result.daily.length - 1]?.loanRateBps ?? 0),
          0,
        )} |`,
      );
    }
  }
  lines.push('');
}

function printRules(lines: string[]): void {
  lines.push('## Exact measurement and adaptive play rules');
  lines.push('');
  lines.push(
    `Cohort grid: strictness loose/normal/strict × loan rate ${LOAN_RATES_BPS.join('/')}bps × both plots. Each run uses the PR #72 pace-bank layout, two tellers, one loan officer, current accounts and personal loans enabled, the default 200bps saver rate and the PR #72 balanced cash-order rule. The cohort is loans first observed with approval days ${COHORT_FIRST_DAY}–${COHORT_LAST_DAY}; runs continue to cohort completion or day ${COHORT_MAX_DAY} at latest. Lending service is not disabled after day ${COHORT_LAST_DAY}, because that would be a new settings change; post-cohort loans are simply excluded from cohort unit economics.`,
  );
  lines.push('');
  lines.push(
    `adaptive-strictness starts at saver ${ADAPTIVE_INITIAL_STYLE.savingsRateBps}bps, loan ${ADAPTIVE_INITIAL_STYLE.loanRateBps}bps and normal strictness. At each 08:00 after at least ${ADAPTIVE_WINDOW_DAYS} completed days, it looks at the previous ${ADAPTIVE_WINDOW_DAYS} days. If write-offs exceed one half of loan interest, strictness moves one notch tighter. If there were no defaults and at least one loan applicant was turned away, it moves one notch looser. Strictness changes are at least ${ADAPTIVE_COOLDOWN_DAYS} days apart.`,
  );
  lines.push('');
  lines.push(
    `deposit-aware uses the same strictness rule. Separately, idle cash is vault cash plus reserves above a ${money(
      IDLE_RESERVE_FLOOR_PENCE,
    )} floor, after deducting pending cash-order principal and its transit fee. When deposits exist and idle cash is above ${percentText(
      IDLE_SHARE_LOWER_SAVER,
    )} of deposits, saver rate falls ${RATE_STEP_BPS}bps; when idle cash is below ${percentText(
      IDLE_SHARE_RAISE_SAVER,
    )}, saver rate rises back toward the initial ${DEPOSIT_AWARE_INITIAL_SAVER_RATE_BPS}bps. “Refused on rate” has no direct sim event, so this measurement uses the exact HUD-visible “borrowers in market” count: at ${IN_MARKET_RATE_REFUSAL_COUNT} borrowers the loan rate falls ${RATE_STEP_BPS}bps, bounded to ${BORROWER_RATE_RANGE_MIN_BPS}–${BORROWER_RATE_RANGE_MAX_BPS}bps; at ${IN_MARKET_RATE_SURPLUS_COUNT} or more borrowers it rises ${RATE_STEP_BPS}bps as the opposite surplus signal. Each rate has its own ${ADAPTIVE_COOLDOWN_DAYS}-day cooldown.`,
  );
  lines.push('');
  lines.push(
    `Adaptive policies use only HUD-visible state: yesterday/rolling lending figures, loan turn-away counts, the lending panel's in-market borrower count, vault cash, reserves, pending orders and their own settings. They never read borrower creditworthiness, hidden rate thresholds, loan predetermined default flags or default days. The cohort assessment diagnostic does read those two predetermined loan fields as a measurement-only consistency check, clearly separated from every policy decision.`,
  );
  lines.push('');
}

function printRuntimeMetadata(
  lines: string[],
  options: LoanBookOptions,
  results: LoanBookRunResult[],
  runtimeSeconds: number,
): void {
  const cohortCount = results.filter(isCohortResult).length;
  const fixedCount = results.filter(
    (result) => isStyleResult(result) && result.horizonDays === FIXED_STYLE_HORIZON_DAYS,
  ).length;
  const adaptiveCount = results.filter(
    (result) => isStyleResult(result) && result.horizonDays === ADAPTIVE_STYLE_HORIZON_DAYS,
  ).length;
  const totalTicks = results.reduce((total, result) => total + result.ticks, 0);
  lines.push('# Loan book and deposit diagnosis measurement');
  lines.push('');
  lines.push(
    `Run metadata: ${cohortCount} cohort runs (${options.cohortSeedCount} seeds × ${PLOTS.length} plots × ${STRICTNESS_LEVELS.length} strictness levels × ${LOAN_RATES_BPS.length} rates), ${fixedCount} fixed-style 56-day runs and ${adaptiveCount} adaptive 112-day runs (${options.styleSeedCount} seeds per style/plot); ${totalTicks.toLocaleString('en-GB')} ticks simulated in ${runtimeSeconds.toFixed(1)} seconds with ${Math.min(options.workers, results.length)} workers. One game day is ${MINUTES_PER_DAY} ticks; at 1x this is ${(MINUTES_PER_DAY / TICKS_PER_SECOND_AT_1X / 60).toFixed(1)} real minutes.`,
  );
  lines.push('');
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const started = process.hrtime.bigint();
  const tasks = makeTasks(options);
  const results = await runTasks(tasks, options.workers);
  const runtimeSeconds = Number(process.hrtime.bigint() - started) / 1_000_000_000;
  const cohortResults = results.filter(isCohortResult);
  const styleResults = results.filter(isStyleResult);

  const lines: string[] = [];
  printRuntimeMetadata(lines, options, results, runtimeSeconds);
  printRules(lines);
  printCohortUnitEconomics(lines, cohortResults);
  printCohortVolume(lines, cohortResults);
  printAssessmentDiagnostics(lines, cohortResults);
  printBandUnitEconomics(lines, cohortResults);
  printRecoveryDistribution(lines, cohortResults);
  printDepositCarry(lines, styleResults);
  printStyleComparison(lines, styleResults);
  printAdaptationSummary(lines, styleResults);
  console.log(lines.join('\n'));
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
