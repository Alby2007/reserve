import { parentPort } from 'node:worker_threads';

import {
  countInMarketBorrowers,
  createWorld,
  getActiveBranch,
  getDepositsBalance,
  getProductDepositsBalance,
  getReservesBalance,
  getTotalOutstandingLoans,
  getTotalVaultCashBalance,
  getYourMoneyBalance,
  START_OF_DAY_MINUTES,
  step,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';

import { orderCashIfNeeded } from './cashPolicy.ts';
import {
  applyLoanBandRates,
  endOfDayTick,
  BASE_STYLES,
  type EconomyServiceSummary,
  type StyleConfig,
} from './economyShared.ts';
import {
  summarizeLedgerTransactions,
  transactionsSince,
  type LedgerPostingSummary,
} from './ledgerScan.ts';
import {
  ADAPTIVE_INITIAL_STYLE,
  RISK_PRICED_INITIAL_STYLE,
  ADAPTIVE_WINDOW_DAYS,
  BORROWER_RATE_RANGE_MIN_BPS,
  RATE_STEP_BPS,
  applyLoanRecoveryToRecord,
  applyLoanRepaymentToRecord,
  applyLoanWriteOffToRecord,
  adaptiveStrictnessDecision,
  COHORT_CASH_STYLE,
  COHORT_FIRST_DAY,
  COHORT_LAST_DAY,
  COHORT_MAX_DAY,
  cohortComplete,
  createCohortLoanRecord,
  depositAwareRateDecision,
  type BalanceDailyLine,
  type CohortLoanRecord,
  type CohortVolume,
  type LoanBookRunResult,
  type LoanBookStyleName,
  type LoanBookTask,
  type SettingChange,
  type StyleRunResult,
  type StyleTask,
} from './loanBookShared.ts';
import { buildPaceBank, send } from './paceBank.ts';

type WorkerMessage = { type: 'result'; result: LoanBookRunResult };
type IncomingMessage = { type: 'run'; task: LoanBookTask };

function post(message: WorkerMessage): void {
  parentPort?.postMessage(message);
}

function emptyService(world: World): EconomyServiceSummary {
  return {
    arrived: 0,
    served: 0,
    gaveUp: 0,
    unservedAtClosing: 0,
    turnedAway: 0,
    withdrawalsRefused: 0,
    waitMinutes: 0,
    trustAtEnd: world.town.trust,
    loanArrived: 0,
    loanInterviewed: 0,
    loanGaveUp: 0,
    loanTurnedAway: 0,
    loanUnservedAtClosing: 0,
  };
}

function emptyVolume(): CohortVolume {
  return {
    arrived: 0,
    interviewed: 0,
    turnedAway: 0,
    gaveUp: 0,
    unservedAtClosing: 0,
    approved: 0,
    declinedRisk: 0,
    declinedReserves: 0,
    declinedTerms: 0,
    amountLent: 0,
  };
}

function styleConfigFor(styleName: LoanBookStyleName): StyleConfig {
  if (styleName === 'adaptive-strictness' || styleName === 'deposit-aware') {
    return { ...ADAPTIVE_INITIAL_STYLE };
  }
  if (styleName === 'risk-priced') return { ...RISK_PRICED_INITIAL_STYLE };
  return { ...BASE_STYLES[styleName] };
}

function setupWorld(
  seed: number,
  plotId: StyleTask['plotId'],
  style: StyleConfig,
  strictness: World['loanStrictness'],
  loanRateBps: number,
): World {
  const world = createWorld({ seed, plotId });
  const staffRatings = style.staffRatings;
  buildPaceBank(world, false, {
    tellerCount: style.tellerCount,
    completeLoanDesk: true,
    tellerProfile:
      staffRatings === undefined
        ? undefined
        : {
            rarity: 'common',
            ratings: {
              speed: staffRatings.tellerSpeed,
              friendliness: staffRatings.tellerFriendliness,
            },
          },
  });
  for (let index = 0; index < style.loanOfficerCount; index += 1) {
    send(
      world,
      staffRatings === undefined
        ? { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' }
        : {
            type: 'staff.hire',
            role: 'loan-officer',
            branchId: 'branch-1',
            profile: {
              rarity: 'common',
              ratings: {
                accuracy: staffRatings.officerAccuracy,
                speed: staffRatings.officerSpeed,
              },
            },
          },
    );
  }
  send(world, { type: 'service.set', service: 'current', enabled: true });
  send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
  if (world.savingsRateBps !== style.savingsRateBps) {
    send(world, { type: 'savings.set-rate', rateBps: style.savingsRateBps });
  }
  if (world.loanRatesBps.low !== loanRateBps) {
    send(world, { type: 'loans.set-rate', rateBps: loanRateBps });
  }
  if (style.loanBandRatesBps !== undefined) {
    applyLoanBandRates(world, style.loanBandRatesBps);
  }
  if (world.loanStrictness !== strictness) {
    send(world, { type: 'loans.set-strictness', strictness });
  }
  orderCashIfNeeded(world, style);
  return world;
}

function addYesterdayToService(world: World, service: EconomyServiceSummary): void {
  const customer = world.customerFiguresYesterday;
  const loanQueue = world.loanFiguresYesterday;
  service.arrived += customer.arrived;
  service.served += customer.served;
  service.gaveUp += customer.gaveUp;
  service.unservedAtClosing += customer.unservedAtClosing;
  service.turnedAway += customer.turnedAway;
  service.withdrawalsRefused += customer.withdrawalsRefused;
  service.waitMinutes += customer.totalWaitMinutes;
  service.loanArrived += loanQueue.arrived;
  service.loanInterviewed += loanQueue.interviewed;
  service.loanGaveUp += loanQueue.gaveUp;
  service.loanTurnedAway += loanQueue.turnedAway;
  service.loanUnservedAtClosing += loanQueue.unservedAtClosing;
}

function addYesterdayToVolume(world: World, volume: CohortVolume): void {
  const loanQueue = world.loanFiguresYesterday;
  const lending = world.lendingFiguresYesterday;
  volume.arrived += loanQueue.arrived;
  volume.interviewed += loanQueue.interviewed;
  volume.turnedAway += loanQueue.turnedAway;
  volume.gaveUp += loanQueue.gaveUp;
  volume.unservedAtClosing += loanQueue.unservedAtClosing;
  volume.approved += lending.approved;
  volume.declinedRisk += lending.declinedRisk;
  volume.declinedReserves += lending.declinedReserves;
  volume.declinedTerms += lending.declinedTerms;
  volume.amountLent += lending.amountLent;
}

function makeDailyLine(
  world: World,
  completedDay: number,
  wages: number,
  transitFees: number,
): BalanceDailyLine {
  const customer = world.customerFiguresYesterday;
  const loanQueue = world.loanFiguresYesterday;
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
    defaults: lending.defaults,
    hudMoney: getYourMoneyBalance(world),
    activeLoans: world.loans.length,
    deposits: getDepositsBalance(world),
    savingsDeposits: getProductDepositsBalance(world, 'savings'),
    currentDeposits: getProductDepositsBalance(world, 'current'),
    vaultCash: getTotalVaultCashBalance(world),
    reserves: getReservesBalance(world),
    loansOutstanding: getTotalOutstandingLoans(world),
    customerArrived: customer.arrived,
    customerServed: customer.served,
    customerGaveUp: customer.gaveUp,
    customerTurnedAway: customer.turnedAway,
    customerUnservedAtClosing: customer.unservedAtClosing,
    customerWaitMinutes: customer.totalWaitMinutes,
    loanArrived: loanQueue.arrived,
    loanInterviewed: loanQueue.interviewed,
    loanTurnedAway: loanQueue.turnedAway,
    loanGaveUp: loanQueue.gaveUp,
    loanUnservedAtClosing: loanQueue.unservedAtClosing,
    approved: lending.approved,
    declinedRisk: lending.declinedRisk,
    declinedReserves: lending.declinedReserves,
    declinedTerms: lending.declinedTerms,
    amountLent: lending.amountLent,
    savingsRateBps: world.savingsRateBps,
    loanRateBps: world.loanRatesBps.low,
    strictness: world.loanStrictness,
    inMarketBorrowers: countInMarketBorrowers(world),
  };
}

interface RunState {
  world: World;
  lastTransactionNumber: number;
  loanRecords: Map<string, CohortLoanRecord>;
}

function scanLedger(state: RunState): LedgerPostingSummary {
  const scan = transactionsSince(state.world.ledger.transactions, state.lastTransactionNumber);
  state.lastTransactionNumber = scan.nextLastTransactionNumber;
  return summarizeLedgerTransactions(scan.fresh);
}

function recordNewLoans(state: RunState): void {
  for (const loan of state.world.loans) {
    if (state.loanRecords.has(loan.id)) continue;
    state.loanRecords.set(loan.id, createCohortLoanRecord(loan));
  }
}

function applyLoanPostings(state: RunState, postings: LedgerPostingSummary): void {
  for (const repayment of postings.loanRepayments) {
    const record = state.loanRecords.get(repayment.loanId);
    if (record !== undefined) {
      applyLoanRepaymentToRecord(record, repayment.principal, repayment.interest);
    }
  }
  for (const writeOff of postings.loanWriteOffs) {
    const record = state.loanRecords.get(writeOff.loanId);
    if (record !== undefined) applyLoanWriteOffToRecord(record, writeOff.amount);
  }
  const day = worldTimeAtTick(state.world.tick).day;
  for (const recovery of postings.loanRecoveries) {
    const record = state.loanRecords.get(recovery.loanId);
    if (record !== undefined) {
      applyLoanRecoveryToRecord(record, recovery.amount, day, state.world.localEconomy.condition);
    }
  }
}

function sendAndScan(state: RunState, command: Command): void {
  send(state.world, command);
  scanLedger(state);
}

function adaptIfNeeded(
  state: RunState,
  task: StyleTask,
  daily: readonly BalanceDailyLine[],
  settingChanges: SettingChange[],
  lastChangeDays: { strictness: number; savingsRate: number; loanRate: number },
): void {
  if (
    task.styleName !== 'adaptive-strictness' &&
    task.styleName !== 'deposit-aware' &&
    task.styleName !== 'risk-priced'
  )
    return;
  const day = worldTimeAtTick(state.world.tick).day;
  const last14 = daily.slice(-ADAPTIVE_WINDOW_DAYS);
  if (last14.length === ADAPTIVE_WINDOW_DAYS) {
    const writeOffsLast14Days = last14.reduce((total, line) => total + line.writtenOff, 0);
    const loanInterestLast14Days = last14.reduce((total, line) => total + line.loanInterest, 0);
    const defaultsLast14Days = last14.reduce((total, line) => total + line.defaults, 0);
    const loanTurnedAwayLast14Days = last14.reduce((total, line) => total + line.loanTurnedAway, 0);
    const nextStrictness = adaptiveStrictnessDecision({
      strictness: state.world.loanStrictness,
      writeOffsLast14Days,
      loanInterestLast14Days,
      defaultsLast14Days,
      loanTurnedAwayLast14Days,
      daysSinceStrictnessChange: day - lastChangeDays.strictness,
    });
    if (nextStrictness !== null && nextStrictness !== state.world.loanStrictness) {
      const from = state.world.loanStrictness;
      sendAndScan(state, { type: 'loans.set-strictness', strictness: nextStrictness });
      settingChanges.push({
        day,
        setting: 'strictness',
        from,
        to: nextStrictness,
      });
      lastChangeDays.strictness = day;
    }
  }

  if (task.styleName === 'risk-priced') {
    if ((day - 1) % ADAPTIVE_WINDOW_DAYS !== 0 || day < ADAPTIVE_WINDOW_DAYS) return;
    for (const band of ['low', 'medium', 'high'] as const) {
      const stats = state.world.loanBandStats[band];
      if (stats.amountLent <= 0) continue;
      const netPer100 =
        ((stats.interestReceived - stats.amountWrittenOff + stats.recovered) / stats.amountLent) *
        100;
      const current = state.world.loanRatesBps[band];
      let target = current;
      if (netPer100 < 0) target = current + RATE_STEP_BPS;
      else if (netPer100 > 2 && stats.declinedTerms > stats.repaid + stats.defaulted) {
        target = current - RATE_STEP_BPS;
      }
      target = Math.max(BORROWER_RATE_RANGE_MIN_BPS, Math.min(2000, target));
      if (target === current) continue;
      const next = { ...state.world.loanRatesBps, [band]: target };
      if (!(next.low <= next.medium && next.medium <= next.high)) continue;
      sendAndScan(state, { type: 'loans.set-band-rate', band, rateBps: target });
      settingChanges.push({
        day,
        setting: 'loan rate',
        from: `${band} ${current}bps`,
        to: `${band} ${target}bps`,
      });
      lastChangeDays.loanRate = day;
    }
    return;
  }

  if (task.styleName !== 'deposit-aware') return;
  const branch = getActiveBranch(state.world);
  const rates = depositAwareRateDecision({
    deposits: getDepositsBalance(state.world),
    vaultCash: getTotalVaultCashBalance(state.world),
    reserves: getReservesBalance(state.world),
    pendingCashOrder: branch.pendingCashOrderPence,
    savingsRateBps: state.world.savingsRateBps,
    loanRateBps: state.world.loanRatesBps.low,
    inMarketBorrowers: countInMarketBorrowers(state.world),
    daysSinceSavingsRateChange: day - lastChangeDays.savingsRate,
    daysSinceLoanRateChange: day - lastChangeDays.loanRate,
  });
  if (rates.savingsRateBps !== null && rates.savingsRateBps !== state.world.savingsRateBps) {
    const from = state.world.savingsRateBps;
    sendAndScan(state, { type: 'savings.set-rate', rateBps: rates.savingsRateBps });
    settingChanges.push({
      day,
      setting: 'savings rate',
      from: `${from}bps`,
      to: `${rates.savingsRateBps}bps`,
    });
    lastChangeDays.savingsRate = day;
  }
  if (rates.loanRateBps !== null && rates.loanRateBps !== state.world.loanRatesBps.low) {
    const from = state.world.loanRatesBps.low;
    sendAndScan(state, { type: 'loans.set-rate', rateBps: rates.loanRateBps });
    settingChanges.push({
      day,
      setting: 'loan rate',
      from: `${from}bps`,
      to: `${rates.loanRateBps}bps`,
    });
    lastChangeDays.loanRate = day;
  }
}

function outcomeCounts(records: readonly CohortLoanRecord[]): {
  made: number;
  active: number;
  repaid: number;
  defaulted: number;
} {
  return {
    made: records.length,
    active: records.filter((record) => record.outcome === 'active').length,
    repaid: records.filter((record) => record.outcome === 'repaid').length,
    defaulted: records.filter((record) => record.outcome === 'defaulted').length,
  };
}

function runTask(task: LoanBookTask): LoanBookRunResult {
  const isCohort = task.kind === 'cohort';
  const style = isCohort
    ? { ...COHORT_CASH_STYLE }
    : {
        ...styleConfigFor(task.styleName),
        ...(task.staffRatings === undefined ? {} : { staffRatings: task.staffRatings }),
      };
  const strictness = isCohort ? task.strictness : style.strictness;
  const loanRateBps = isCohort ? task.loanRateBps : style.loanRateBps;
  const world = setupWorld(task.seed, task.plotId, style, strictness, loanRateBps);
  if (task.kind === 'style' && task.styleName === 'risk-priced') {
    send(world, { type: 'loans.set-band-rate', band: 'high', rateBps: 1000 });
    send(world, { type: 'loans.set-band-rate', band: 'medium', rateBps: 800 });
  }
  const state: RunState = { world, lastTransactionNumber: 0, loanRecords: new Map() };
  scanLedger(state);

  const initialYourMoney = getYourMoneyBalance(world);
  const horizonDays = isCohort ? COHORT_MAX_DAY : task.horizonDays;
  const hardFinalTick = endOfDayTick(horizonDays);
  const daily: BalanceDailyLine[] = [];
  const service = emptyService(world);
  const volume = emptyVolume();
  const netWorthByDay: Record<number, number> = {};
  const loanOutcomeCountsByDay: StyleRunResult['loanOutcomeCountsByDay'] = {};
  const settingChanges: SettingChange[] = [];
  const wagesByDay = new Map<number, number>();
  const transitFeesByDay = new Map<number, number>();
  const lastChangeDays = { strictness: -1_000, savingsRate: -1_000, loanRate: -1_000 };

  while (world.tick < hardFinalTick) {
    step(world);
    const postings = scanLedger(state);
    recordNewLoans(state);
    applyLoanPostings(state, postings);

    const time = worldTimeAtTick(world.tick);
    if (postings.wages !== 0) {
      wagesByDay.set(time.day, (wagesByDay.get(time.day) ?? 0) + postings.wages);
    }
    if (postings.transitFees !== 0) {
      transitFeesByDay.set(time.day, (transitFeesByDay.get(time.day) ?? 0) + postings.transitFees);
    }

    if (time.minuteOfDay === START_OF_DAY_MINUTES) {
      if (!isCohort) {
        adaptIfNeeded(state, task, daily, settingChanges, lastChangeDays);
      }
      orderCashIfNeeded(world, style);
      scanLedger(state);
    }

    if (time.minuteOfDay !== 0) continue;
    const completedDay = time.day - 1;
    if (completedDay < 1 || completedDay > horizonDays) continue;

    const line = makeDailyLine(
      world,
      completedDay,
      wagesByDay.get(completedDay) ?? 0,
      transitFeesByDay.get(completedDay) ?? 0,
    );
    daily.push(line);
    netWorthByDay[completedDay] = line.hudMoney;
    if (completedDay === 56 || completedDay === 112) {
      loanOutcomeCountsByDay[completedDay] = outcomeCounts([...state.loanRecords.values()]);
    }
    addYesterdayToService(world, service);
    if (isCohort && completedDay >= COHORT_FIRST_DAY && completedDay <= COHORT_LAST_DAY) {
      addYesterdayToVolume(world, volume);
    }

    if (
      isCohort &&
      completedDay >= COHORT_LAST_DAY &&
      cohortComplete([...state.loanRecords.values()], COHORT_FIRST_DAY, COHORT_LAST_DAY)
    ) {
      break;
    }
  }

  service.trustAtEnd = world.town.trust;
  const records = [...state.loanRecords.values()];
  if (isCohort) {
    return {
      kind: 'cohort',
      id: task.id,
      seed: task.seed,
      plotId: task.plotId,
      strictness: task.strictness,
      loanRateBps: task.loanRateBps,
      ticks: world.tick,
      completedDay: worldTimeAtTick(world.tick).day - 1,
      cohort: records.filter(
        (record) => record.approvedDay >= COHORT_FIRST_DAY && record.approvedDay <= COHORT_LAST_DAY,
      ),
      volume,
      daily,
    };
  }

  return {
    kind: 'style',
    id: task.id,
    seed: task.seed,
    plotId: task.plotId,
    styleName: task.styleName,
    horizonDays: task.horizonDays,
    ticks: world.tick,
    initialYourMoney,
    finalYourMoney: getYourMoneyBalance(world),
    netWorthByDay,
    daily,
    service,
    settingChanges,
    staffRatings: task.staffRatings,
    loanOutcomeCounts: outcomeCounts(records),
    loanOutcomeCountsByDay,
  };
}

parentPort?.on('message', (message: IncomingMessage) => {
  if (message.type !== 'run') return;
  post({ type: 'result', result: runTask(message.task) });
});
