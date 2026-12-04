import {
  applyCommand,
  createWorld,
  getPlotDefinition,
  getReservesBalance,
  getTownAppeal,
  getVaultCashBalance,
  MINUTES_PER_DAY,
  moodBand,
  START_OF_DAY_MINUTES,
  step,
  worldTimeAtTick,
  type Command,
  type DepositProduct,
  type PlotId,
  type World,
  getActiveBranch,
} from '@reserve/sim';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`${command.type} ${JSON.stringify(command)}: ${rejection.reason}`);
  }
}

function buildPaceBank(world: World, withCurrent: boolean): void {
  const branchId = 'branch-1';
  const commands: Command[] = [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 9, branchId },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5, branchId },
    {
      type: 'build.foundation',
      x: 14,
      y: 1,
      width: withCurrent ? 10 : 8,
      height: withCurrent ? 7 : 5,
      branchId,
    },
    { type: 'build.door', x: 5, y: 9, branchId },
    { type: 'build.vault-door', x: 7, y: 4, branchId },
    { type: 'build.door', x: 16, y: withCurrent ? 7 : 5, branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east', branchId },
    { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall', branchId },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'north', branchId },
  ];
  if (withCurrent) {
    commands.push(
      { type: 'item.place', itemType: 'teller-counter', x: 4, y: 6, facing: 'east', branchId },
      { type: 'item.place', itemType: 'chair', x: 5, y: 6, facing: 'east', branchId },
    );
    for (let y = 2; y <= 6; y += 1) {
      for (let x = 18; x <= 22; x += 1) {
        commands.push({
          type: 'item.place',
          itemType: 'filing-cabinet',
          x,
          y,
          facing: 'north',
          branchId,
        });
      }
    }
  } else {
    commands.push(
      { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 3, facing: 'north', branchId },
      { type: 'item.place', itemType: 'filing-cabinet', x: 18, y: 3, facing: 'north', branchId },
      { type: 'item.place', itemType: 'filing-cabinet', x: 20, y: 2, facing: 'north', branchId },
      { type: 'item.place', itemType: 'filing-cabinet', x: 20, y: 3, facing: 'north', branchId },
      { type: 'item.place', itemType: 'filing-cabinet', x: 20, y: 4, facing: 'north', branchId },
    );
  }
  commands.push(
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault', branchId },
    { type: 'room.assign', x: 16, y: 3, roomType: 'office', branchId },
    { type: 'staff.hire', role: 'teller', branchId },
    { type: 'staff.hire', role: 'teller', branchId },
  );
  if (withCurrent) commands.push({ type: 'staff.hire', role: 'teller', branchId });
  commands.push({ type: 'branch.open', branchId });
  for (const command of commands) send(world, command);
}

function orderCashIfLow(world: World): void {
  const branch = getActiveBranch(world);
  if (branch.pendingCashOrderPence > 0) return;
  if (getVaultCashBalance(world, branch) >= 500_000) return;
  const amount = Math.min(2_000_000, Math.max(0, getReservesBalance(world) - 1_000_000));
  if (amount > 0) send(world, { type: 'cash.order', amount, branchId: branch.id });
}

function endOfDayTick(day: number): number {
  return MINUTES_PER_DAY - START_OF_DAY_MINUTES + (day - 1) * MINUTES_PER_DAY;
}

function accountSummary(world: World, products: readonly DepositProduct[]): string {
  const counts = products.map(
    (product) =>
      `${product} ${world.savingsAccounts.filter((account) => account.product === product).length}`,
  );
  const appeals = products.map(
    (product) => `${product} appeal ${getTownAppeal(world, product).appeal.toFixed(2)}`,
  );
  return `${counts.join(', ')}, trust ${world.town.trust}, ${appeals.join(', ')}`;
}

function moodSummary(world: World): string {
  const bands = { content: 0, unhappy: 0, 'fed up': 0 };
  for (const account of world.savingsAccounts) bands[moodBand(account.mood)] += 1;
  return `content ${bands.content}, unhappy ${bands.unhappy}, fed up ${bands['fed up']}`;
}

interface PaceEvidence {
  seed: number;
  day28: string;
  day56: string;
  moods: string;
  service: string;
}

function runSeed(seed: number, plotId: PlotId, withCurrent: boolean): PaceEvidence {
  const world = createWorld({ seed, startingCash: 30_000_000, plotId });
  buildPaceBank(world, withCurrent);
  send(world, { type: 'savings.set-rate', rateBps: 200 });
  if (withCurrent) {
    send(world, { type: 'service.set', service: 'current', enabled: true });
  }
  orderCashIfLow(world);

  const products: DepositProduct[] = withCurrent ? ['savings', 'current'] : ['savings'];
  const day28Tick = endOfDayTick(28);
  const day56Tick = endOfDayTick(56);
  let day28 = '';
  // Queue/patience evidence accumulated per day at the midnight rollover.
  let arrived = 0;
  let served = 0;
  let gaveUp = 0;
  let unserved = 0;
  let refused = 0;
  let waitMinutes = 0;
  // Teller time-in-trip instrumentation: sampled every tick — a teller counts
  // as on-shift whenever their status is not off-shift, and as in-trip whenever
  // a cash trip is active. The share is the service-collapse signature.
  let tellerShiftTicks = 0;
  let tellerTripTicks = 0;
  let lastDay = worldTimeAtTick(world.tick).day;
  while (world.tick < day56Tick) {
    step(world);
    const paceBranch = getActiveBranch(world);
    for (const staff of paceBranch.staff) {
      if (staff.role !== 'teller' || staff.status === 'off-shift') continue;
      tellerShiftTicks += 1;
      if (staff.cashTrip !== undefined) tellerTripTicks += 1;
    }
    const day = worldTimeAtTick(world.tick).day;
    if (day !== lastDay) {
      const figures = world.customerFiguresYesterday;
      arrived += figures.arrived;
      served += figures.served;
      gaveUp += figures.gaveUp;
      unserved += figures.unservedAtClosing;
      refused += figures.withdrawalsRefused;
      waitMinutes += figures.totalWaitMinutes;
      lastDay = day;
    }
    if (worldTimeAtTick(world.tick).minuteOfDay === START_OF_DAY_MINUTES) orderCashIfLow(world);
    if (world.tick === day28Tick) day28 = accountSummary(world, products);
  }
  const averageWait = served > 0 ? (waitMinutes / served).toFixed(1) : 'n/a';
  const pct = (part: number, whole: number): string =>
    whole > 0 ? ((part / whole) * 100).toFixed(0) + '%' : 'n/a';
  const tripShare = tellerShiftTicks > 0 ? (tellerTripTicks / tellerShiftTicks) * 100 : 0;
  const service =
    `arrived ${arrived}, served ${served} (${pct(served, arrived)}), ` +
    `gave up ${gaveUp} (${pct(gaveUp, arrived)}), unserved ${unserved}, ` +
    `refused ${refused}, avg wait ${averageWait} min, ` +
    `teller trip-time ${tripShare.toFixed(0)}%`;
  return {
    seed,
    day28,
    day56: accountSummary(world, products),
    moods: moodSummary(world),
    service,
  };
}

for (const withCurrent of [false, true] as const) {
  console.log(withCurrent ? 'Savings and current accounts:' : 'Savings accounts only:');
  for (const plotId of ['edge-of-town', 'high-street'] as const) {
    console.log(`${getPlotDefinition(plotId).name}:`);
    for (let seed = 1; seed <= 5; seed += 1) {
      const result = runSeed(seed, plotId, withCurrent);
      console.log(
        `seed ${result.seed}: day 28 ${result.day28}; day 56 ${result.day56}; ` +
          `mood at day 56: ${result.moods}; ${result.service}`,
      );
    }
  }
}
