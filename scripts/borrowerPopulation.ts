import {
  applyCommand,
  createWorld,
  getActiveBranch,
  getReservesBalance,
  getVaultCashBalance,
  MINUTES_PER_DAY,
  START_OF_DAY_MINUTES,
  step,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`${command.type} ${JSON.stringify(command)}: ${rejection.reason}`);
  }
}

function buildLendingBank(world: World): void {
  const branchId = 'branch-1';
  const commands: Command[] = [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 9, branchId },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5, branchId },
    { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5, branchId },
    { type: 'build.door', x: 5, y: 9, branchId },
    { type: 'build.vault-door', x: 7, y: 4, branchId },
    { type: 'build.door', x: 16, y: 5, branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east', branchId },
    { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall', branchId },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 18, y: 3, facing: 'north', branchId },
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault', branchId },
    { type: 'room.assign', x: 16, y: 3, roomType: 'office', branchId },
    { type: 'staff.hire', role: 'teller', branchId },
    { type: 'staff.hire', role: 'loan-officer', branchId },
    { type: 'service.set', service: 'personal-loans', enabled: true },
    { type: 'loans.set-strictness', strictness: 'loose' },
    { type: 'loans.set-minimum-reserve', amount: 0 },
    { type: 'branch.open', branchId },
  ];
  for (const command of commands) send(world, command);
}

function orderCashIfLow(world: World): void {
  const branch = getActiveBranch(world);
  if (branch.pendingCashOrderPence > 0) return;
  if (getVaultCashBalance(world, branch) >= 500_000) return;
  const amount = Math.min(2_000_000, Math.max(0, getReservesBalance(world) - 500_000));
  if (amount > 0) send(world, { type: 'cash.order', amount, branchId: branch.id });
}

function endOfDayTick(day: number): number {
  return MINUTES_PER_DAY - START_OF_DAY_MINUTES + (day - 1) * MINUTES_PER_DAY;
}

interface DayRow {
  day: number;
  interviewed: number;
  approved: number;
  activeLoans: number;
  inMarket: number | null;
  poolSize: number | null;
}

/** Runs one lending scenario at a fixed rate and records the daily lending series. */
function runScenario(
  seed: number,
  days: number,
  rateBps: number,
  rateChangeDay: number | null,
  rateAfterBps: number,
): DayRow[] {
  const world = createWorld({ seed, startingCash: 100_000_000 });
  buildLendingBank(world);
  send(world, { type: 'loans.set-rate', rateBps });
  const rows: DayRow[] = [];
  const totalTicks = endOfDayTick(days) + 1;
  let interviewedToday = 0;
  let approvedToday = 0;
  let currentDay = 1;
  for (let tick = 0; tick < totalTicks; tick += 1) {
    step(world);
    interviewedToday = Math.max(interviewedToday, world.loanFiguresToday.interviewed);
    approvedToday = Math.max(approvedToday, world.lendingFiguresToday.approved);
    orderCashIfLow(world);
    const time = worldTimeAtTick(world.tick);
    if (time.day !== currentDay) {
      const probe = world as unknown as {
        borrowers?: unknown[];
        loans: { borrowerId?: string | null }[];
        loanRateBps: number;
      };
      const borrowers = probe.borrowers ?? [];
      const loanedIds = new Set(
        probe.loans.map((loan) => loan.borrowerId).filter((id) => id != null),
      );
      const inMarket =
        probe.borrowers === undefined
          ? null
          : borrowers.filter((candidate) => {
              const borrower = candidate as {
                id: string;
                defaulted: boolean;
                coolingUntilDay: number | null;
                rateThresholdBps: number;
              };
              return (
                !borrower.defaulted &&
                !loanedIds.has(borrower.id) &&
                (borrower.coolingUntilDay === null || borrower.coolingUntilDay <= currentDay) &&
                probe.loanRateBps <= borrower.rateThresholdBps
              );
            }).length;
      rows.push({
        day: currentDay,
        interviewed: interviewedToday,
        approved: approvedToday,
        activeLoans: world.loans.length,
        inMarket,
        poolSize: probe.borrowers === undefined ? null : borrowers.length,
      });
      interviewedToday = 0;
      approvedToday = 0;
      currentDay = time.day;
      if (rateChangeDay !== null && currentDay === rateChangeDay) {
        send(world, { type: 'loans.set-rate', rateBps: rateAfterBps });
      }
    }
  }
  return rows;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function stdev(values: readonly number[]): number {
  const avg = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - avg) ** 2)));
}

function summarise(label: string, rows: readonly DayRow[]): void {
  const interviewed = rows.map((row) => row.interviewed);
  const first30 = rows.filter((row) => row.day <= 30).map((row) => row.interviewed);
  console.log(
    `${label}: interviews/day mean ${mean(interviewed).toFixed(2)} sd ${stdev(interviewed).toFixed(2)}` +
      ` cv ${(stdev(interviewed) / Math.max(0.001, mean(interviewed))).toFixed(2)}` +
      ` | first-30d mean ${mean(first30).toFixed(2)}` +
      ` | day30 ${rows[29]?.interviewed ?? '-'} day60 ${rows[59]?.interviewed ?? '-'} day120 ${rows[119]?.interviewed ?? '-'} day180 ${rows[179]?.interviewed ?? '-'}` +
      ` | active end ${rows[rows.length - 1]?.activeLoans ?? '-'}` +
      ` | in-market end ${rows[rows.length - 1]?.inMarket ?? 'n/a'} pool end ${rows[rows.length - 1]?.poolSize ?? 'n/a'}`,
  );
}

const seed = Number(process.argv[2] ?? 1);
const days = Number(process.argv[3] ?? 180);

console.log('== fixed rate 700 (parity with rival) ==');
for (const trial of [seed, seed + 100, seed + 200]) {
  summarise(`seed ${trial}`, runScenario(trial, days, 700, null, 700));
}

console.log('== aggressive rate 550 (deep cut, sustained) ==');
for (const trial of [seed, seed + 100]) {
  summarise(`seed ${trial}`, runScenario(trial, days, 550, null, 550));
}

console.log('== step-down 700 -> 600 -> 550 at days 60/120 ==');
for (const trial of [seed]) {
  const rows = runScenario(trial, days, 700, 60, 600);
  summarise('step 700->600', rows);
  const window1 = rows
    .filter((row) => row.day >= 31 && row.day <= 59)
    .map((row) => row.interviewed);
  const window2 = rows
    .filter((row) => row.day >= 61 && row.day <= 90)
    .map((row) => row.interviewed);
  console.log(
    `  700bps days31-59 mean ${mean(window1).toFixed(2)} vs 600bps days61-90 mean ${mean(window2).toFixed(2)}`,
  );
}

console.log('== rate-cut activation ladder (fresh pools, days 1-30 means) ==');
for (const rate of [700, 650, 600, 550]) {
  const rows = runScenario(seed, 30, rate, null, rate);
  const window = rows.filter((row) => row.day >= 5).map((row) => row.interviewed);
  console.log(`  ${rate}bps: ${mean(window).toFixed(2)} interviews/day`);
}
