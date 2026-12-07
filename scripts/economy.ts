import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

import {
  DEFAULT_STARTING_CASH_PENCE,
  formatMoney,
  MINUTES_PER_DAY,
  TICKS_PER_SECOND_AT_1X,
  toMoney,
} from '@reserve/sim';

import { runReplayFile } from './economyReplay.ts';
import {
  BASE_SEED_COUNT,
  BASE_STYLES,
  GROWTH_COSTS,
  HORIZON_DAYS,
  operatingProfitForDailyLines,
  PLOTS,
  SAMPLE_DAYS,
  SENSITIVITY_SEEDS,
  STYLE_NAMES,
  type EconomyPlotId,
  type EconomyRunResult,
  type EconomyTask,
  type GrowthStep,
  type BaseStyleName,
  type StyleConfig,
  type StyleName,
} from './economyShared.ts';

interface EconomyOptions {
  seedCount: number;
  sensitivitySeedCount: number;
  sensitivity: boolean;
  workers: number;
  horizonDays: number;
}

function parseInteger(value: string, flag: string, minimum: number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new Error(`${flag} must be an integer >= ${minimum}`);
  }
  return parsed;
}

function parseArgs(args: readonly string[]): EconomyOptions {
  const options: EconomyOptions = {
    seedCount: BASE_SEED_COUNT,
    sensitivitySeedCount: SENSITIVITY_SEEDS.length,
    sensitivity: true,
    workers: Math.max(1, availableParallelism()),
    horizonDays: HORIZON_DAYS,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: pnpm economy [--seeds N] [--sensitivity-seeds N] [--workers N] [--horizon N] [--no-sensitivity] or pnpm economy --replay <file.json>',
      );
      process.exit(0);
    }
    if (arg === '--no-sensitivity') {
      options.sensitivity = false;
      continue;
    }
    const value = args[index + 1];
    if (value === undefined) throw new Error(`Missing value for ${String(arg)}`);
    if (arg === '--seeds') options.seedCount = parseInteger(value, '--seeds', 1);
    else if (arg === '--horizon') options.horizonDays = parseInteger(value, '--horizon', 1);
    else if (arg === '--sensitivity-seeds') {
      options.sensitivitySeedCount = parseInteger(value, '--sensitivity-seeds', 1);
    } else if (arg === '--workers') options.workers = parseInteger(value, '--workers', 1);
    else throw new Error(`Unknown argument: ${String(arg)}`);
    index += 1;
  }
  return options;
}

function copyStyle(style: StyleConfig): StyleConfig {
  return { ...style };
}

function baseTask(
  seed: number,
  plotId: EconomyPlotId,
  styleName: BaseStyleName,
  horizonDays: number,
): EconomyTask {
  return {
    id: `base|${styleName}|${plotId}|${seed}`,
    seed,
    plotId,
    styleName,
    style: copyStyle(BASE_STYLES[styleName]),
    horizonDays,
  };
}

function sensitivityTask(
  seed: number,
  plotId: EconomyPlotId,
  styleName: BaseStyleName,
  setting: NonNullable<EconomyTask['sensitivity']>['setting'],
  label: string,
  patch: Partial<StyleConfig>,
  horizonDays: number,
): EconomyTask {
  return {
    id: `sensitivity|${styleName}|${plotId}|${seed}|${setting}|${label}`,
    seed,
    plotId,
    styleName,
    style: { ...BASE_STYLES[styleName], ...patch },
    sensitivity: { setting, label },
    horizonDays,
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function sensitivityTasksFor(
  seed: number,
  plotId: EconomyPlotId,
  styleName: BaseStyleName,
  horizonDays: number,
): EconomyTask[] {
  const base = BASE_STYLES[styleName];
  const tasks: EconomyTask[] = [];
  for (const delta of [-200, 200]) {
    const rate = clamp(base.loanRateBps + delta, 100, 2000);
    if (rate !== base.loanRateBps) {
      tasks.push(
        sensitivityTask(
          seed,
          plotId,
          styleName,
          'loan rate',
          `${rate}bps`,
          { loanRateBps: rate },
          horizonDays,
        ),
      );
    }
  }
  for (const delta of [-100, 100]) {
    const rate = clamp(base.savingsRateBps + delta, 0, 1000);
    if (rate !== base.savingsRateBps) {
      tasks.push(
        sensitivityTask(
          seed,
          plotId,
          styleName,
          'saver rate',
          `${rate}bps`,
          { savingsRateBps: rate },
          horizonDays,
        ),
      );
    }
  }
  for (const strictness of ['strict', 'normal', 'loose'] as const) {
    if (strictness === base.strictness) continue;
    tasks.push(
      sensitivityTask(
        seed,
        plotId,
        styleName,
        'strictness',
        strictness,
        { strictness },
        horizonDays,
      ),
    );
  }
  const tellers = base.tellerCount === 1 ? 2 : 1;
  tasks.push(
    sensitivityTask(
      seed,
      plotId,
      styleName,
      'tellers',
      `${tellers}`,
      { tellerCount: tellers },
      horizonDays,
    ),
  );
  return tasks;
}

function makeTasks(options: EconomyOptions): EconomyTask[] {
  const tasks: EconomyTask[] = [];
  for (let seed = 1; seed <= options.seedCount; seed += 1) {
    for (const plotId of PLOTS) {
      for (const styleName of STYLE_NAMES) {
        tasks.push(baseTask(seed, plotId, styleName, options.horizonDays));
      }
    }
  }
  if (options.sensitivity) {
    for (let seed = 1; seed <= options.sensitivitySeedCount; seed += 1) {
      for (const plotId of PLOTS) {
        for (const styleName of STYLE_NAMES) {
          tasks.push(...sensitivityTasksFor(seed, plotId, styleName, options.horizonDays));
        }
      }
    }
  }
  return tasks;
}

type WorkerMessage = { type: 'result'; result: EconomyRunResult };

async function runTasks(tasks: EconomyTask[], workerCount: number): Promise<EconomyRunResult[]> {
  const workerTotal = Math.max(1, Math.min(workerCount, tasks.length));
  return new Promise((resolve, reject) => {
    const workers = Array.from(
      { length: workerTotal },
      () => new Worker(new URL('./economyWorker.ts', import.meta.url)),
    );
    const results: EconomyRunResult[] = [];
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
        if (completed % 10 === 0 || completed === tasks.length) {
          console.error(`economy progress: ${completed}/${tasks.length} runs`);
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
          fail(new Error(`economy worker exited before reporting (code ${code})`));
        }
      });
      assign(worker);
    }
  });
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

function medianDay(values: readonly number[]): string {
  const stats = summarize(values);
  return stats === null ? '—' : `day ${stats.median}`;
}

function groupKey(styleName: StyleName, plotId: EconomyPlotId, seed: number): string {
  return `${styleName}|${plotId}|${seed}`;
}

function baseGroup(
  results: readonly EconomyRunResult[],
  styleName: StyleName,
  plotId: EconomyPlotId,
): EconomyRunResult[] {
  return results.filter((result) => result.styleName === styleName && result.plotId === plotId);
}

function moneySpread(values: readonly number[]): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  return `${money(stats.min)} / ${money(stats.p10)} / ${money(stats.median)} / ${money(
    stats.p90,
  )} / ${money(stats.max)}`;
}

function moneyLine(values: readonly number[]): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  return `${money(stats.median)} [${money(stats.p10)}–${money(stats.p90)}; mean ${money(
    stats.mean,
  )}]`;
}

function operatingProfit(result: EconomyRunResult): number {
  return operatingProfitForDailyLines(result.daily);
}

function ratio(part: number, whole: number): number | null {
  return whole > 0 ? (part / whole) * 100 : null;
}

function percentStats(values: readonly number[]): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  return `${stats.median.toFixed(1)}% [${stats.p10.toFixed(1)}–${stats.p90.toFixed(1)}]`;
}

function numberStats(values: readonly number[]): string {
  const stats = summarize(values);
  if (stats === null) return '—';
  return `${stats.median.toFixed(1)} [${stats.p10.toFixed(1)}–${stats.p90.toFixed(1)}]`;
}

function realMinutes(gameDays: number, speed: 1 | 2 | 4): number {
  return (gameDays * MINUTES_PER_DAY) / (TICKS_PER_SECOND_AT_1X * speed * 60);
}

function formatRealMinutes(gameDays: number): string {
  return `${realMinutes(gameDays, 1).toFixed(1)}/${realMinutes(gameDays, 2).toFixed(1)}/${realMinutes(gameDays, 4).toFixed(1)} min`;
}

function dominantLine(lines: Record<string, readonly number[]>, useMean: boolean): string {
  let bestName = 'none';
  let bestValue = 0;
  for (const [name, values] of Object.entries(lines)) {
    const stats = summarize(values);
    if (stats === null) continue;
    const value = useMean ? stats.mean : stats.median;
    if (value > bestValue) {
      bestValue = value;
      bestName = name;
    }
  }
  return bestName;
}

function printNetWorth(lines: string[], baseResults: EconomyRunResult[]): void {
  lines.push('## Your money and net worth samples');
  lines.push('');
  lines.push(
    'Columns are min / p10 / median / p90 / max across 30 seeds, in that order. Your money is the HUD measure (reserves + vault cash + loans − deposits); net worth adds the book value of premises, land and equipment.',
  );
  lines.push('');
  lines.push('| Style | Plot | Day | Your money spread | Net worth spread |');
  lines.push('| --- | --- | ---: | --- | --- |');
  for (const styleName of STYLE_NAMES) {
    for (const plotId of PLOTS) {
      const group = baseGroup(baseResults, styleName, plotId);
      for (const day of SAMPLE_DAYS) {
        const yourMoney = group.map((result) => result.yourMoneyByDay[day] ?? 0);
        const netWorth = group.map((result) => result.netWorthByDay[day] ?? 0);
        lines.push(
          `| ${styleName} | ${plotId} | ${day} | ${moneySpread(yourMoney)} | ${moneySpread(
            netWorth,
          )} |`,
        );
      }
    }
  }
  lines.push('');
}

function printFinalOutcomes(lines: string[], baseResults: EconomyRunResult[]): void {
  lines.push('## Final growth and operating profit');
  lines.push('');
  lines.push(
    'Opening means immediately after the fixed build and hiring script, before the first simulated tick. Operating profit uses the same definition as growth-step affordability. "Your money" columns use the exact HUD your-money measure; the net-worth column adds premises, land and equipment book value.',
  );
  lines.push('');
  lines.push(
    '| Style | Plot | Final above opening | Final above day 7 | Median opening→day-56 change | Median opening→day-56 net worth change | Positive operating profit | Operating profit median [p10–p90; mean] |',
  );
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const styleName of STYLE_NAMES) {
    for (const plotId of PLOTS) {
      const group = baseGroup(baseResults, styleName, plotId);
      const aboveOpening = group.filter(
        (result) => result.finalYourMoney > result.initialYourMoney,
      ).length;
      const aboveDay7 = group.filter(
        (result) => result.finalYourMoney > (result.yourMoneyByDay[7] ?? 0),
      ).length;
      const medianChange = summarize(
        group.map((result) => result.finalYourMoney - result.initialYourMoney),
      )?.median;
      const medianNetWorthChange = summarize(
        group.map((result) => result.finalNetWorth - result.initialNetWorth),
      )?.median;
      const profits = group.map(operatingProfit);
      const positiveProfit = profits.filter((profit) => profit > 0).length;
      lines.push(
        `| ${styleName} | ${plotId} | ${aboveOpening}/${group.length} | ${aboveDay7}/${group.length} | ${money(
          medianChange ?? 0,
        )} | ${money(medianNetWorthChange ?? 0)} | ${positiveProfit}/${group.length} | ${moneyLine(
          profits,
        )} |`,
      );
    }
  }
  lines.push('');
}

function printStyleWinners(lines: string[], baseResults: EconomyRunResult[]): void {
  const seeds = [...new Set(baseResults.map((result) => result.seed))].sort((a, b) => a - b);
  const wins = new Map<string, number>();
  for (const seed of seeds) {
    for (const plotId of PLOTS) {
      const candidates = baseResults.filter(
        (result) => result.seed === seed && result.plotId === plotId,
      );
      const best = Math.max(...candidates.map((result) => result.finalYourMoney));
      const winners = candidates.filter((result) => result.finalYourMoney === best);
      for (const winner of winners) {
        const key = `${winner.styleName}|${plotId}`;
        wins.set(key, (wins.get(key) ?? 0) + 1 / winners.length);
      }
    }
  }
  const formatWins = (value: number): string =>
    Number.isInteger(value) ? String(value) : value.toFixed(1);
  lines.push('## Same-seed final style comparison');
  lines.push('');
  lines.push(
    'Each cell counts how many of the 30 seeds ended with that style having the highest HUD your-money on that plot. Exact ties would share a win fractionally.',
  );
  lines.push('');
  lines.push('| Style | Edge of town first-place finishes | High Street first-place finishes |');
  lines.push('| --- | ---: | ---: |');
  for (const styleName of STYLE_NAMES) {
    lines.push(
      `| ${styleName} | ${formatWins(wins.get(`${styleName}|edge-of-town`) ?? 0)}/30 | ${formatWins(
        wins.get(`${styleName}|high-street`) ?? 0,
      )}/30 |`,
    );
  }
  lines.push('');
}

function printFailures(lines: string[], baseResults: EconomyRunResult[]): void {
  lines.push('## Failure and insolvency indicators');
  lines.push('');
  lines.push(
    'There is no implemented bank-run or regulator failure state in the sim. “Not trading” below means `isBankTrading` became false after opening.',
  );
  lines.push('');
  lines.push(
    '| Style | Plot | End insolvent | First negative day (median) | Unpaid wages | First unpaid day (median) | Not trading |',
  );
  lines.push('| --- | --- | ---: | --- | ---: | --- | ---: |');
  for (const styleName of STYLE_NAMES) {
    for (const plotId of PLOTS) {
      const group = baseGroup(baseResults, styleName, plotId);
      const negative = group.filter((result) => result.endInsolvent);
      const unpaid = group.filter((result) => result.firstUnpaidDay !== null);
      const notTrading = group.filter((result) => result.firstNotTradingDay !== null);
      lines.push(
        `| ${styleName} | ${plotId} | ${negative.length}/${group.length} | ${medianDay(
          negative.map((result) => result.firstNegativeYourMoneyDay ?? 0),
        )} | ${unpaid.length}/${group.length} | ${medianDay(
          unpaid.map((result) => result.firstUnpaidDay ?? 0),
        )} | ${notTrading.length}/${group.length} |`,
      );
    }
  }
  lines.push('');
}

function collectIncomeLines(
  group: readonly EconomyRunResult[],
  firstDay: number,
  lastDay: number,
): Record<string, number[]> {
  const lines: Record<string, number[]> = {
    'interest earned': [],
    'fees earned': [],
    'interest paid': [],
    wages: [],
    'transit fees': [],
    'defaults written off': [],
  };
  for (const result of group) {
    for (const day of result.daily) {
      if (day.day < firstDay || day.day > lastDay) continue;
      lines['interest earned']?.push(day.reserveInterest + day.loanInterest);
      lines['fees earned']?.push(day.fees);
      lines['interest paid']?.push(day.interestPaid);
      lines['wages']?.push(day.wages);
      lines['transit fees']?.push(day.transitFees);
      lines['defaults written off']?.push(day.writtenOff);
    }
  }
  return lines;
}

function printIncome(linesOut: string[], baseResults: EconomyRunResult[]): void {
  linesOut.push('## Daily income versus daily wage bill');
  linesOut.push('');
  linesOut.push(
    'Cells are median [p10–p90; mean] over run-days. Interest earned is central-bank reserve interest plus loan interest. Write-offs are lumpy, so their mean matters more than their usually-zero median.',
  );
  linesOut.push('');
  linesOut.push(
    '| Style | Plot | Days | Interest earned | Fees earned | Interest paid | Wages | Transit fees | Defaults written off | Dominant median/mean |',
  );
  linesOut.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const styleName of STYLE_NAMES) {
    for (const plotId of PLOTS) {
      const group = baseGroup(baseResults, styleName, plotId);
      for (const [firstDay, lastDay] of [
        [1, 14],
        [15, 56],
      ] as const) {
        const collected = collectIncomeLines(group, firstDay, lastDay);
        linesOut.push(
          `| ${styleName} | ${plotId} | ${firstDay}–${lastDay} | ${moneyLine(
            collected['interest earned'] ?? [],
          )} | ${moneyLine(collected['fees earned'] ?? [])} | ${moneyLine(
            collected['interest paid'] ?? [],
          )} | ${moneyLine(collected['wages'] ?? [])} | ${moneyLine(
            collected['transit fees'] ?? [],
          )} | ${moneyLine(collected['defaults written off'] ?? [])} | ${dominantLine(
            collected,
            false,
          )}/${dominantLine(collected, true)} |`,
        );
      }
    }
  }
  linesOut.push('');
}

function printAffordability(
  lines: string[],
  baseResults: EconomyRunResult[],
  horizonDays: number,
): void {
  lines.push('## Time to earn each growth step');
  lines.push('');
  lines.push(
    `Affordable here means cumulative operating profit since opening reaches the step cost: interest earned plus fees and recoveries, minus interest paid, wages, cash-transit fees and loan write-offs. This avoids counting unspent starting capital as earnings and avoids confusing cash movements with profit. The samples table reports both the HUD your-money measure and true net worth. Percentiles are conditional on reaching the step; “never” counts runs that did not reach it by day ${horizonDays}. Real minutes are 1x/2x/4x at the median day.`,
  );
  lines.push('');
  lines.push(
    `Step costs: third counter ${money(GROWTH_COSTS.thirdCounter)}, second loan desk ${money(
      GROWTH_COSTS.secondLoanDesk,
    )}, second safe ${money(GROWTH_COSTS.secondSafe)}.`,
  );
  lines.push('');
  lines.push(
    '| Style | Plot | Step | Reached | Median day | p10–p90 day | Min–max day | Real minutes at median |',
  );
  lines.push('| --- | --- | --- | ---: | --- | --- | --- | --- |');
  const stepLabels: Record<GrowthStep, string> = {
    thirdCounter: 'third counter',
    secondLoanDesk: 'loan office / second loan desk',
    secondSafe: 'second safe',
  };
  for (const styleName of STYLE_NAMES) {
    for (const plotId of PLOTS) {
      const group = baseGroup(baseResults, styleName, plotId);
      for (const stepName of Object.keys(GROWTH_COSTS) as GrowthStep[]) {
        const days = group
          .map((result) => result.affordabilityDays[stepName])
          .filter((day): day is number => day !== null);
        const stats = summarize(days);
        const never = group.length - days.length;
        lines.push(
          stats === null
            ? `| ${styleName} | ${plotId} | ${stepLabels[stepName]} | 0/${group.length} (never ${never}) | — | — | — | — |`
            : `| ${styleName} | ${plotId} | ${stepLabels[stepName]} | ${days.length}/${group.length} (never ${never}) | day ${stats.median} | ${stats.p10}–${stats.p90} | ${stats.min}–${stats.max} | ${formatRealMinutes(stats.median)} |`,
        );
      }
    }
  }
  lines.push('');
}

function printSensitivity(lines: string[], results: EconomyRunResult[]): void {
  const sensitivity = results.filter((result) => result.sensitivity !== undefined);
  if (sensitivity.length === 0) {
    lines.push('## Sensitivity');
    lines.push('');
    lines.push('Sensitivity sweep disabled for this run.');
    lines.push('');
    return;
  }
  const baseByKey = new Map<string, EconomyRunResult>();
  for (const result of results.filter((candidate) => candidate.sensitivity === undefined)) {
    baseByKey.set(groupKey(result.styleName, result.plotId, result.seed), result);
  }
  interface DeltaRow {
    styleName: StyleName;
    setting: string;
    label: string;
    delta: number;
    observation: string;
  }
  const deltas: DeltaRow[] = [];
  for (const result of sensitivity) {
    const base = baseByKey.get(groupKey(result.styleName, result.plotId, result.seed));
    const variant = result.sensitivity;
    if (base === undefined || variant === undefined) continue;
    deltas.push({
      styleName: result.styleName,
      setting: variant.setting,
      label: variant.label,
      delta: result.finalYourMoney - base.finalYourMoney,
      observation: groupKey(result.styleName, result.plotId, result.seed),
    });
  }

  lines.push('## One-at-a-time sensitivity');
  lines.push('');
  lines.push(
    'Deltas are final your-money versus the same seed, plot and base style. Mean absolute impact ranks settings; variant rows show signed mean/median deltas. The sweep uses seeds 1–2 on both plots (four observations per variant).',
  );
  lines.push('');
  lines.push('| Style | Setting | Mean absolute delta | Observations where largest |');
  lines.push('| --- | --- | ---: | ---: |');
  const settingImpactRows: Array<{
    styleName: StyleName;
    setting: string;
    meanAbsolute: number;
    wins: number;
  }> = [];
  for (const styleName of STYLE_NAMES) {
    for (const setting of ['loan rate', 'saver rate', 'strictness', 'tellers']) {
      const rows = deltas.filter((row) => row.styleName === styleName && row.setting === setting);
      const absoluteMean = summarize(rows.map((row) => Math.abs(row.delta)))?.mean ?? 0;
      const observations = [...new Set(rows.map((row) => row.observation))];
      let wins = 0;
      for (const observation of observations) {
        const observationRows = deltas.filter(
          (row) => row.styleName === styleName && row.observation === observation,
        );
        const bestBySetting = new Map<string, number>();
        for (const row of observationRows) {
          bestBySetting.set(
            row.setting,
            Math.max(bestBySetting.get(row.setting) ?? 0, Math.abs(row.delta)),
          );
        }
        const winner = [...bestBySetting.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (winner === setting) wins += 1;
      }
      settingImpactRows.push({ styleName, setting, meanAbsolute: absoluteMean, wins });
      lines.push(
        `| ${styleName} | ${setting} | ${money(absoluteMean)} | ${wins}/${observations.length} |`,
      );
    }
  }
  lines.push('');
  lines.push('| Style | Setting | Variant | Mean delta | Median delta | Runs |');
  lines.push('| --- | --- | --- | ---: | ---: | ---: |');
  for (const styleName of STYLE_NAMES) {
    for (const setting of ['loan rate', 'saver rate', 'strictness', 'tellers']) {
      const labels = [
        ...new Set(
          deltas
            .filter((row) => row.styleName === styleName && row.setting === setting)
            .map((row) => row.label),
        ),
      ];
      for (const label of labels) {
        const rows = deltas.filter(
          (row) => row.styleName === styleName && row.setting === setting && row.label === label,
        );
        const stats = summarize(rows.map((row) => row.delta));
        lines.push(
          `| ${styleName} | ${setting} | ${label} | ${money(stats?.mean ?? 0)} | ${money(
            stats?.median ?? 0,
          )} | ${rows.length} |`,
        );
      }
    }
  }
  lines.push('');
  lines.push('### Sensitivity winner by style');
  lines.push('');
  for (const styleName of STYLE_NAMES) {
    const rows = settingImpactRows
      .filter((row) => row.styleName === styleName)
      .sort((a, b) => b.meanAbsolute - a.meanAbsolute);
    const best = rows[0];
    const maxWins = Math.max(...rows.map((row) => row.wins));
    const mostOften = rows
      .filter((row) => row.wins === maxWins)
      .map((row) => row.setting)
      .join(' and ');
    lines.push(
      `- ${styleName}: the ${best?.setting ?? 'none'} setting has the largest mean absolute effect; ${mostOften} is most often largest in ${maxWins}/4 observations.`,
    );
  }
  lines.push('');
}

function printService(lines: string[], baseResults: EconomyRunResult[], horizonDays: number): void {
  lines.push('## Service side effects');
  lines.push('');
  lines.push(
    'Counter-customer percentages use arrived as the denominator, matching the pace harness. Cells are median [p10–p90] across seeds. Loan service totals are cumulative per run.',
  );
  lines.push('');
  lines.push(
    `| Style | Plot | Served | Gave up | Average wait | Trust day ${horizonDays} | Loan interviews/arrivals | Loan arrivals median |`,
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | ---: |');
  for (const styleName of STYLE_NAMES) {
    for (const plotId of PLOTS) {
      const group = baseGroup(baseResults, styleName, plotId);
      const servedPct = group
        .map((result) => ratio(result.service.served, result.service.arrived))
        .filter((value): value is number => value !== null);
      const gaveUpPct = group
        .map((result) => ratio(result.service.gaveUp, result.service.arrived))
        .filter((value): value is number => value !== null);
      const waits = group.map((result) =>
        result.service.served > 0 ? result.service.waitMinutes / result.service.served : 0,
      );
      const trust = group.map((result) => result.service.trustAtEnd);
      const loanRatio = group
        .map((result) => ratio(result.service.loanInterviewed, result.service.loanArrived))
        .filter((value): value is number => value !== null);
      const loanArrivals = summarize(group.map((result) => result.service.loanArrived));
      lines.push(
        `| ${styleName} | ${plotId} | ${percentStats(servedPct)} | ${percentStats(
          gaveUpPct,
        )} | ${numberStats(waits)} | ${numberStats(trust)} | ${percentStats(
          loanRatio,
        )} | ${loanArrivals?.median.toFixed(1) ?? '—'} |`,
      );
    }
  }
  lines.push('');
}

function printStyleRules(lines: string[]): void {
  lines.push('## Exact deterministic play rules');
  lines.push('');
  lines.push(
    `All runs use the game default starting cash of ${money(DEFAULT_STARTING_CASH_PENCE)}, the pace harness physical bank layout without its optional third counter, current accounts and personal loans enabled, and one added rear applicant chair at (15,4). That chair is required by the current loan-desk rules; without it the pace layout cannot staff a loan desk at all. Policies read only visible vault cash, central-bank reserves and pending-order state. They never read borrower creditworthiness or other hidden state.`,
  );
  lines.push('');
  lines.push('| Style | Staff | Rates | Strictness | Cash-order rule |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const styleName of STYLE_NAMES) {
    const style = BASE_STYLES[styleName];
    const trigger = style.orderOnlyWhenEmpty
      ? 'vault exactly empty'
      : `vault below ${money(style.vaultThresholdPence)}`;
    lines.push(
      `| ${styleName} | ${style.tellerCount} teller(s), ${style.loanOfficerCount} loan officer(s) | saver ${style.savingsRateBps}bps, loan ${style.loanRateBps}bps | ${style.strictness} | at 08:00, if ${trigger} and no order pending, request ${money(
        style.cashOrderPence,
      )} or less if needed to keep ${money(style.cashOrderReserveFloorPence)} plus the transit fee in reserves |`,
    );
  }
  lines.push('');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === '--replay') {
    const path = args[1];
    if (path === undefined || args.length !== 2) {
      throw new Error('Usage: pnpm economy --replay <file.json>');
    }
    if (!runReplayFile(path)) process.exit(1);
    return;
  }
  const options = parseArgs(args);
  const started = process.hrtime.bigint();
  const tasks = makeTasks(options);
  const results = await runTasks(tasks, options.workers);
  const runtimeSeconds = Number(process.hrtime.bigint() - started) / 1_000_000_000;
  const baseResults = results.filter((result) => result.sensitivity === undefined);
  const sensitivityCount = results.length - baseResults.length;
  const totalTicks = results.reduce((total, result) => total + result.ticks, 0);

  const lines: string[] = [];
  lines.push('# Economy spread measurement');
  lines.push('');
  lines.push(
    `Run metadata: ${baseResults.length} base runs (${options.seedCount} seeds × ${PLOTS.length} plots × ${STYLE_NAMES.length} styles) plus ${sensitivityCount} sensitivity runs; ${options.horizonDays} game days per run; ${totalTicks.toLocaleString('en-GB')} ticks simulated in ${runtimeSeconds.toFixed(1)} seconds with ${Math.min(options.workers, tasks.length)} workers.`,
  );
  lines.push('');
  printStyleRules(lines);
  printNetWorth(lines, baseResults);
  printFinalOutcomes(lines, baseResults);
  printStyleWinners(lines, baseResults);
  printFailures(lines, baseResults);
  printIncome(lines, baseResults);
  printAffordability(lines, baseResults, options.horizonDays);
  printSensitivity(lines, results);
  printService(lines, baseResults, options.horizonDays);
  console.log(lines.join('\n'));
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
