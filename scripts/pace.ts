import {
  applyCommand,
  createWorld,
  getPlotDefinition,
  getReservesBalance,
  getTownAppeal,
  getVaultCashBalance,
  MINUTES_PER_DAY,
  START_OF_DAY_MINUTES,
  step,
  worldTimeAtTick,
  type Command,
  type PlotId,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`${command.type}: ${rejection.reason}`);
}

function buildPaceBank(world: World): void {
  const branchId = 'branch-1';
  for (const command of [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7, branchId },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5, branchId },
    { type: 'build.foundation', x: 14, y: 1, width: 7, height: 5, branchId },
    { type: 'build.door', x: 4, y: 7, branchId },
    { type: 'build.vault-door', x: 7, y: 4, branchId },
    { type: 'build.door', x: 16, y: 5, branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 3, y: 2, facing: 'east', branchId },
    { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall', branchId },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 2, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 4, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 18, y: 2, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 18, y: 3, facing: 'north', branchId },
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault', branchId },
    { type: 'room.assign', x: 16, y: 3, roomType: 'office', branchId },
    { type: 'staff.hire', role: 'teller', branchId },
    { type: 'staff.hire', role: 'teller', branchId },
    { type: 'branch.open', branchId },
  ] as Command[]) {
    send(world, command);
  }
}

function orderCashIfLow(world: World): void {
  const branch = world.branches[0];
  if (branch.pendingCashOrderPence > 0) return;
  if (getVaultCashBalance(world, branch) >= 500_000) return;
  const amount = Math.min(2_000_000, Math.max(0, getReservesBalance(world) - 1_000_000));
  if (amount > 0) send(world, { type: 'cash.order', amount, branchId: branch.id });
}

function endOfDayTick(day: number): number {
  return MINUTES_PER_DAY - START_OF_DAY_MINUTES + (day - 1) * MINUTES_PER_DAY;
}

function accountSummary(world: World): string {
  const appeal = getTownAppeal(world);
  return `${world.savingsAccounts.length} accounts, trust ${world.town.trust}, service ${appeal.service.toFixed(2)}, appeal ${appeal.appeal.toFixed(2)}`;
}

function runSeed(seed: number, plotId: PlotId): { seed: number; day28: string; day56: string } {
  const world = createWorld({ seed, startingCash: 30_000_000, plotId });
  buildPaceBank(world);
  send(world, { type: 'savings.set-rate', rateBps: 200 });
  orderCashIfLow(world);

  const day28Tick = endOfDayTick(28);
  const day56Tick = endOfDayTick(56);
  let day28 = '';
  while (world.tick < day56Tick) {
    step(world);
    if (worldTimeAtTick(world.tick).minuteOfDay === START_OF_DAY_MINUTES) orderCashIfLow(world);
    if (world.tick === day28Tick) day28 = accountSummary(world);
  }
  return { seed, day28, day56: accountSummary(world) };
}

for (const plotId of ['edge-of-town', 'high-street'] as const) {
  console.log(`${getPlotDefinition(plotId).name}:`);
  for (let seed = 1; seed <= 5; seed += 1) {
    const result = runSeed(seed, plotId);
    console.log(`seed ${result.seed}: day 28 ${result.day28}; day 56 ${result.day56}`);
  }
}
