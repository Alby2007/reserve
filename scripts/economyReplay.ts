import { readFileSync } from 'node:fs';

import {
  applyCommand,
  createWorld,
  formatMoney,
  getDepositsBalance,
  getProductDepositsBalance,
  getReservesBalance,
  getTotalOutstandingLoans,
  getTotalVaultCashBalance,
  getNetWorthBalance,
  getYourMoneyBalance,
  hashWorld,
  SAVE_VERSION,
  step,
  toMoney,
  worldTimeAtTick,
  type World,
} from '@reserve/sim';

import type { EconomyDailyLine } from './economyShared.ts';
import {
  parseExportedReplay,
  replayWindows,
  type ExportedReplay,
  type ReplayWindow,
} from './economyReplayShared.ts';
import { summarizeLedgerTransactions, transactionsSince } from './ledgerScan.ts';

export interface ReplayDailyLine extends EconomyDailyLine {
  hudMoney: number;
  netWorth: number;
  activeLoans: number;
  deposits: number;
  savingsDeposits: number;
  currentDeposits: number;
  reserves: number;
  vaultCash: number;
  loansOutstanding: number;
  approved: number;
  amountLent: number;
  defaults: number;
}

export interface RejectedReplayCommand {
  tick: number;
  commandType: string;
  reason: string;
}

export interface ReplayRun {
  exported: ExportedReplay;
  hash: string;
  hashMatches: boolean;
  finalWorldDay: number;
  finalWorldClock: string;
  daily: ReplayDailyLine[];
  rejectedCommands: RejectedReplayCommand[];
  closing: {
    reserves: number;
    vaultCash: number;
    loansOutstanding: number;
    activeLoans: number;
    deposits: number;
    savingsDeposits: number;
    currentDeposits: number;
    hudMoney: number;
    netWorth: number;
  };
  totals: EconomyDailyLine & {
    approved: number;
    amountLent: number;
    defaults: number;
  };
}

function makeDailyLine(
  world: World,
  completedDay: number,
  wages: number,
  transitFees: number,
): ReplayDailyLine {
  const customer = world.customerFiguresYesterday;
  const lending = world.lendingFiguresYesterday;
  return {
    day: completedDay,
    reserveInterest: customer.interestEarned,
    loanInterest: lending.interestReceived,
    fees: customer.feesCollected,
    interestPaid: customer.interestPaid,
    wages,
    transitFees,
    writtenOff: lending.amountWrittenOff,
    recovered: lending.recovered,
    hudMoney: getYourMoneyBalance(world),
    netWorth: getNetWorthBalance(world),
    activeLoans: world.loans.length,
    deposits: getDepositsBalance(world),
    savingsDeposits: getProductDepositsBalance(world, 'savings'),
    currentDeposits: getProductDepositsBalance(world, 'current'),
    reserves: getReservesBalance(world),
    vaultCash: getTotalVaultCashBalance(world),
    loansOutstanding: getTotalOutstandingLoans(world),
    approved: lending.approved,
    amountLent: lending.amountLent,
    defaults: lending.defaults,
  };
}

function emptyTotals(): ReplayRun['totals'] {
  return {
    day: 0,
    reserveInterest: 0,
    loanInterest: 0,
    fees: 0,
    interestPaid: 0,
    wages: 0,
    transitFees: 0,
    writtenOff: 0,
    recovered: 0,
    approved: 0,
    amountLent: 0,
    defaults: 0,
  };
}

function addTotals(totals: ReplayRun['totals'], line: ReplayDailyLine): void {
  totals.reserveInterest += line.reserveInterest;
  totals.loanInterest += line.loanInterest;
  totals.fees += line.fees;
  totals.interestPaid += line.interestPaid;
  totals.wages += line.wages;
  totals.transitFees += line.transitFees;
  totals.writtenOff += line.writtenOff;
  totals.recovered += line.recovered;
  totals.approved += line.approved;
  totals.amountLent += line.amountLent;
  totals.defaults += line.defaults;
}

export function replayExported(exported: ExportedReplay): ReplayRun {
  const world = createWorld(exported.config);
  const daily: ReplayDailyLine[] = [];
  const rejectedCommands: RejectedReplayCommand[] = [];
  const wagesByDay = new Map<number, number>();
  const transitFeesByDay = new Map<number, number>();
  let commandIndex = 0;
  let lastTransactionNumber = 0;

  const scanLedger = (): void => {
    const scan = transactionsSince(world.ledger.transactions, lastTransactionNumber);
    lastTransactionNumber = scan.nextLastTransactionNumber;
    const postings = summarizeLedgerTransactions(scan.fresh);
    const time = worldTimeAtTick(world.tick);
    if (postings.wages !== 0) {
      wagesByDay.set(time.day, (wagesByDay.get(time.day) ?? 0) + postings.wages);
    }
    if (postings.transitFees !== 0) {
      transitFeesByDay.set(time.day, (transitFeesByDay.get(time.day) ?? 0) + postings.transitFees);
    }
  };
  scanLedger();

  for (let stepIndex = 0; stepIndex <= exported.finalTick; stepIndex += 1) {
    while (
      commandIndex < exported.commandLog.length &&
      exported.commandLog[commandIndex]?.tick === world.tick
    ) {
      const entry = exported.commandLog[commandIndex];
      if (entry !== undefined) {
        const events = applyCommand(world, entry.command);
        for (const event of events) {
          if (event.type === 'command.rejected') {
            rejectedCommands.push({
              tick: world.tick,
              commandType: event.commandType,
              reason: event.reason,
            });
          }
        }
        scanLedger();
      }
      commandIndex += 1;
    }

    if (stepIndex < exported.finalTick) {
      step(world);
      scanLedger();
      const time = worldTimeAtTick(world.tick);
      if (time.minuteOfDay === 0) {
        const completedDay = time.day - 1;
        if (completedDay >= 1) {
          daily.push(
            makeDailyLine(
              world,
              completedDay,
              wagesByDay.get(completedDay) ?? 0,
              transitFeesByDay.get(completedDay) ?? 0,
            ),
          );
        }
      }
    }
  }

  if (commandIndex < exported.commandLog.length) {
    throw new Error('replay command log contains commands after finalTick');
  }

  const totals = emptyTotals();
  for (const line of daily) addTotals(totals, line);
  const time = worldTimeAtTick(world.tick);
  totals.reserveInterest += world.customerFiguresToday.interestEarned;
  totals.loanInterest += world.lendingFiguresToday.interestReceived;
  totals.fees += world.customerFiguresToday.feesCollected;
  totals.interestPaid += world.customerFiguresToday.interestPaid;
  totals.wages += wagesByDay.get(time.day) ?? 0;
  totals.transitFees += transitFeesByDay.get(time.day) ?? 0;
  totals.writtenOff += world.lendingFiguresToday.amountWrittenOff;
  totals.recovered += world.lendingFiguresToday.recovered;
  totals.approved += world.lendingFiguresToday.approved;
  totals.amountLent += world.lendingFiguresToday.amountLent;
  totals.defaults += world.lendingFiguresToday.defaults;
  const hash = hashWorld(world);
  return {
    exported,
    hash,
    hashMatches: hash === exported.finalHash,
    finalWorldDay: time.day,
    finalWorldClock: `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`,
    daily,
    rejectedCommands,
    closing: {
      reserves: getReservesBalance(world),
      vaultCash: getTotalVaultCashBalance(world),
      loansOutstanding: getTotalOutstandingLoans(world),
      activeLoans: world.loans.length,
      deposits: getDepositsBalance(world),
      savingsDeposits: getProductDepositsBalance(world, 'savings'),
      currentDeposits: getProductDepositsBalance(world, 'current'),
      hudMoney: getYourMoneyBalance(world),
      netWorth: getNetWorthBalance(world),
    },
    totals,
  };
}

function money(value: number): string {
  return formatMoney(toMoney(Math.round(value)));
}

function averageMoney(total: number, days: number): string {
  return money(days === 0 ? 0 : total / days);
}

function windowLines(daily: readonly ReplayDailyLine[], window: ReplayWindow): ReplayDailyLine[] {
  return daily.filter((line) => line.day >= window.firstDay && line.day <= window.lastDay);
}

function printWindowTable(lines: string[], run: ReplayRun): void {
  lines.push('## Window daily averages and end-of-window state');
  lines.push('');
  lines.push(
    'Interest paid is saver interest. In the current sim, current accounts do not earn interest, so the current-account interest line is identically zero.',
  );
  lines.push('');
  lines.push(
    '| Days | Complete days | Reserve interest/day | Loan interest/day | Fees/day | Saver interest/day | Wages/day | Transit fees/day | Loan losses/day | Recoveries/day | End HUD money | End net worth | End active loans | End deposits |',
  );
  lines.push(
    '| --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: | --- |',
  );
  for (const window of replayWindows(run.daily.length)) {
    const rows = windowLines(run.daily, window);
    const end = rows[rows.length - 1];
    const days = rows.length;
    const sum = (select: (line: ReplayDailyLine) => number): number =>
      rows.reduce((total, line) => total + select(line), 0);
    lines.push(
      `| ${window.label} | ${days} | ${averageMoney(
        sum((line) => line.reserveInterest),
        days,
      )} | ${averageMoney(
        sum((line) => line.loanInterest),
        days,
      )} | ${averageMoney(
        sum((line) => line.fees),
        days,
      )} | ${averageMoney(
        sum((line) => line.interestPaid),
        days,
      )} | ${averageMoney(
        sum((line) => line.wages),
        days,
      )} | ${averageMoney(
        sum((line) => line.transitFees),
        days,
      )} | ${averageMoney(
        sum((line) => line.writtenOff),
        days,
      )} | ${averageMoney(
        sum((line) => line.recovered),
        days,
      )} | ${money(
        end?.hudMoney ?? 0,
      )} | ${money(end?.netWorth ?? 0)} | ${end?.activeLoans ?? 0} | ${money(end?.deposits ?? 0)} |`,
    );
  }
  lines.push('');
}

export function formatReplayReport(run: ReplayRun, fileName: string): string {
  const lines: string[] = [];
  lines.push('# Economy replay verification');
  lines.push('');
  lines.push(`File: ${fileName}`);
  lines.push(
    `saveVersion ${run.exported.saveVersion} (current ${SAVE_VERSION}); seed ${run.exported.config.seed}; plot ${run.exported.config.plotId ?? 'default/legacy dimensions'}; final tick ${run.exported.finalTick} (day ${run.finalWorldDay}, ${run.finalWorldClock}); ${run.daily.length} complete days.`,
  );
  lines.push(
    `Final hash ${run.hashMatches ? 'MATCHES' : 'DOES NOT MATCH'}: expected ${run.exported.finalHash}, replayed ${run.hash}.`,
  );
  lines.push('');
  lines.push(
    `Rejected commands are expected in exported logs because the game records attempts before validation: ${run.rejectedCommands.length} rejected command(s).`,
  );
  if (run.rejectedCommands.length > 0) {
    for (const rejection of run.rejectedCommands.slice(0, 20)) {
      lines.push(`- tick ${rejection.tick}: ${rejection.commandType} — ${rejection.reason}`);
    }
    if (run.rejectedCommands.length > 20) {
      lines.push(`- … ${run.rejectedCommands.length - 20} more rejected command(s)`);
    }
  }
  lines.push('');
  printWindowTable(lines, run);
  lines.push('## Whole-run totals');
  lines.push('');
  lines.push(
    'Whole-run totals include the partial final day; window rows use complete days only. This is why approved-loan or wage totals can exceed the sum of the window rows.',
  );
  lines.push('');
  lines.push('| Line | Total |');
  lines.push('| --- | ---: |');
  lines.push(`| Reserve interest | ${money(run.totals.reserveInterest)} |`);
  lines.push(`| Loan interest | ${money(run.totals.loanInterest)} |`);
  lines.push(`| Fee income | ${money(run.totals.fees)} |`);
  lines.push(`| Saver interest paid | ${money(run.totals.interestPaid)} |`);
  lines.push(`| Wages | ${money(run.totals.wages)} |`);
  lines.push(`| Transit fees | ${money(run.totals.transitFees)} |`);
  lines.push(`| Loan losses | ${money(run.totals.writtenOff)} |`);
  lines.push(`| Recoveries | ${money(run.totals.recovered)} |`);
  lines.push(`| Approved loans | ${run.totals.approved} |`);
  lines.push(`| Amount lent | ${money(run.totals.amountLent)} |`);
  lines.push(`| Defaulted loans | ${run.totals.defaults} |`);
  lines.push(`| Amount written off | ${money(run.totals.writtenOff)} |`);
  lines.push('');
  lines.push('## Closing balance sheet');
  lines.push('');
  lines.push('| Line | Closing |');
  lines.push('| --- | ---: |');
  lines.push(`| Central-bank reserves | ${money(run.closing.reserves)} |`);
  lines.push(`| Vault cash | ${money(run.closing.vaultCash)} |`);
  lines.push(`| Loans outstanding | ${money(run.closing.loansOutstanding)} |`);
  lines.push(`| Active loan count | ${run.closing.activeLoans} |`);
  lines.push(`| Savings deposits | ${money(run.closing.savingsDeposits)} |`);
  lines.push(`| Current deposits | ${money(run.closing.currentDeposits)} |`);
  lines.push(`| Total deposits | ${money(run.closing.deposits)} |`);
  lines.push(`| HUD money | ${money(run.closing.hudMoney)} |`);
  lines.push(`| Net worth | ${money(run.closing.netWorth)} |`);
  lines.push('');
  return lines.join('\n');
}

export function runReplayFile(path: string): boolean {
  const exported = parseExportedReplay(readFileSync(path, 'utf8'));
  const run = replayExported(exported);
  console.log(formatReplayReport(run, path));
  return run.hashMatches;
}
