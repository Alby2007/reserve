import { parentPort } from 'node:worker_threads';

import {
  ACCOUNT_IDS,
  createWorld,
  getNetWorthBalance,
  getYourMoneyBalance,
  isBankTrading,
  START_OF_DAY_MINUTES,
  step,
  worldTimeAtTick,
  type World,
} from '@reserve/sim';

import { orderCashIfNeeded } from './cashPolicy.ts';
import { buildPaceBank, send } from './paceBank.ts';
import {
  applyLoanBandRates,
  endOfDayTick,
  GROWTH_COSTS,
  HORIZON_DAYS,
  SAMPLE_DAYS,
  operatingProfitForDailyLine,
  type EconomyRunResult,
  type EconomyServiceSummary,
  type EconomyTask,
} from './economyShared.ts';

type WorkerMessage = { type: 'result'; result: EconomyRunResult };
type IncomingMessage = { type: 'run'; task: EconomyTask };

function post(message: WorkerMessage): void {
  parentPort?.postMessage(message);
}

function transactionNumber(id: string): number {
  return Number(id.slice('tx-'.length));
}

function expensesPostedThisStep(
  world: World,
  previousTransactionNumber: number,
): { wages: number; transitFees: number } {
  let wages = 0;
  let transitFees = 0;
  for (let index = world.ledger.transactions.length - 1; index >= 0; index -= 1) {
    const transaction = world.ledger.transactions[index];
    if (
      transaction === undefined ||
      transactionNumber(transaction.id) < previousTransactionNumber
    ) {
      break;
    }
    for (const entry of transaction.entries) {
      if (entry.accountId === ACCOUNT_IDS.wages) wages += entry.amount;
      if (entry.accountId === ACCOUNT_IDS.transitFees) transitFees += entry.amount;
    }
  }
  return { wages, transitFees };
}

function noteCompletedDay(
  world: World,
  completedDay: number,
  operatingProfit: number,
  samples: { yourMoneyByDay: Record<number, number>; netWorthByDay: Record<number, number> },
  affordabilityDays: EconomyRunResult['affordabilityDays'],
): { negative: boolean; trading: boolean } {
  const yourMoney = getYourMoneyBalance(world);
  if ((SAMPLE_DAYS as readonly number[]).includes(completedDay)) {
    samples.yourMoneyByDay[completedDay] = yourMoney;
    samples.netWorthByDay[completedDay] = getNetWorthBalance(world);
  }
  for (const stepName of Object.keys(GROWTH_COSTS) as Array<keyof typeof GROWTH_COSTS>) {
    if (affordabilityDays[stepName] === null && operatingProfit >= GROWTH_COSTS[stepName]) {
      affordabilityDays[stepName] = completedDay;
    }
  }
  return { negative: yourMoney < 0, trading: isBankTrading(world) };
}

function runTask(task: EconomyTask): EconomyRunResult {
  const world = createWorld({ seed: task.seed, plotId: task.plotId });
  const staffRatings = task.style.staffRatings;
  buildPaceBank(world, false, {
    tellerCount: task.style.tellerCount,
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
  for (let index = 0; index < task.style.loanOfficerCount; index += 1) {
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
  if (world.savingsRateBps !== task.style.savingsRateBps) {
    send(world, { type: 'savings.set-rate', rateBps: task.style.savingsRateBps });
  }
  if (world.loanRatesBps.low !== task.style.loanRateBps) {
    send(world, { type: 'loans.set-rate', rateBps: task.style.loanRateBps });
  }
  if (task.style.loanBandRatesBps !== undefined) {
    applyLoanBandRates(world, task.style.loanBandRatesBps);
  }
  if (world.loanStrictness !== task.style.strictness) {
    send(world, { type: 'loans.set-strictness', strictness: task.style.strictness });
  }
  orderCashIfNeeded(world, task.style);

  const horizonDays = task.horizonDays ?? HORIZON_DAYS;
  const initialYourMoney = getYourMoneyBalance(world);
  const initialNetWorth = getNetWorthBalance(world);
  const finalTick = endOfDayTick(horizonDays);
  const yourMoneyByDay: Record<number, number> = {};
  const netWorthByDay: Record<number, number> = {};
  const affordabilityDays: EconomyRunResult['affordabilityDays'] = {
    thirdCounter: null,
    secondLoanDesk: null,
    secondSafe: null,
  };
  const daily: EconomyRunResult['daily'] = [];
  const service: EconomyServiceSummary = {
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
  const wagesByDay = new Array<number>(horizonDays + 1).fill(0);
  const transitFeesByDay = new Array<number>(horizonDays + 1).fill(0);
  let cumulativeOperatingProfit = 0;
  let firstUnpaidDay: number | null = null;
  let firstNegativeYourMoneyDay: number | null = null;
  let firstNotTradingDay: number | null = null;

  while (world.tick < finalTick) {
    const previousTransactionNumber = world.ledger.nextTransactionNumber;
    const events = step(world);
    const time = worldTimeAtTick(world.tick);
    const expenses = expensesPostedThisStep(world, previousTransactionNumber);
    if (expenses.wages > 0 && time.day <= horizonDays) {
      wagesByDay[time.day] = (wagesByDay[time.day] ?? 0) + expenses.wages;
    }
    if (expenses.transitFees > 0 && time.day <= horizonDays) {
      transitFeesByDay[time.day] = (transitFeesByDay[time.day] ?? 0) + expenses.transitFees;
    }
    for (const event of events) {
      if (event.type === 'staff.unpaid' && firstUnpaidDay === null) firstUnpaidDay = time.day;
    }

    if (time.minuteOfDay === START_OF_DAY_MINUTES) orderCashIfNeeded(world, task.style);

    if (time.minuteOfDay !== 0) continue;
    const completedDay = time.day - 1;
    if (completedDay < 1 || completedDay > horizonDays) continue;

    const customer = world.customerFiguresYesterday;
    const loanQueue = world.loanFiguresYesterday;
    const lending = world.lendingFiguresYesterday;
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
    const dailyLine = {
      day: completedDay,
      reserveInterest: customer.interestEarned,
      loanInterest: lending.interestReceived,
      fees: customer.feesCollected,
      interestPaid: customer.interestPaid,
      wages: wagesByDay[completedDay] ?? 0,
      transitFees: transitFeesByDay[completedDay] ?? 0,
      writtenOff: lending.amountWrittenOff,
      recovered: lending.recovered,
    };
    daily.push(dailyLine);
    cumulativeOperatingProfit += operatingProfitForDailyLine(dailyLine);

    const endState = noteCompletedDay(
      world,
      completedDay,
      cumulativeOperatingProfit,
      { yourMoneyByDay, netWorthByDay },
      affordabilityDays,
    );
    if (firstNegativeYourMoneyDay === null && endState.negative) {
      firstNegativeYourMoneyDay = completedDay;
    }
    if (firstNotTradingDay === null && !endState.trading) {
      firstNotTradingDay = completedDay;
    }
  }

  service.trustAtEnd = world.town.trust;
  const finalYourMoney = getYourMoneyBalance(world);
  const finalNetWorth = getNetWorthBalance(world);
  return {
    id: task.id,
    seed: task.seed,
    plotId: task.plotId,
    styleName: task.styleName,
    sensitivity: task.sensitivity,
    ticks: world.tick,
    yourMoneyByDay,
    netWorthByDay,
    finalYourMoney,
    initialYourMoney,
    finalNetWorth,
    initialNetWorth,
    endInsolvent: finalYourMoney < 0,
    firstNegativeYourMoneyDay,
    firstUnpaidDay,
    firstNotTradingDay,
    affordabilityDays,
    daily,
    service,
  };
}

parentPort?.on('message', (message: IncomingMessage) => {
  if (message.type !== 'run') return;
  post({ type: 'result', result: runTask(message.task) });
});
