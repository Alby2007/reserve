import {
  applyCommand,
  createWorld,
  step,
  worldTimeAtTick,
  type Command,
  type CommandLogEntry,
  type Customer,
  type CustomerDailyFigures,
  type LendingDailyFigures,
  type LoanDailyFigures,
  type StaffMember,
  type World,
  type WorldConfig,
} from '@reserve/sim';

const DAY_TICKS = 1_440;
const SNAPSHOT_INTERVAL_TICKS = 480;

interface BehaviorScenario {
  name: string;
  config: WorldConfig;
  ticks: number;
  commandLog: CommandLogEntry[];
}

interface FiguresRecord {
  [key: string]: number;
}

interface StaffRecord {
  id: string;
  role: StaffMember['role'];
  x: number;
  y: number;
  status: StaffMember['status'];
  counterId: string | null;
  paidDay: number | null;
  leavingSinceTick: number | null;
  fired: boolean;
}

interface CustomerRecord {
  id: string;
  x: number;
  y: number;
  status: Customer['status'];
  counterId: string | null;
  arrivedTick: number;
  queueOrdinal: number | null;
  waitedTicks: number;
  patienceRemainingTicks: number;
  serviceStartedTick: number | null;
  serviceDurationTicks: number | null;
  served: boolean;
  visitType: Customer['visitType'];
  accountId: string | null;
  transactionType: Customer['transactionType'];
  transactionAmount: number;
  leavingSinceTick: number | null;
  unstaffedSinceTick: number | null;
  queueRouteFailedSinceTick: number | null;
}

interface SnapshotRecord {
  tick: number;
  day: number;
  minuteOfDay: number;
  ledgerBalances: Record<string, number>;
  savingsAccounts: World['savingsAccounts'];
  loans: World['loans'];
  loanApplicationCount: number;
  customerFiguresToday: FiguresRecord;
  customerFiguresYesterday: FiguresRecord;
  loanFiguresToday: FiguresRecord;
  loanFiguresYesterday: FiguresRecord;
  lendingFiguresToday: FiguresRecord;
  lendingFiguresYesterday: FiguresRecord;
  staff: StaffRecord[];
  customers: CustomerRecord[];
}

interface CommandResultRecord {
  index: number;
  tick: number;
  commandType: string;
  outcome: 'accepted' | 'rejected';
  reason: string | null;
}

interface ScenarioRecord {
  name: string;
  seed: number;
  ticks: number;
  snapshotIntervalTicks: number;
  commandResults: CommandResultRecord[];
  snapshots: SnapshotRecord[];
}

export interface BehaviorRecordFile {
  format: 'reserve-m5-behaviour-record-v1';
  scenarios: ScenarioRecord[];
}

export function workingBankCommands(): Command[] {
  // Overlapping foundations form shared walls: hall x1-9, vault x9-12, office x12-19.
  return [
    { type: 'build.foundation', x: 1, y: 1, width: 9, height: 7 },
    { type: 'build.foundation', x: 9, y: 1, width: 4, height: 7 },
    { type: 'build.foundation', x: 12, y: 1, width: 8, height: 7 },
    { type: 'build.door', x: 4, y: 7 },
    { type: 'build.vault-door', x: 9, y: 3 },
    { type: 'build.door', x: 15, y: 7 },
    { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 2, y: 3, facing: 'east' },
    { type: 'item.place', itemType: 'teller-counter', x: 6, y: 3, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 5, y: 3, facing: 'east' },
    { type: 'item.place', itemType: 'safe', x: 11, y: 2, facing: 'north' },
    { type: 'item.place', itemType: 'safe', x: 11, y: 4, facing: 'north' },
    { type: 'item.place', itemType: 'desk', x: 14, y: 3, facing: 'north' },
    { type: 'item.place', itemType: 'chair', x: 14, y: 2, facing: 'north' },
    { type: 'item.place', itemType: 'chair', x: 14, y: 4, facing: 'north' },
    { type: 'item.place', itemType: 'desk', x: 17, y: 3, facing: 'north' },
    { type: 'item.place', itemType: 'chair', x: 17, y: 2, facing: 'north' },
    { type: 'item.place', itemType: 'chair', x: 17, y: 4, facing: 'north' },
    { type: 'item.place', itemType: 'filing-cabinet', x: 18, y: 2, facing: 'north' },
    { type: 'item.place', itemType: 'filing-cabinet', x: 13, y: 2, facing: 'north' },
    { type: 'room.assign', x: 4, y: 3, roomType: 'banking-hall' },
    { type: 'room.assign', x: 11, y: 3, roomType: 'vault' },
    { type: 'room.assign', x: 15, y: 5, roomType: 'office' },
  ];
}

function withTicks(tick: number, commands: readonly Command[]): CommandLogEntry[] {
  return commands.map((command) => ({ tick, command }));
}

function openingBankLog(tellers: number, loanOfficers: number): CommandLogEntry[] {
  const commands = workingBankCommands();
  for (let index = 0; index < tellers; index += 1) {
    commands.push({ type: 'staff.hire', role: 'teller' });
  }
  for (let index = 0; index < loanOfficers; index += 1) {
    commands.push({ type: 'staff.hire', role: 'loan-officer' });
  }
  return withTicks(0, commands);
}

function savingsOnlyLog(): CommandLogEntry[] {
  return [
    ...openingBankLog(2, 0),
    ...withTicks(0, [
      { type: 'savings.set-rate', rateBps: 300 },
      // Make loan visits rare; this scenario is exercising savings behaviour.
      { type: 'loans.set-rate', rateBps: 2000 },
    ]),
    ...withTicks(1_500, [{ type: 'savings.set-account-limit', limit: 120 }]),
    ...withTicks(5_820, [{ type: 'savings.set-rate', rateBps: 100 }]),
    ...withTicks(10_100, [{ type: 'cash.order', amount: 6_000_000 }]),
    ...withTicks(13_020, [
      { type: 'savings.set-rate', rateBps: 250 },
      { type: 'savings.set-account-limit', limit: null },
    ]),
    ...withTicks(18_720, [{ type: 'cash.order', amount: 2_000_000 }]),
  ];
}

function lendingLog(): CommandLogEntry[] {
  return [
    ...openingBankLog(2, 2),
    ...withTicks(0, [
      { type: 'savings.set-rate', rateBps: 200 },
      { type: 'loans.set-rate', rateBps: 300 },
      { type: 'loans.set-strictness', strictness: 'loose' },
      { type: 'loans.set-minimum-reserve', amount: 500_000 },
    ]),
    ...withTicks(8_700, [{ type: 'loans.set-strictness', strictness: 'normal' }]),
    ...withTicks(17_340, [{ type: 'loans.set-rate', rateBps: 525 }]),
    ...withTicks(25_980, [{ type: 'loans.set-strictness', strictness: 'loose' }]),
    ...withTicks(34_620, [{ type: 'loans.set-minimum-reserve', amount: 2_000_000 }]),
  ];
}

function buildingAndStaffLog(): CommandLogEntry[] {
  return [
    ...openingBankLog(2, 2),
    // Day 1 late morning: hire cover, remove one working counter and chair, then
    // build a replacement counter while the bank is open.
    ...withTicks(240, [{ type: 'staff.hire', role: 'teller' }]),
    ...withTicks(270, [
      { type: 'item.remove', x: 6, y: 3 },
      { type: 'item.remove', x: 5, y: 3 },
    ]),
    ...withTicks(300, [
      { type: 'item.place', itemType: 'teller-counter', x: 7, y: 5, facing: 'east' },
      { type: 'item.place', itemType: 'chair', x: 6, y: 5, facing: 'east' },
    ]),
    // Day 1 afternoon: fire one original teller and the extra teller.
    ...withTicks(390, [{ type: 'staff.fire', staffId: 'staff-2' }]),
    ...withTicks(430, [{ type: 'staff.fire', staffId: 'staff-5' }]),
    // Day 2 opening hours: extend the office, move a filing cabinet, remove the
    // temporary counter, and alter zoning while customers and staff are active.
    ...withTicks(1_560, [
      { type: 'build.foundation', x: 20, y: 1, width: 4, height: 7 },
      { type: 'build.door', x: 19, y: 5 },
    ]),
    ...withTicks(1_620, [
      { type: 'item.place', itemType: 'filing-cabinet', x: 21, y: 2, facing: 'north' },
      { type: 'item.remove', x: 18, y: 2 },
    ]),
    ...withTicks(1_680, [
      { type: 'item.remove', x: 7, y: 5 },
      { type: 'item.remove', x: 6, y: 5 },
    ]),
    ...withTicks(1_740, [
      { type: 'room.assign', x: 21, y: 3, roomType: 'office' },
      { type: 'room.clear', x: 15, y: 5 },
    ]),
    // Day 3 opening hours: demolish the extension edge, rebuild part of it and
    // re-zone the office before the day ends.
    ...withTicks(3_060, [{ type: 'build.demolish', x: 20, y: 1, width: 4, height: 7 }]),
    ...withTicks(3_120, [
      { type: 'build.foundation', x: 20, y: 1, width: 3, height: 5 },
      { type: 'room.assign', x: 15, y: 5, roomType: 'office' },
    ]),
    ...withTicks(3_180, [{ type: 'staff.hire', role: 'loan-officer' }]),
    ...withTicks(3_260, [{ type: 'staff.fire', staffId: 'staff-4' }]),
  ];
}

export const BEHAVIOR_SCENARIOS: readonly BehaviorScenario[] = [
  {
    name: 'savings-only',
    config: { seed: 5_101, startingCash: 30_000_000 },
    ticks: 21 * DAY_TICKS,
    commandLog: savingsOnlyLog(),
  },
  {
    name: 'lending-defaults-and-repayments',
    config: { seed: 6_207, startingCash: 80_000_000 },
    ticks: 45 * DAY_TICKS,
    commandLog: lendingLog(),
  },
  {
    name: 'building-and-staff-during-opening-hours',
    config: { seed: 7_309, startingCash: 30_000_000 },
    ticks: 14 * DAY_TICKS,
    commandLog: buildingAndStaffLog(),
  },
];

function numberFromId(id: string): number {
  return Number(id.split('-')[1] ?? 0);
}

function byId<T extends { id: string }>(first: T, second: T): number {
  return numberFromId(first.id) - numberFromId(second.id);
}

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
  const result: Record<string, number> = {};
  for (const key of Object.keys(values).sort()) {
    result[key] = values[key] ?? 0;
  }
  return result;
}

function figuresRecord(
  figures: CustomerDailyFigures | LoanDailyFigures | LendingDailyFigures,
): FiguresRecord {
  return sortedNumbers({ ...figures });
}

function staffRecord(member: StaffMember): StaffRecord {
  return {
    id: member.id,
    role: member.role,
    x: member.x,
    y: member.y,
    status: member.status,
    counterId: member.counterId,
    paidDay: member.paidDay,
    leavingSinceTick: member.leavingSinceTick,
    fired: member.fired,
  };
}

function customerRecord(customer: Customer): CustomerRecord {
  return {
    id: customer.id,
    x: customer.x,
    y: customer.y,
    status: customer.status,
    counterId: customer.counterId,
    arrivedTick: customer.arrivedTick,
    queueOrdinal: customer.queueOrdinal,
    waitedTicks: customer.waitedTicks,
    patienceRemainingTicks: customer.patienceRemainingTicks,
    serviceStartedTick: customer.serviceStartedTick,
    serviceDurationTicks: customer.serviceDurationTicks,
    served: customer.served,
    visitType: customer.visitType,
    accountId: customer.accountId,
    transactionType: customer.transactionType,
    transactionAmount: customer.transactionAmount,
    leavingSinceTick: customer.leavingSinceTick,
    unstaffedSinceTick: customer.unstaffedSinceTick,
    queueRouteFailedSinceTick: customer.queueRouteFailedSinceTick,
  };
}

function snapshotWorld(world: World): SnapshotRecord {
  const time = worldTimeAtTick(world.tick);
  return {
    tick: world.tick,
    day: time.day,
    minuteOfDay: time.minuteOfDay,
    ledgerBalances: sortedNumbers(legacyCashLedgerBalances(world)),
    savingsAccounts: [...world.savingsAccounts].sort(byId).map((account) => ({ ...account })),
    loans: [...world.loans].sort(byId).map((loan) => ({ ...loan })),
    loanApplicationCount: world.loanApplications.length,
    customerFiguresToday: figuresRecord(world.customerFiguresToday),
    customerFiguresYesterday: figuresRecord(world.customerFiguresYesterday),
    loanFiguresToday: figuresRecord(world.loanFiguresToday),
    loanFiguresYesterday: figuresRecord(world.loanFiguresYesterday),
    lendingFiguresToday: figuresRecord(world.lendingFiguresToday),
    lendingFiguresYesterday: figuresRecord(world.lendingFiguresYesterday),
    staff: world.branches
      .flatMap((branch) => branch.staff)
      .sort(byId)
      .map(staffRecord),
    customers: world.branches
      .flatMap((branch) => branch.customers)
      .sort(byId)
      .map(customerRecord),
  };
}

export function runBehaviorScenario(scenario: BehaviorScenario): ScenarioRecord {
  const world = createWorld(scenario.config);
  const snapshots: SnapshotRecord[] = [];
  const commandResults: CommandResultRecord[] = [];
  let commandIndex = 0;

  for (let stepIndex = 0; stepIndex <= scenario.ticks; stepIndex += 1) {
    while (
      commandIndex < scenario.commandLog.length &&
      scenario.commandLog[commandIndex]?.tick === world.tick
    ) {
      const entry = scenario.commandLog[commandIndex];
      if (entry !== undefined) {
        const events = applyCommand(world, entry.command);
        const rejection = events.find((event) => event.type === 'command.rejected');
        commandResults.push({
          index: commandIndex,
          tick: entry.tick,
          commandType: entry.command.type,
          outcome: rejection === undefined ? 'accepted' : 'rejected',
          reason:
            rejection !== undefined && 'reason' in rejection && typeof rejection.reason === 'string'
              ? rejection.reason
              : null,
        });
      }
      commandIndex += 1;
    }

    if (world.tick % SNAPSHOT_INTERVAL_TICKS === 0) {
      snapshots.push(snapshotWorld(world));
    }

    if (stepIndex < scenario.ticks) step(world);
  }

  if (commandIndex < scenario.commandLog.length) {
    throw new Error(`${scenario.name}: command log contains commands after the horizon`);
  }

  return {
    name: scenario.name,
    seed: scenario.config.seed,
    ticks: scenario.ticks,
    snapshotIntervalTicks: SNAPSHOT_INTERVAL_TICKS,
    commandResults,
    snapshots,
  };
}

export function runBehaviorRecord(): BehaviorRecordFile {
  return {
    format: 'reserve-m5-behaviour-record-v1',
    scenarios: BEHAVIOR_SCENARIOS.map(runBehaviorScenario),
  };
}
