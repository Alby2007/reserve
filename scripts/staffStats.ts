import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

import { staffWagePence } from '@reserve/sim';

import {
  BASE_STYLES,
  operatingProfitForDailyLines,
  PLOTS,
  type EconomyPlotId,
  type StaffMeasurementRatings,
} from './economyShared.ts';
import type { LoanBookRunResult, StyleRunResult, StyleTask } from './loanBookShared.ts';

const BASELINE_RATINGS: StaffMeasurementRatings = {
  officerAccuracy: 50,
  officerSpeed: 50,
  tellerSpeed: 50,
  tellerFriendliness: 50,
};

const STAT_KEYS = ['officerAccuracy', 'officerSpeed', 'tellerSpeed', 'tellerFriendliness'] as const;
type StatKey = (typeof STAT_KEYS)[number];
const SWEEP_RATINGS = [10, 30, 50, 70, 90] as const;
const HORIZON_DAYS = 112;
const REPORT_DAYS = [56, 112] as const;

interface StaffStatTaskSpec {
  key: string;
  stat: 'baseline' | StatKey;
  rating: number;
  ratings: StaffMeasurementRatings;
}

function specs(): StaffStatTaskSpec[] {
  const result: StaffStatTaskSpec[] = [
    { key: 'baseline', stat: 'baseline', rating: 50, ratings: BASELINE_RATINGS },
  ];
  for (const stat of STAT_KEYS) {
    for (const rating of SWEEP_RATINGS) {
      if (rating === 50) continue;
      result.push({
        key: `${stat}-${rating}`,
        stat,
        rating,
        ratings: { ...BASELINE_RATINGS, [stat]: rating },
      });
    }
  }
  return result;
}

function parseWorkers(args: readonly string[]): { workers: number; seedCount: number } {
  let workers = Math.max(1, availableParallelism());
  let seedCount = 3;
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index + 1];
    if (args[index] === '--workers' && value !== undefined) {
      workers = Number(value);
      index += 1;
    } else if (args[index] === '--seeds' && value !== undefined) {
      seedCount = Number(value);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${String(args[index])}`);
    }
  }
  if (!Number.isSafeInteger(workers) || workers < 1) throw new Error('--workers must be >= 1');
  if (!Number.isSafeInteger(seedCount) || seedCount < 1) throw new Error('--seeds must be >= 1');
  return { workers, seedCount };
}

function makeTasks(seedCount: number): StyleTask[] {
  const tasks: StyleTask[] = [];
  for (const spec of specs()) {
    for (const plotId of PLOTS) {
      for (let seed = 1; seed <= seedCount; seed += 1) {
        tasks.push({
          kind: 'style',
          id: `staff|${spec.key}|${plotId}|${seed}`,
          seed,
          plotId,
          styleName: 'balanced',
          horizonDays: HORIZON_DAYS,
          staffRatings: spec.ratings,
        });
      }
    }
  }
  return tasks;
}

type WorkerMessage = { type: 'result'; result: LoanBookRunResult };

async function runTasks(tasks: StyleTask[], workerCount: number): Promise<StyleRunResult[]> {
  const workerTotal = Math.max(1, Math.min(workerCount, tasks.length));
  return new Promise((resolve, reject) => {
    const workers = Array.from(
      { length: workerTotal },
      () => new Worker(new URL('./loanBookWorker.ts', import.meta.url)),
    );
    const results: StyleRunResult[] = [];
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
        if (message.result.kind === 'style') results.push(message.result);
        completed += 1;
        if (completed % 10 === 0 || completed === tasks.length) {
          console.error(`staff-stats progress: ${completed}/${tasks.length} runs`);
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
        if (!settled) fail(new Error(`staff-stats worker exited early (code ${code})`));
      });
      assign(worker);
    }
  });
}

function wageDeltaPerDay(ratings: StaffMeasurementRatings): number {
  const style = BASE_STYLES.balanced;
  const officerActual = staffWagePence('loan-officer', {
    rarity: 'common',
    ratings: { accuracy: ratings.officerAccuracy, speed: ratings.officerSpeed },
  });
  const tellerActual = staffWagePence('teller', {
    rarity: 'common',
    ratings: { speed: ratings.tellerSpeed, friendliness: ratings.tellerFriendliness },
  });
  const officerBaseline = staffWagePence('loan-officer', {
    rarity: 'common',
    ratings: { accuracy: 50, speed: 50 },
  });
  const tellerBaseline = staffWagePence('teller', {
    rarity: 'common',
    ratings: { speed: 50, friendliness: 50 },
  });
  return (
    style.loanOfficerCount * (officerActual - officerBaseline) +
    style.tellerCount * (tellerActual - tellerBaseline)
  );
}

interface RunMetrics {
  key: string;
  seed: number;
  plotId: EconomyPlotId;
  horizonDays: number;
  operatingProfitPerDay: number;
  grossOfProvisionalWageCostPerDay: number;
  operatingProfit: number;
  grossOfProvisionalWageCost: number;
  hudMoney: number;
  loansApproved: number;
  loansMade: number;
  loanDefaultRate: number | null;
  loansProcessed: number;
  loanQueueGiveUps: number;
  customersServed: number;
  customersGaveUp: number;
  feesPerDay: number;
  loanInterestPerDay: number;
  reserveInterestPerDay: number;
  interestPaidPerDay: number;
  wagesPerDay: number;
}

function metricsFor(result: StyleRunResult, horizonDays: number): RunMetrics {
  const lines = result.daily.filter((line) => line.day <= horizonDays);
  const operatingProfit = operatingProfitForDailyLines(lines);
  const ratings = result.staffRatings ?? BASELINE_RATINGS;
  // Add the signed payroll delta back out, removing both high-quality premiums
  // and low-quality savings so gross staff value can be compared with cost.
  const grossOfProvisionalWageCost = operatingProfit + wageDeltaPerDay(ratings) * horizonDays;
  const counts = result.loanOutcomeCountsByDay[horizonDays] ?? result.loanOutcomeCounts;
  const sum = (select: (line: (typeof lines)[number]) => number): number =>
    lines.reduce((total, line) => total + select(line), 0);
  return {
    key: result.id.split('|')[1] ?? result.id,
    seed: result.seed,
    plotId: result.plotId,
    horizonDays,
    operatingProfit,
    grossOfProvisionalWageCost,
    operatingProfitPerDay: operatingProfit / horizonDays,
    grossOfProvisionalWageCostPerDay: grossOfProvisionalWageCost / horizonDays,
    hudMoney: result.netWorthByDay[horizonDays] ?? result.finalYourMoney,
    loansApproved: sum((line) => line.approved),
    loansMade: counts.made,
    loanDefaultRate: counts.made === 0 ? null : counts.defaulted / counts.made,
    loansProcessed: sum((line) => line.loanInterviewed),
    loanQueueGiveUps: sum((line) => line.loanGaveUp),
    customersServed: sum((line) => line.customerServed),
    customersGaveUp: sum((line) => line.customerGaveUp),
    feesPerDay: sum((line) => line.fees) / horizonDays,
    loanInterestPerDay: sum((line) => line.loanInterest) / horizonDays,
    reserveInterestPerDay: sum((line) => line.reserveInterest) / horizonDays,
    interestPaidPerDay: sum((line) => line.interestPaid) / horizonDays,
    wagesPerDay: sum((line) => line.wages) / horizonDays,
  };
}

interface Distribution {
  count: number;
  min: number;
  median: number;
  max: number;
  mean: number;
}

function distribution(values: readonly number[]): Distribution {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? (sorted[middle] ?? 0)
      : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  return {
    count: sorted.length,
    min: sorted[0] ?? 0,
    median,
    max: sorted[sorted.length - 1] ?? 0,
    mean: sorted.reduce((total, value) => total + value, 0) / Math.max(1, sorted.length),
  };
}

function nullableDistribution(values: readonly (number | null)[]): Distribution | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length === 0 ? null : distribution(present);
}

function summarize(metrics: readonly RunMetrics[]) {
  return {
    runs: metrics.length,
    operatingProfitPerDay: distribution(metrics.map((metric) => metric.operatingProfitPerDay)),
    grossOfProvisionalWageCostPerDay: distribution(
      metrics.map((metric) => metric.grossOfProvisionalWageCostPerDay),
    ),
    hudMoney: distribution(metrics.map((metric) => metric.hudMoney)),
    loansApproved: distribution(metrics.map((metric) => metric.loansApproved)),
    loansMade: distribution(metrics.map((metric) => metric.loansMade)),
    loanDefaultRate: nullableDistribution(metrics.map((metric) => metric.loanDefaultRate)),
    loansProcessed: distribution(metrics.map((metric) => metric.loansProcessed)),
    loanQueueGiveUps: distribution(metrics.map((metric) => metric.loanQueueGiveUps)),
    customersServed: distribution(metrics.map((metric) => metric.customersServed)),
    customersGaveUp: distribution(metrics.map((metric) => metric.customersGaveUp)),
    feesPerDay: distribution(metrics.map((metric) => metric.feesPerDay)),
    loanInterestPerDay: distribution(metrics.map((metric) => metric.loanInterestPerDay)),
    reserveInterestPerDay: distribution(metrics.map((metric) => metric.reserveInterestPerDay)),
    interestPaidPerDay: distribution(metrics.map((metric) => metric.interestPaidPerDay)),
    wagesPerDay: distribution(metrics.map((metric) => metric.wagesPerDay)),
  };
}

async function main(): Promise<void> {
  const options = parseWorkers(process.argv.slice(2));
  const tasks = makeTasks(options.seedCount);
  const results = await runTasks(tasks, options.workers);
  const allMetrics = results.flatMap((result) => REPORT_DAYS.map((day) => metricsFor(result, day)));
  const rows: Array<Record<string, unknown>> = [];
  for (const stat of STAT_KEYS) {
    for (const rating of SWEEP_RATINGS) {
      const key = rating === 50 ? 'baseline' : `${stat}-${rating}`;
      for (const horizonDays of REPORT_DAYS) {
        for (const plotScope of [...PLOTS, 'both'] as const) {
          const selected = allMetrics.filter(
            (metric) =>
              metric.key === key &&
              metric.horizonDays === horizonDays &&
              (plotScope === 'both' || metric.plotId === plotScope),
          );
          rows.push({
            stat,
            rating,
            key,
            horizonDays,
            plotId: plotScope,
            ...summarize(selected),
          });
        }
      }
    }
  }
  const output = {
    settings: {
      seeds: Array.from({ length: options.seedCount }, (_, index) => index + 1),
      plots: PLOTS,
      horizonDays: HORIZON_DAYS,
      reportDays: REPORT_DAYS,
      style: 'balanced',
      strictness: BASE_STYLES.balanced.strictness,
      loanRateBps: BASE_STYLES.balanced.loanRateBps,
      savingsRateBps: BASE_STYLES.balanced.savingsRateBps,
      sweepRatings: SWEEP_RATINGS,
    },
    totalTicks: results.reduce((total, result) => total + result.ticks, 0),
    runs: allMetrics,
    sweepSummary: rows,
  };
  console.log(JSON.stringify(output, null, 2));
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
