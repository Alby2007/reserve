import {
  ACCOUNT_IDS,
  createWorld,
  formatMoney,
  getActiveBranch,
  getBranchVaultCashCapacity,
  getNetWorthBalance,
  getReservesBalance,
  getVaultCashBalance,
  getYourMoneyBalance,
  START_OF_DAY_MINUTES,
  step,
  toMoney,
  worldTimeAtTick,
  VAULT_CAPACITY_PER_SAFE_PENCE,
  type World,
} from '@reserve/sim';

import { orderCashIfNeeded } from './cashPolicy.ts';
import { endOfDayTick, PLOTS, BASE_STYLES, type EconomyPlotId } from './economyShared.ts';
import { buildPaceBank, send } from './paceBank.ts';

// Evidence harness for docs/evidence/standing-cash-rule.md: the balanced
// economy-harness player on a three-safe bank (the most reachable safes the
// pace-bank vault room holds), run with the standing cash rule off and on.
// Both runs keep the harness's own manual cash-order routine, so the rule is
// the only difference between paired runs.
const SEEDS = [1, 2, 3];
const HORIZON_DAYS = 56;
const RULE_MIN_PENCE = 4_000_000;
const RULE_MAX_PENCE = 12_000_000;
const EXTRA_SAFES = [
  { x: 8, y: 2 },
  { x: 9, y: 2 },
] as const;

interface RunResult {
  plotId: EconomyPlotId;
  seed: number;
  rule: boolean;
  lending: boolean;
  meanVaultCash: number;
  meanReserves: number;
  amountLent: number;
  loanInterest: number;
  writtenOff: number;
  reserveInterest: number;
  transitFees: number;
  shipments: number;
  policyCollects: number;
  policyOrders: number;
  netWorth: number;
  yourMoney: number;
}

function openBank(world: World, lending: boolean): void {
  const style = BASE_STYLES.balanced;
  buildPaceBank(world, false, { tellerCount: style.tellerCount, completeLoanDesk: true });
  for (const safe of EXTRA_SAFES) {
    send(world, {
      type: 'item.place',
      itemType: 'safe',
      ...safe,
      facing: 'north',
      branchId: 'branch-1',
    });
  }
  const capacity = getBranchVaultCashCapacity(getActiveBranch(world));
  if (capacity !== 3 * VAULT_CAPACITY_PER_SAFE_PENCE)
    throw new Error(`expected three safes, capacity ${capacity}`);
  for (let index = 0; index < style.loanOfficerCount; index += 1) {
    send(world, { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' });
  }
  send(world, { type: 'service.set', service: 'current', enabled: true });
  send(world, { type: 'service.set', service: 'personal-loans', enabled: lending });
  if (world.savingsRateBps !== style.savingsRateBps) {
    send(world, { type: 'savings.set-rate', rateBps: style.savingsRateBps });
  }
  if (world.loanRatesBps.low !== style.loanRateBps) {
    send(world, { type: 'loans.set-rate', rateBps: style.loanRateBps });
  }
  if (world.loanStrictness !== style.strictness) {
    send(world, { type: 'loans.set-strictness', strictness: style.strictness });
  }
}

function run(plotId: EconomyPlotId, seed: number, rule: boolean, lending: boolean): RunResult {
  const style = BASE_STYLES.balanced;
  const world = createWorld({ seed, plotId });
  openBank(world, lending);
  if (rule) {
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: RULE_MIN_PENCE,
      maxVaultPence: RULE_MAX_PENCE,
      branchId: 'branch-1',
    });
  }
  orderCashIfNeeded(world, style);
  const transitAtOpening = world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0;
  const finalTick = endOfDayTick(HORIZON_DAYS);
  let vaultTickSum = 0;
  let reservesTickSum = 0;
  let amountLent = 0;
  let loanInterest = 0;
  let writtenOff = 0;
  let ticks = 0;
  let reserveInterest = 0;
  let policyCollects = 0;
  let policyOrders = 0;
  while (world.tick < finalTick) {
    const events = step(world);
    for (const event of events) {
      if (event.type === 'cash.policy-collect' && event.amountPence > 0) policyCollects += 1;
      if (event.type === 'cash.policy-order' && event.orderedPence > 0) policyOrders += 1;
    }
    vaultTickSum += getVaultCashBalance(world, getActiveBranch(world));
    reservesTickSum += getReservesBalance(world);
    ticks += 1;
    const time = worldTimeAtTick(world.tick);
    if (time.minuteOfDay === START_OF_DAY_MINUTES) orderCashIfNeeded(world, style);
    if (time.minuteOfDay === 0 && time.day - 1 >= 1 && time.day - 1 <= HORIZON_DAYS) {
      reserveInterest += world.customerFiguresYesterday.interestEarned;
      amountLent += world.lendingFiguresYesterday.amountLent;
      loanInterest += world.lendingFiguresYesterday.interestReceived;
      writtenOff += world.lendingFiguresYesterday.amountWrittenOff;
    }
  }
  const transitFees = (world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0) - transitAtOpening;
  return {
    plotId,
    seed,
    rule,
    lending,
    meanVaultCash: Math.round(vaultTickSum / ticks),
    meanReserves: Math.round(reservesTickSum / ticks),
    amountLent,
    loanInterest,
    writtenOff,
    reserveInterest,
    transitFees,
    shipments: transitFees / 3_000,
    policyCollects,
    policyOrders,
    netWorth: getNetWorthBalance(world),
    yourMoney: getYourMoneyBalance(world),
  };
}

function money(value: number): string {
  return formatMoney(toMoney(Math.round(value)));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const results: RunResult[] = [];
for (const lending of [true, false]) {
  for (const plotId of PLOTS) {
    for (const seed of SEEDS) {
      for (const rule of [false, true]) {
        const result = run(plotId, seed, rule, lending);
        results.push(result);
        console.error(JSON.stringify(result));
      }
    }
  }
}

const lines: string[] = [];
for (const lending of [true, false]) {
  const group = results.filter((result) => result.lending === lending);
  lines.push(
    `### Personal loans ${lending ? 'on (balanced harness player)' : 'off (cash-management control)'}`,
  );
  lines.push('');
  lines.push(
    '| Plot | Seed | Rule | Mean vault cash | Mean reserves | Reserve interest | Transit fees | Shipments | Policy collects / orders | Amount lent | Loan interest | Written off | Net worth day 56 | Your money day 56 |',
  );
  lines.push(
    '| --- | ---: | --- | --- | --- | --- | --- | ---: | --- | --- | --- | --- | --- | --- |',
  );
  for (const result of group) {
    lines.push(
      `| ${result.plotId} | ${result.seed} | ${result.rule ? 'on' : 'off'} | ${money(result.meanVaultCash)} | ${money(result.meanReserves)} | ${money(result.reserveInterest)} | ${money(result.transitFees)} | ${result.shipments} | ${result.policyCollects} / ${result.policyOrders} | ${money(result.amountLent)} | ${money(result.loanInterest)} | ${money(result.writtenOff)} | ${money(result.netWorth)} | ${money(result.yourMoney)} |`,
    );
  }
  lines.push('');
  lines.push(
    '| Plot | Seed | Δ mean vault cash | Δ reserve interest | Δ transit fees | Δ interest − Δ fees | Δ amount lent | Δ net worth day 56 |',
  );
  lines.push('| --- | ---: | --- | --- | --- | --- | --- | --- |');
  const deltas: Record<string, number[]> = {
    vault: [],
    interest: [],
    fees: [],
    direct: [],
    lent: [],
    netWorth: [],
  };
  for (const off of group.filter((result) => !result.rule)) {
    const on = group.find(
      (result) => result.rule && result.plotId === off.plotId && result.seed === off.seed,
    );
    if (on === undefined) continue;
    const delta = {
      vault: on.meanVaultCash - off.meanVaultCash,
      interest: on.reserveInterest - off.reserveInterest,
      fees: on.transitFees - off.transitFees,
      direct: on.reserveInterest - off.reserveInterest - (on.transitFees - off.transitFees),
      lent: on.amountLent - off.amountLent,
      netWorth: on.netWorth - off.netWorth,
    };
    for (const key of Object.keys(delta) as Array<keyof typeof delta>)
      deltas[key]?.push(delta[key]);
    lines.push(
      `| ${off.plotId} | ${off.seed} | ${money(delta.vault)} | ${money(delta.interest)} | ${money(delta.fees)} | ${money(delta.direct)} | ${money(delta.lent)} | ${money(delta.netWorth)} |`,
    );
  }
  const med = (key: string): string => money(median(deltas[key] ?? []));
  lines.push(
    `| median | | ${med('vault')} | ${med('interest')} | ${med('fees')} | ${med('direct')} | ${med('lent')} | ${med('netWorth')} |`,
  );
  lines.push('');
}
console.log(lines.join('\n'));
