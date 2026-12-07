import {
  ACCOUNT_IDS,
  createWorld,
  START_OF_DAY_MINUTES,
  step,
  worldTimeAtTick,
  type LoanApplication,
  type LoanRisk,
  type World,
} from '@reserve/sim';

import { orderCashIfNeeded } from './cashPolicy.ts';
import { buildPaceBank, send } from './paceBank.ts';
import {
  applyLoanBandRates,
  BASE_STYLES,
  endOfDayTick,
  operatingProfitForDailyLine,
  PLOTS,
  type EconomyPlotId,
  type StyleConfig,
} from './economyShared.ts';

// Evidence harness for docs/evidence/loan-size-by-means.md. Usage:
//   node scripts/loanSizeEvidence.ts <seedStart> <seedCount> [capHighPence]
// Prints one JSON line per run (both banded-strict styles x both plots).
// The same script produces BEFORE and AFTER figures: BEFORE runs happen on
// the harness-only commit, AFTER runs on the final sim. `requestedAmount`
// only exists after the sim change, so the ask falls back to `amount`.
const HORIZON_DAYS = 56;
const STYLES = ['banded-strict-2t', 'banded-strict-4t'] as const;

interface ApplicationRecord {
  creditworthiness: LoanRisk | 'walk-in';
  assessment: LoanRisk;
  requested: number;
  offered: number;
  result: LoanApplication['result'];
}

interface RunRecord {
  styleName: string;
  plotId: EconomyPlotId;
  seed: number;
  capHighPence: number;
  asks: ApplicationRecord[];
  bandStats: World['loanBandStats'];
  activeLoansDay56: number;
  operatingProfitDays15to56: number;
  operatingProfitPerDay15to56: number;
  firstPositiveDay: number | null;
  giveUpRate: number | null;
  arrived: number;
  gaveUp: number;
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

function setupWorld(seed: number, plotId: EconomyPlotId, style: StyleConfig): World {
  const world = createWorld({ seed, plotId });
  buildPaceBank(world, false, { tellerCount: style.tellerCount, completeLoanDesk: true });
  for (let index = 0; index < style.loanOfficerCount; index += 1) {
    send(world, { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' });
  }
  send(world, { type: 'service.set', service: 'current', enabled: true });
  send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
  if (world.savingsRateBps !== style.savingsRateBps) {
    send(world, { type: 'savings.set-rate', rateBps: style.savingsRateBps });
  }
  if (world.loanRatesBps.low !== style.loanRateBps) {
    send(world, { type: 'loans.set-rate', rateBps: style.loanRateBps });
  }
  if (style.loanBandRatesBps !== undefined) {
    applyLoanBandRates(world, style.loanBandRatesBps);
  }
  if (world.loanStrictness !== style.strictness) {
    send(world, { type: 'loans.set-strictness', strictness: style.strictness });
  }
  orderCashIfNeeded(world, style);
  return world;
}

function runTask(
  seed: number,
  plotId: EconomyPlotId,
  styleName: (typeof STYLES)[number],
  capHighPence: number,
): RunRecord {
  const style = BASE_STYLES[styleName];
  const world = setupWorld(seed, plotId, style);
  if (capHighPence > 0) {
    // loans.set-band-cap only exists after the sim change; the cast lets this
    // harness compile against the pre-cap sim used for the BEFORE figures.
    send(world, {
      type: 'loans.set-band-cap',
      band: 'high',
      capPence: capHighPence,
    } as never);
  }

  const finalTick = endOfDayTick(HORIZON_DAYS);
  const asks: ApplicationRecord[] = [];
  const seenApplications = new Set<string>();
  const dailyProfits = new Array<number>(HORIZON_DAYS + 1).fill(0);
  const wagesByDay = new Array<number>(HORIZON_DAYS + 1).fill(0);
  const transitFeesByDay = new Array<number>(HORIZON_DAYS + 1).fill(0);
  let arrived = 0;
  let gaveUp = 0;

  while (world.tick < finalTick) {
    const previousTransactionNumber = world.ledger.nextTransactionNumber;
    step(world);
    for (const application of world.loanApplications) {
      if (seenApplications.has(application.id)) continue;
      seenApplications.add(application.id);
      const borrower = world.borrowers.find((candidate) => candidate.id === application.borrowerId);
      asks.push({
        creditworthiness: borrower?.creditworthiness ?? 'walk-in',
        assessment: application.assessment,
        requested:
          (application as LoanApplication & { requestedAmount?: number }).requestedAmount ??
          application.amount,
        offered: application.amount,
        result: application.result,
      });
    }
    const time = worldTimeAtTick(world.tick);
    const expenses = expensesPostedThisStep(world, previousTransactionNumber);
    if (expenses.wages > 0 && time.day <= HORIZON_DAYS) {
      wagesByDay[time.day] = (wagesByDay[time.day] ?? 0) + expenses.wages;
    }
    if (expenses.transitFees > 0 && time.day <= HORIZON_DAYS) {
      transitFeesByDay[time.day] = (transitFeesByDay[time.day] ?? 0) + expenses.transitFees;
    }
    if (time.minuteOfDay === START_OF_DAY_MINUTES) orderCashIfNeeded(world, style);
    if (time.minuteOfDay !== 0) continue;
    const completedDay = time.day - 1;
    if (completedDay < 1 || completedDay > HORIZON_DAYS) continue;
    const customer = world.customerFiguresYesterday;
    const lending = world.lendingFiguresYesterday;
    arrived += customer.arrived;
    gaveUp += customer.gaveUp;
    dailyProfits[completedDay] = operatingProfitForDailyLine({
      day: completedDay,
      reserveInterest: customer.interestEarned,
      loanInterest: lending.interestReceived,
      fees: customer.feesCollected,
      interestPaid: customer.interestPaid,
      wages: wagesByDay[completedDay] ?? 0,
      transitFees: transitFeesByDay[completedDay] ?? 0,
      writtenOff: lending.amountWrittenOff,
      recovered: lending.recovered,
    });
  }

  let cumulative = 0;
  let firstPositiveDay: number | null = null;
  let windowTotal = 0;
  for (let day = 1; day <= HORIZON_DAYS; day += 1) {
    cumulative += dailyProfits[day] ?? 0;
    if (firstPositiveDay === null && cumulative > 0) firstPositiveDay = day;
    if (day >= 15) windowTotal += dailyProfits[day] ?? 0;
  }
  const windowDays = HORIZON_DAYS - 14;

  return {
    styleName,
    plotId,
    seed,
    capHighPence,
    asks,
    bandStats: JSON.parse(JSON.stringify(world.loanBandStats)) as World['loanBandStats'],
    activeLoansDay56: world.loans.length,
    operatingProfitDays15to56: windowTotal,
    operatingProfitPerDay15to56: windowTotal / windowDays,
    firstPositiveDay,
    giveUpRate: arrived === 0 ? null : gaveUp / arrived,
    arrived,
    gaveUp,
  };
}

const seedStart = Number(process.argv[2] ?? '1');
const seedCount = Number(process.argv[3] ?? '12');
const capHighPence = Number(process.argv[4] ?? '0');
for (let seed = seedStart; seed < seedStart + seedCount; seed += 1) {
  for (const styleName of STYLES) {
    for (const plotId of PLOTS) {
      console.log(JSON.stringify(runTask(seed, plotId, styleName, capHighPence)));
    }
  }
}
