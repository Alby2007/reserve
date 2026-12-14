import {
  ACCOUNT_IDS,
  countInMarketResidents,
  createWorld,
  START_OF_DAY_MINUTES,
  step,
  worldTimeAtTick,
  type World,
} from '@reserve/sim';

import { orderCashIfNeeded } from './cashPolicy.ts';
import { buildPaceBank, send } from './paceBank.ts';
import {
  applyLoanBandRates,
  BASE_STYLES,
  endOfDayTick,
  MEASUREMENT_ONLY_STYLES,
  operatingProfitForDailyLine,
  PLOTS,
  type EconomyPlotId,
  type StyleConfig,
} from './economyShared.ts';

// Evidence harness for docs/evidence/return-cooling-off.md. Usage:
//   node scripts/returnCoolingOffEvidence.ts <seedStart> <seedCount>
// Prints one JSON line per run (4 banded-strict styles x both plots), each a
// single 168-day run carrying per-day series plus cooling-off samples and
// repeat-approval counts. Horizon summaries (112/168) are computed by the
// aggregator so one run serves every horizon. The same script produces BEFORE
// and AFTER figures: BEFORE runs happen on main, AFTER runs on this branch.
const HORIZON_DAYS = 168;
const STYLE_NAMES = [
  'banded-strict-2t',
  'banded-strict-4t',
  'banded-strict-2t-skilled',
  'banded-strict-4t-skilled',
] as const;
type HarnessStyleName = (typeof STYLE_NAMES)[number];

function styleFor(styleName: HarnessStyleName): StyleConfig {
  if (styleName === 'banded-strict-2t' || styleName === 'banded-strict-4t') {
    return BASE_STYLES[styleName];
  }
  const style = MEASUREMENT_ONLY_STYLES[styleName];
  if (style === undefined) throw new Error(`unknown style ${styleName}`);
  return style;
}

interface DayRecord {
  day: number;
  poolSize: number;
  inMarket: number;
  activeLoans: number;
  approved: number;
  applications: number;
  declinedReserves: number;
  operatingProfit: number;
  trust: number;
  condition: string;
  writtenOff: number;
  recovered: number;
  interestReceived: number;
  amountLent: number;
  served: number;
  gaveUp: number;
}

interface CoolingOffSample {
  day: number;
  days: number;
  repaidCount: number;
  personality: string;
}

interface RunRecord {
  styleName: string;
  plotId: EconomyPlotId;
  seed: number;
  days: DayRecord[];
  coolingOffSamples: CoolingOffSample[];
  repeatApprovals: number;
  totalPopulationApprovals: number;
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

function runTask(seed: number, plotId: EconomyPlotId, styleName: HarnessStyleName): RunRecord {
  const style = styleFor(styleName);
  const world = setupWorld(seed, plotId, style);

  const finalTick = endOfDayTick(HORIZON_DAYS);
  const days: DayRecord[] = [];
  const wagesByDay = new Array<number>(HORIZON_DAYS + 1).fill(0);
  const transitFeesByDay = new Array<number>(HORIZON_DAYS + 1).fill(0);

  // Per-midnight tracking of what the cooling-off rule actually applied and
  // of repeat borrowing: the repaid-outcome count per borrower is diffed each
  // midnight, and loans approved that day are classed as repeat when the
  // borrower already carries a repaid outcome.
  const repaidSeenByBorrower = new Map<string, number>();
  const coolingOffSamples: CoolingOffSample[] = [];
  let repeatApprovals = 0;
  let totalPopulationApprovals = 0;

  while (world.tick < finalTick) {
    const previousTransactionNumber = world.ledger.nextTransactionNumber;
    step(world);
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
    for (const borrower of world.town.residents) {
      const repaidCount = borrower.creditOutcomes.filter(
        (entry) => entry.outcome === 'repaid',
      ).length;
      const seen = repaidSeenByBorrower.get(borrower.id) ?? 0;
      if (repaidCount > seen && borrower.coolingUntilDay !== null) {
        coolingOffSamples.push({
          day: completedDay,
          days: borrower.coolingUntilDay - completedDay,
          repaidCount,
          personality: borrower.person.personality,
        });
      }
      repaidSeenByBorrower.set(borrower.id, repaidCount);
    }
    for (const loan of world.loans) {
      if (loan.approvedDay !== completedDay || loan.borrowerId === null) continue;
      totalPopulationApprovals += 1;
      const borrower = world.town.residents.find((candidate) => candidate.id === loan.borrowerId);
      if (borrower !== undefined && (repaidSeenByBorrower.get(borrower.id) ?? 0) > 0) {
        repeatApprovals += 1;
      }
    }
    days.push({
      day: completedDay,
      poolSize: world.town.residents.length,
      inMarket: countInMarketResidents(world),
      activeLoans: world.loans.length,
      approved: lending.approved,
      applications:
        lending.approved + lending.declinedRisk + lending.declinedReserves + lending.declinedTerms,
      declinedReserves: lending.declinedReserves,
      operatingProfit: operatingProfitForDailyLine({
        day: completedDay,
        reserveInterest: customer.interestEarned,
        loanInterest: lending.interestReceived,
        fees: customer.feesCollected,
        interestPaid: customer.interestPaid,
        wages: wagesByDay[completedDay] ?? 0,
        transitFees: transitFeesByDay[completedDay] ?? 0,
        writtenOff: lending.amountWrittenOff,
        recovered: lending.recovered,
      }),
      trust: world.town.trust,
      condition: world.localEconomy.condition,
      writtenOff: lending.amountWrittenOff,
      recovered: lending.recovered,
      interestReceived: lending.interestReceived,
      amountLent: lending.amountLent,
      served: customer.served,
      gaveUp: customer.gaveUp + world.loanFiguresYesterday.gaveUp,
    });
  }

  return {
    styleName,
    plotId,
    seed,
    days,
    coolingOffSamples,
    repeatApprovals,
    totalPopulationApprovals,
  };
}

const seedStart = Number(process.argv[2] ?? '1');
const seedCount = Number(process.argv[3] ?? '12');
for (let seed = seedStart; seed < seedStart + seedCount; seed += 1) {
  for (const styleName of STYLE_NAMES) {
    for (const plotId of PLOTS) {
      console.log(JSON.stringify(runTask(seed, plotId, styleName)));
    }
  }
}
