import {
  applyCommand,
  createWorld,
  step,
  worldTimeAtTick,
  type Command,
  type CommandLogEntry,
  type StaffMember,
  type World,
  type WorldConfig,
} from '@reserve/sim';
import { workingBankCommands } from './m5BehaviorRecord.ts';

const DAY_TICKS = 1_440;
const SNAPSHOT_INTERVAL_TICKS = 60;

interface CashScenario {
  name: string;
  config: WorldConfig;
  ticks: number;
  commandLog: CommandLogEntry[];
}

interface StaffCashRecord {
  id: string;
  role: StaffMember['role'];
  status: StaffMember['status'];
  paidDay: number | null;
  fired: boolean;
}

export interface CashSnapshot {
  tick: number;
  day: number;
  minuteOfDay: number;
  cause: 'interval' | 'command';
  commandIndex: number | null;
  ledgerBalances: Record<string, number>;
  pendingCashOrderPence: number;
  savingsAccountCount: number;
  customerFiguresToday: Record<string, number>;
  customerFiguresYesterday: Record<string, number>;
  staff: StaffCashRecord[];
}

interface CashCommandResult {
  index: number;
  tick: number;
  commandType: string;
  outcome: 'accepted' | 'rejected';
  reason: string | null;
}

export interface CashScenarioRecord {
  name: string;
  seed: number;
  ticks: number;
  snapshotIntervalTicks: number;
  commandResults: CashCommandResult[];
  snapshots: CashSnapshot[];
}

export interface CashBehaviorRecordFile {
  format: 'reserve-m5-cash-behaviour-record-v1';
  scenarios: CashScenarioRecord[];
}

function withTicks(tick: number, commands: readonly Command[]): CommandLogEntry[] {
  return commands.map((command) => ({ tick, command }));
}

function openingBankLog(tellers = 1): CommandLogEntry[] {
  const commands = workingBankCommands();
  for (let index = 0; index < tellers; index += 1)
    commands.push({ type: 'staff.hire', role: 'teller' });
  return withTicks(0, commands);
}

function repeated(tick: number, count: number, command: Command): CommandLogEntry[] {
  return Array.from({ length: count }, (_, index) => ({ tick: tick + index, command }));
}

function ordersLog(): CommandLogEntry[] {
  return [
    ...withTicks(0, workingBankCommands()),
    ...withTicks(10, [{ type: 'cash.order', amount: 3_000_000 }]),
    ...withTicks(20, [{ type: 'cash.order', amount: 5_000_000 }]),
    ...withTicks(30, [{ type: 'cash.order', amount: 0 }]),
    ...withTicks(40, [{ type: 'cash.order', amount: 8_000_000 }]),
    ...withTicks(100, [{ type: 'debug.spend', amount: 4_100_000 }]),
    ...withTicks(1500, [{ type: 'cash.order', amount: 5_000_000 }]),
    ...withTicks(1510, [{ type: 'debug.spend', amount: 1_000_000 }]),
  ];
}

function cashUseLog(): CommandLogEntry[] {
  const log: CommandLogEntry[] = [
    ...openingBankLog(1),
    ...withTicks(0, [
      { type: 'savings.set-rate', rateBps: 500 },
      { type: 'loans.set-rate', rateBps: 2000 },
    ]),
    ...withTicks(20, [{ type: 'cash.order', amount: 3_000_000 }]),
    ...withTicks(1499, [{ type: 'savings.set-rate', rateBps: 0 }]),
    // Drain liquid cash so later withdrawals and wages cannot be paid.
    ...repeated(1500, 52, { type: 'debug.spend', amount: 100_000 }),
    ...repeated(1552, 2_900, { type: 'debug.spend', amount: 10_000 }),
    // This build happens just after reserves are empty and must use vault cash.
    ...withTicks(1550, [{ type: 'build.foundation', x: 22, y: 1, width: 3, height: 3 }]),
    ...withTicks(1551, [{ type: 'staff.hire', role: 'teller' }]),
    // By this point both reserves and the vault are short, so this build is rejected.
    ...withTicks(2500, [
      { type: 'build.foundation', x: 26, y: 1, width: 3, height: 3 },
      { type: 'staff.hire', role: 'teller' },
    ]),
  ];
  return log.sort((first, second) => first.tick - second.tick);
}

function orderSpaceLog(): CommandLogEntry[] {
  return [
    ...withTicks(0, workingBankCommands()),
    ...withTicks(10, [{ type: 'cash.order', amount: 19_000_000 }]),
    ...withTicks(1500, [{ type: 'cash.order', amount: 15_000_000 }]),
  ];
}

function excessLog(): CommandLogEntry[] {
  return [
    ...withTicks(0, workingBankCommands()),
    ...withTicks(10, [{ type: 'cash.order', amount: 9_000_000 }]),
    ...withTicks(1500, [{ type: 'item.remove', x: 11, y: 2 }]),
    ...withTicks(1510, [{ type: 'build.demolish', x: 9, y: 1, width: 4, height: 7 }]),
  ];
}

export const CASH_BEHAVIOR_SCENARIOS: readonly CashScenario[] = [
  {
    name: 'cash-orders-and-deliveries',
    config: { seed: 8101, startingCash: 20_000_000 },
    ticks: 3 * DAY_TICKS,
    commandLog: ordersLog(),
  },
  {
    name: 'cash-payments-and-refusals',
    config: { seed: 8203, startingCash: 12_000_000 },
    ticks: 4 * DAY_TICKS,
    commandLog: cashUseLog(),
  },
  {
    name: 'cash-order-cut-short-by-vault-space',
    config: { seed: 8311, startingCash: 80_000_000 },
    ticks: 2 * DAY_TICKS + 60,
    commandLog: orderSpaceLog(),
  },
  {
    name: 'excess-cash-returned',
    config: { seed: 8309, startingCash: 20_000_000 },
    ticks: 2 * DAY_TICKS,
    commandLog: excessLog(),
  },
];

function legacyCashLedgerBalances(world: World): Record<string, number> {
  const balances: Record<string, number> = {};
  let cash = 0;
  for (const [accountId, balance] of Object.entries(world.ledger.balances)) {
    if (accountId.startsWith('cash-')) cash += balance;
    else balances[accountId] = balance;
  }
  balances['cash'] = cash;
  return balances;
}

function sortedNumbers(values: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(values).sort(([a], [b]) => a.localeCompare(b)));
}

function figures(values: object): Record<string, number> {
  return sortedNumbers({ ...values } as Record<string, number>);
}

function snapshot(
  world: World,
  cause: CashSnapshot['cause'],
  commandIndex: number | null,
): CashSnapshot {
  const time = worldTimeAtTick(world.tick);
  return {
    tick: world.tick,
    day: time.day,
    minuteOfDay: time.minuteOfDay,
    cause,
    commandIndex,
    ledgerBalances: sortedNumbers(legacyCashLedgerBalances(world)),
    pendingCashOrderPence: world.branches[0].pendingCashOrderPence,
    savingsAccountCount: world.savingsAccounts.length,
    customerFiguresToday: figures(world.customerFiguresToday),
    customerFiguresYesterday: figures(world.customerFiguresYesterday),
    staff: world.branches[0].staff.map((member) => ({
      id: member.id,
      role: member.role,
      status: member.status,
      paidDay: member.paidDay,
      fired: member.fired,
    })),
  };
}

export function runCashBehaviorScenario(scenario: CashScenario): CashScenarioRecord {
  const world = createWorld(scenario.config);
  const snapshots: CashSnapshot[] = [];
  const commandResults: CashCommandResult[] = [];
  let commandIndex = 0;
  for (let stepIndex = 0; stepIndex <= scenario.ticks; stepIndex += 1) {
    while (scenario.commandLog[commandIndex]?.tick === world.tick) {
      const entry = scenario.commandLog[commandIndex]!;
      const events = applyCommand(world, entry.command);
      const rejection = events.find((event) => event.type === 'command.rejected');
      commandResults.push({
        index: commandIndex,
        tick: entry.tick,
        commandType: entry.command.type,
        outcome: rejection === undefined ? 'accepted' : 'rejected',
        reason: rejection && 'reason' in rejection ? rejection.reason : null,
      });
      snapshots.push(snapshot(world, 'command', commandIndex));
      commandIndex += 1;
    }
    if (world.tick % SNAPSHOT_INTERVAL_TICKS === 0)
      snapshots.push(snapshot(world, 'interval', null));
    if (stepIndex < scenario.ticks) step(world);
  }
  if (commandIndex < scenario.commandLog.length)
    throw new Error(`${scenario.name}: commands after horizon`);
  return {
    name: scenario.name,
    seed: scenario.config.seed,
    ticks: scenario.ticks,
    snapshotIntervalTicks: SNAPSHOT_INTERVAL_TICKS,
    commandResults,
    snapshots,
  };
}

export function runCashBehaviorRecord(): CashBehaviorRecordFile {
  return {
    format: 'reserve-m5-cash-behaviour-record-v1',
    scenarios: CASH_BEHAVIOR_SCENARIOS.map(runCashBehaviorScenario),
  };
}
