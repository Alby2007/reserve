import {
  ACCOUNT_IDS,
  createWorld,
  formatMoney,
  getActiveBranch,
  getBranchVaultCashCapacity,
  getReservesBalance,
  getVaultCashBalance,
  START_OF_DAY_MINUTES,
  step,
  toMoney,
  worldTimeAtTick,
  VAULT_CAPACITY_PER_SAFE_PENCE,
  type World,
} from '@reserve/sim';

import { orderCashIfNeeded } from './cashPolicy.ts';
import { endOfDayTick, BASE_STYLES } from './economyShared.ts';
import { buildPaceBank, send } from './paceBank.ts';

const SEEDS = [1, 2, 3];
const TELLER_COUNTS = [1, 2, 3];
const HORIZON_DAYS = 21;
const RULE_MIN_PENCE = 800_000;
const RULE_MAX_PENCE = 2_000_000;
const EXTRA_SAFES = [
  { x: 8, y: 2 },
  { x: 9, y: 2 },
] as const;

interface MatrixResult {
  version: string;
  seed: number;
  staffedCounters: number;
  zeroVaultMornings: number;
  shipments: number;
  transitFees: number;
  refusedWithdrawals: number;
  meanVaultCash: number;
  meanReserves: number;
}

function openBank(world: World, staffedCounters: number): void {
  buildPaceBank(world, true, { tellerCount: staffedCounters, completeLoanDesk: false });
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
  if (capacity !== 3 * VAULT_CAPACITY_PER_SAFE_PENCE) {
    throw new Error(`expected three safes, capacity ${capacity}`);
  }
  send(world, { type: 'service.set', service: 'current', enabled: true });
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: RULE_MIN_PENCE,
    maxVaultPence: RULE_MAX_PENCE,
    branchId: 'branch-1',
  });
}

function run(version: string, seed: number, staffedCounters: number): MatrixResult {
  const style = BASE_STYLES.balanced;
  const world = createWorld({ seed, plotId: 'high-street' });
  openBank(world, staffedCounters);
  orderCashIfNeeded(world, style);
  const transitAtOpening = world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0;
  const finalTick = endOfDayTick(HORIZON_DAYS);
  const zeroVaultDays = new Set<number>();
  let refusedWithdrawals = 0;
  let vaultTickSum = 0;
  let reservesTickSum = 0;
  let ticks = 0;
  while (world.tick < finalTick) {
    step(world);
    const branch = getActiveBranch(world);
    const time = worldTimeAtTick(world.tick);
    const vaultCash = getVaultCashBalance(world, branch);
    if (
      vaultCash === 0 &&
      time.day > 1 &&
      time.minuteOfDay >= START_OF_DAY_MINUTES + 30 &&
      time.minuteOfDay < START_OF_DAY_MINUTES + 120
    ) {
      zeroVaultDays.add(time.day);
    }
    if (time.minuteOfDay === 0 && time.day - 1 >= 1 && time.day - 1 <= HORIZON_DAYS) {
      refusedWithdrawals += world.customerFiguresYesterday.withdrawalsRefused;
    }
    if (time.minuteOfDay === START_OF_DAY_MINUTES) orderCashIfNeeded(world, style);
    vaultTickSum += vaultCash;
    reservesTickSum += getReservesBalance(world);
    ticks += 1;
  }
  const transitFees = (world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0) - transitAtOpening;
  return {
    version,
    seed,
    staffedCounters,
    zeroVaultMornings: zeroVaultDays.size,
    shipments: transitFees / 3_000,
    transitFees,
    refusedWithdrawals,
    meanVaultCash: Math.round(vaultTickSum / ticks),
    meanReserves: Math.round(reservesTickSum / ticks),
  };
}

const version = process.argv[2] ?? 'current';
const results: MatrixResult[] = [];
for (const staffedCounters of TELLER_COUNTS) {
  for (const seed of SEEDS) {
    const result = run(version, seed, staffedCounters);
    results.push(result);
    console.error(JSON.stringify(result));
  }
}

console.log(
  '| Version | Staffed counters | Seeds | Zero-vault mornings | Shipments | Transit fees | Refused withdrawals | Mean vault cash |',
);
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const staffedCounters of TELLER_COUNTS) {
  const group = results.filter((result) => result.staffedCounters === staffedCounters);
  const sum = (key: keyof MatrixResult): number =>
    group.reduce((total, result) => total + Number(result[key]), 0);
  console.log(
    `| ${version} | ${staffedCounters} | ${group.length} | ${sum('zeroVaultMornings')} | ${sum('shipments')} | ${formatMoney(toMoney(sum('transitFees')))} | ${sum('refusedWithdrawals')} | ${formatMoney(toMoney(Math.round(sum('meanVaultCash') / group.length)))} |`,
  );
}
