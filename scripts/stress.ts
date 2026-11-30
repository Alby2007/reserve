import { performance } from 'node:perf_hooks';

import {
  ACCOUNT_IDS,
  applyCommand,
  createPrngState,
  createWorld,
  deserialise,
  getDepositsBalance,
  getVaultCashBalance,
  getVaultCashCapacity,
  hashWorld,
  nextPrng,
  replay,
  serialise,
  step,
  type Command,
  type CommandLogEntry,
  type World,
  type WorldConfig,
} from '@reserve/sim';

interface StressOptions {
  firstSeed: number;
  seedCount: number;
  ticksPerSeed: number;
  minutes: number;
}

function parseInteger(value: string, flag: string, minimum: number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new Error(`${flag} must be an integer >= ${minimum}`);
  }
  return parsed;
}

function parseArgs(args: readonly string[]): StressOptions {
  const options: StressOptions = { firstSeed: 1, seedCount: 5, ticksPerSeed: 14400, minutes: 10 };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: pnpm stress [--seed N] [--seeds N] [--ticks N] [--minutes N]');
      process.exit(0);
    }
    const value = args[index + 1];
    if (value === undefined) throw new Error(`Missing value for ${String(arg)}`);
    if (arg === '--seed') options.firstSeed = parseInteger(value, '--seed', 0);
    else if (arg === '--seeds') options.seedCount = parseInteger(value, '--seeds', 1);
    else if (arg === '--ticks') options.ticksPerSeed = parseInteger(value, '--ticks', 1);
    else if (arg === '--minutes') options.minutes = parseInteger(value, '--minutes', 1);
    else throw new Error(`Unknown argument: ${String(arg)}`);
    index += 1;
  }
  return options;
}

class StressFailure extends Error {
  public readonly seed: number;
  public readonly tick: number;
  public readonly check: string;

  public constructor(seed: number, tick: number, check: string, detail: string) {
    super(detail);
    this.seed = seed;
    this.tick = tick;
    this.check = check;
  }
}

function fail(seed: number, tick: number, check: string, detail: string): never {
  throw new StressFailure(seed, tick, check, detail);
}

/** A working bank: banking hall with two counters, a vault and an office with two desks. */
function buildWorkingBank(world: World): Command[] {
  // Overlapping foundations form shared walls: hall x1-9, vault x9-12, office x12-19.
  const commands: Command[] = [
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
    { type: 'staff.hire', role: 'teller' },
    { type: 'staff.hire', role: 'teller' },
    { type: 'staff.hire', role: 'loan-officer' },
    { type: 'staff.hire', role: 'loan-officer' },
  ];
  for (const command of commands) {
    const events = applyCommand(world, command);
    const rejection = events.find((event) => event.type === 'command.rejected');
    if (rejection !== undefined) {
      throw new Error(`working-bank setup rejected ${command.type}: ${rejection.reason}`);
    }
  }
  return commands;
}

/** Random mutation pool: building, rooms, items, staff and bank settings. */
function randomMutation(random: ReturnType<typeof createPrngState>, world: World): Command {
  const choice = nextPrng(random);
  const x = 1 + Math.floor(nextPrng(random) * 21);
  const y = 1 + Math.floor(nextPrng(random) * 7);
  const facings = ['north', 'east', 'south', 'west'] as const;
  const facing = facings[Math.floor(nextPrng(random) * 4)] ?? 'north';
  // Distribution note: destructive mutations (demolish, item.remove,
  // room.clear, firing) are deliberately rare. They still occur in every long
  // run, but a single unlucky hit — like demolishing the only hall door —
  // cannot dominate the seed before service has even begun.
  if (choice < 0.1) {
    return {
      type: 'build.foundation',
      x,
      y,
      width: 2 + Math.floor(nextPrng(random) * 4),
      height: 2 + Math.floor(nextPrng(random) * 3),
    };
  }
  if (choice < 0.12) {
    return { type: 'build.demolish', x, y, width: 1, height: 1 };
  }
  if (choice < 0.16) {
    return { type: 'build.door', x, y };
  }
  if (choice < 0.18) {
    return { type: 'build.vault-door', x, y };
  }
  if (choice < 0.3) {
    const itemTypes = ['teller-counter', 'desk', 'chair', 'safe', 'filing-cabinet'] as const;
    const itemType = itemTypes[Math.floor(nextPrng(random) * 5)] ?? 'chair';
    return { type: 'item.place', itemType, x, y, facing };
  }
  if (choice < 0.35) {
    return { type: 'item.remove', x, y };
  }
  if (choice < 0.42) {
    const roomTypes = ['banking-hall', 'vault', 'office'] as const;
    const roomType = roomTypes[Math.floor(nextPrng(random) * 3)] ?? 'office';
    return { type: 'room.assign', x, y, roomType };
  }
  if (choice < 0.44) {
    return { type: 'room.clear', x, y };
  }
  if (choice < 0.54) {
    const staff = world.staff.filter((member) => !member.fired);
    if (staff.length > 0 && nextPrng(random) < 0.25) {
      const victim = staff[Math.floor(nextPrng(random) * staff.length)];
      if (victim !== undefined) return { type: 'staff.fire', staffId: victim.id };
    }
    return { type: 'staff.hire', role: nextPrng(random) < 0.5 ? 'teller' : 'loan-officer' };
  }
  if (choice < 0.64) {
    return { type: 'savings.set-rate', rateBps: 100 + Math.floor(nextPrng(random) * 29) * 25 };
  }
  if (choice < 0.7) {
    if (nextPrng(random) < 0.25) return { type: 'savings.set-account-limit', limit: null };
    return { type: 'savings.set-account-limit', limit: Math.floor(nextPrng(random) * 5000) * 100 };
  }
  if (choice < 0.8) {
    return { type: 'cash.order', amount: Math.floor(nextPrng(random) * 200) * 100_00 };
  }
  if (choice < 0.88) {
    return { type: 'loans.set-rate', rateBps: 100 + Math.floor(nextPrng(random) * 77) * 25 };
  }
  if (choice < 0.94) {
    const strictnesses = ['strict', 'normal', 'loose'] as const;
    const strictness = strictnesses[Math.floor(nextPrng(random) * 3)] ?? 'normal';
    return { type: 'loans.set-strictness', strictness };
  }
  return { type: 'loans.set-minimum-reserve', amount: Math.floor(nextPrng(random) * 30000) * 100 };
}

function balance(world: World, account: string): number {
  return world.ledger.balances[account] ?? 0;
}

const RISK_ACCEPTED: Record<string, ReadonlySet<string>> = {
  strict: new Set(['low']),
  normal: new Set(['low', 'medium']),
  loose: new Set(['low', 'medium', 'high']),
};

interface PreStepState {
  strictness: string;
  minimumReserve: number;
  reserves: number;
}

/**
 * Approval-rule verification for one tick. Strictness is exact because commands
 * only change it between ticks. Reserves at each decision are reconstructed
 * from the ledger transactions of the tick in order. The pending cash order at
 * decision time is at least the end-of-tick pending value (deliveries only
 * reduce it within a tick), so the reserve check uses that lower bound: a
 * violation found this way is always a real violation, though a borderline
 * violation in the delivery edge case could be missed.
 */
function checkApprovalRules(
  world: World,
  seed: number,
  preStep: PreStepState,
  newApplications: ReadonlyArray<{ id: string; risk: string; result: string }>,
): void {
  const tick = world.tick;
  const accepted = RISK_ACCEPTED[preStep.strictness];
  for (const application of newApplications) {
    if (application.result !== 'approved') continue;
    if (accepted !== undefined && !accepted.has(application.risk)) {
      fail(
        seed,
        tick,
        'approval-respects-strictness',
        `${application.id}: ${application.risk} approved under ${preStep.strictness}`,
      );
    }
  }

  let runningReserves = preStep.reserves;
  // step() increments world.tick before processing, so transactions of the
  // step just finished are stamped with the current world.tick.
  const tickTransactions = world.ledger.transactions.filter(
    (transaction) => transaction.tick === world.tick,
  );
  for (const transaction of tickTransactions) {
    const reservesEntry = transaction.entries.find(
      (entry) => entry.accountId === ACCOUNT_IDS.reserves,
    );
    if (transaction.description.startsWith('Loan approved ')) {
      const amount = Math.abs(reservesEntry?.amount ?? 0);
      const available = runningReserves - world.pendingCashOrderPence - amount;
      if (available < preStep.minimumReserve) {
        const dump = tickTransactions
          .map(
            (txn) =>
              `${txn.description} [${txn.entries.map((entry) => `${entry.accountId}:${entry.amount}`).join(', ')}]`,
          )
          .join(' | ');
        fail(
          seed,
          tick,
          'approval-respects-minimum-reserve',
          `${transaction.description}: reserves ${runningReserves} - pending ` +
            `${world.pendingCashOrderPence} - loan ${amount} < minimum ${preStep.minimumReserve}` +
            ` | startReserves ${preStep.reserves} endReserves ${balance(world, ACCOUNT_IDS.reserves)}` +
            ` | txns: ${dump}`,
        );
      }
    }
    if (reservesEntry !== undefined) {
      runningReserves += reservesEntry.amount;
    }
  }
}

/** Per-tick invariant checks. Throws StressFailure on violation. */
function checkInvariants(world: World, seed: number): void {
  const tick = world.tick;
  const ledgerTotal = Object.values(world.ledger.balances).reduce((sum, b) => sum + b, 0);
  if (ledgerTotal !== 0) {
    fail(seed, tick, 'ledger-zero-sum', `ledger sums to ${ledgerTotal}`);
  }
  const reserves = balance(world, ACCOUNT_IDS.reserves);
  if (reserves < 0) fail(seed, tick, 'reserves-non-negative', `reserves ${reserves}`);
  const cash = balance(world, ACCOUNT_IDS.cash);
  if (cash < 0) fail(seed, tick, 'cash-non-negative', `cash ${cash}`);

  const savingsTotal = world.savingsAccounts.reduce((sum, account) => sum + account.balance, 0);
  // savings-deposits is a liability: the ledger carries it negated, and
  // getDepositsBalance flips it back to positive.
  const depositsBalance = getDepositsBalance(world);
  if (depositsBalance !== savingsTotal) {
    fail(
      seed,
      tick,
      'deposits-match-accounts',
      `deposits account ${depositsBalance} vs sum of accounts ${savingsTotal}`,
    );
  }
  const outstandingTotal = world.loans.reduce((sum, loan) => sum + loan.outstanding, 0);
  const loansBalance = balance(world, ACCOUNT_IDS.loans);
  if (loansBalance !== outstandingTotal) {
    fail(
      seed,
      tick,
      'loans-match-outstanding',
      `loans account ${loansBalance} vs sum outstanding ${outstandingTotal}`,
    );
  }
  const vaultCash = getVaultCashBalance(world);
  const vaultCapacity = getVaultCashCapacity(world);
  if (vaultCash > vaultCapacity) {
    fail(seed, tick, 'vault-within-capacity', `vault ${vaultCash} over capacity ${vaultCapacity}`);
  }

  const chairOccupants = new Map<string, string>();
  const people = [
    ...world.staff.filter((member) => member.x >= 0),
    ...world.customers.filter((customer) => customer.x >= 0),
  ];
  for (const person of people) {
    const chair = world.items.find(
      (item) => item.type === 'chair' && item.x === person.x && item.y === person.y,
    );
    if (chair === undefined) continue;
    const existing = chairOccupants.get(chair.id);
    if (existing !== undefined) {
      fail(seed, tick, 'no-chair-sharing', `${chair.id}: ${existing} and ${person.id}`);
    }
    chairOccupants.set(chair.id, person.id);
  }

  // Teller queue overflow is a known deferred problem and deliberately
  // excluded: only loan applicants are checked for tile sharing.
  const loanTiles = new Map<string, string>();
  for (const customer of world.customers) {
    if (customer.x < 0) continue;
    if (customer.visitType !== 'loan') continue;
    if (customer.status !== 'queuing' && customer.status !== 'being-served') continue;
    const key = `${customer.x},${customer.y}`;
    const existing = loanTiles.get(key);
    if (existing !== undefined) {
      fail(seed, tick, 'no-loan-tile-sharing', `${key}: ${existing} and ${customer.id}`);
    }
    loanTiles.set(key, customer.id);
  }

  if (tick % 1440 === 0) {
    for (const person of world.customers) {
      if (person.x >= 0) {
        fail(
          seed,
          tick,
          'nobody-stuck-after-closing',
          `customer ${person.id} at ${person.x},${person.y}`,
        );
      }
    }
    for (const person of world.staff) {
      if (person.x >= 0) {
        fail(
          seed,
          tick,
          'nobody-stuck-after-closing',
          `staff ${person.id} at ${person.x},${person.y}`,
        );
      }
    }
  }
}

interface SeedStats {
  seed: number;
  ticksRun: number;
  loansApproved: number;
  loansDeclined: number;
  customersServed: number;
  savesChecked: number;
}

/** Varies starting cash so some seeds run short: unpaid wages, reserve declines. */
function startingCashForSeed(seed: number): number {
  // The working bank costs £79,900 to build, so band 0 starts almost nothing
  // behind the counter (unpaid wages, reserve declines) while band 3 is flush.
  const band = seed % 4;
  if (band === 0) return 85_000_00;
  if (band === 1) return 110_000_00;
  if (band === 2) return 180_000_00;
  return 280_000_00;
}

const SAVE_CHECK_INTERVAL = 10;
// ~13 mutations per 3-day seed: enough chaos to stress the invariants without
// reducing every bank to rubble before anyone can be served.
const MUTATION_PROBABILITY = 0.003;

function runSeed(seed: number, ticksPerSeed: number): SeedStats {
  const config: WorldConfig = { seed, startingCash: startingCashForSeed(seed) };
  const world = createWorld(config);
  const random = createPrngState(seed * 1000 + 7);
  const commandLog: CommandLogEntry[] = [];

  for (const command of buildWorkingBank(world)) {
    commandLog.push({ tick: 0, command });
  }

  let loansApproved = 0;
  let loansDeclined = 0;
  let customersServed = 0;
  let savesChecked = 0;
  let completedDays = 0;
  const seenApplications = new Set<string>();

  // A reloaded copy stepped in lockstep with the main world. Commands are
  // applied to both; hashes are compared at intervals. Deterministic copies
  // never reconverge after diverging, so interval comparison is sufficient.
  let shadow: World | null = null;

  const collectNewApplications = () => {
    const fresh: Array<{ id: string; risk: string; result: string }> = [];
    for (const application of world.loanApplications) {
      if (seenApplications.has(application.id)) continue;
      seenApplications.add(application.id);
      fresh.push({ id: application.id, risk: application.risk, result: application.result });
      if (application.result === 'approved') loansApproved += 1;
      else loansDeclined += 1;
    }
    return fresh;
  };

  const saveCheck = () => {
    const restored = deserialise(serialise(world));
    if (hashWorld(restored) !== hashWorld(world)) {
      fail(seed, world.tick, 'save-hash-match', 'reloaded save hash differs');
    }
    shadow = restored;
    savesChecked += 1;
  };

  for (let tick = 0; tick < ticksPerSeed; tick += 1) {
    let commandIssued = false;
    if (nextPrng(random) < MUTATION_PROBABILITY) {
      const command = randomMutation(random, world);
      applyCommand(world, command);
      if (shadow !== null) applyCommand(shadow, command);
      commandLog.push({ tick: world.tick, command });
      commandIssued = true;
    }

    const preStep: PreStepState = {
      strictness: world.loanStrictness,
      minimumReserve: world.loanMinimumReservePence,
      reserves: balance(world, ACCOUNT_IDS.reserves),
    };
    step(world);
    if (shadow !== null) step(shadow);

    const newApplications = collectNewApplications();
    checkInvariants(world, seed);
    checkApprovalRules(world, seed, preStep, newApplications);

    const dayNow = Math.floor(world.tick / 1440);
    if (dayNow > completedDays) {
      customersServed += world.customerFiguresYesterday.served;
      completedDays = dayNow;
    }

    if (commandIssued || (tick + 1) % SAVE_CHECK_INTERVAL === 0) {
      // Compare first: the existing shadow has been stepped in lockstep since
      // it was restored, so this verifies a save taken at an earlier tick
      // evolves correctly. Then refresh the shadow from the current state so
      // saves taken at different states are each forward-verified.
      if (shadow !== null && hashWorld(shadow) !== hashWorld(world)) {
        fail(seed, world.tick, 'reload-forward-match', 'reloaded copy diverges');
      }
      saveCheck();
    }
  }
  customersServed += world.customerFiguresToday.served;

  // End-of-seed replay: the whole run from the log must land on the same hash.
  const replayed = replay(config, commandLog, world.tick);
  if (replayed.hash !== hashWorld(world)) {
    fail(seed, world.tick, 'replay-match', 'end-of-seed replay hash differs');
  }

  return {
    seed,
    ticksRun: world.tick,
    loansApproved,
    loansDeclined,
    customersServed,
    savesChecked,
  };
}

/** Timed run: 100,000 ticks with 4 tellers, 2 loan officers and active lending. */
function timedRun(): { milliseconds: number; loansApproved: number } {
  const world = createWorld({ seed: 11, startingCash: 280_000_00 });
  // buildWorkingBank hires 2 tellers and 2 loan officers and applies its
  // commands itself; hire two more tellers for the timed setup.
  buildWorkingBank(world);
  applyCommand(world, { type: 'staff.hire', role: 'teller' });
  applyCommand(world, { type: 'staff.hire', role: 'teller' });
  const started = performance.now();
  for (let tick = 0; tick < 100_000; tick += 1) {
    step(world);
  }
  const milliseconds = performance.now() - started;
  const approved = world.loanApplications.filter(
    (application) => application.result === 'approved',
  ).length;
  return { milliseconds, loansApproved: approved };
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const started = performance.now();
  const deadline = started + options.minutes * 60_000;

  console.log(
    `stress: seeds ${options.firstSeed}..${options.firstSeed + options.seedCount - 1}, ` +
      `${options.ticksPerSeed} ticks per seed, time limit ${options.minutes} min`,
  );

  const stats: SeedStats[] = [];
  let seedsCompleted = 0;
  try {
    for (let index = 0; index < options.seedCount; index += 1) {
      const seed = options.firstSeed + index;
      const seedStarted = performance.now();
      const result = runSeed(seed, options.ticksPerSeed);
      stats.push(result);
      seedsCompleted += 1;
      console.log(
        `seed ${seed}: ${result.ticksRun} ticks, ${result.loansApproved} approved, ` +
          `${result.loansDeclined} declined, ${result.customersServed} served, ` +
          `${result.savesChecked} saves checked, ` +
          `${((performance.now() - seedStarted) / 1000).toFixed(1)}s`,
      );
      if (performance.now() > deadline) {
        console.log('time limit reached; stopping before the next seed');
        break;
      }
    }
  } catch (error) {
    if (error instanceof StressFailure) {
      console.error('');
      console.error(`FAILURE seed=${error.seed} tick=${error.tick} check=${error.check}`);
      console.error(error.message);
      console.error(
        `rerun: pnpm stress --seed ${error.seed} --seeds 1 --ticks ${options.ticksPerSeed}`,
      );
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const totalApproved = stats.reduce((sum, stat) => sum + stat.loansApproved, 0);
  const totalDeclined = stats.reduce((sum, stat) => sum + stat.loansDeclined, 0);
  const totalServed = stats.reduce((sum, stat) => sum + stat.customersServed, 0);
  const totalSaves = stats.reduce((sum, stat) => sum + stat.savesChecked, 0);
  const totalTicks = stats.reduce((sum, stat) => sum + stat.ticksRun, 0);

  const timing = timedRun();

  console.log('');
  console.log('stress summary');
  console.log(`  seeds completed: ${seedsCompleted} of ${options.seedCount}`);
  console.log(`  ticks: ${totalTicks}`);
  console.log(`  loans approved: ${totalApproved}, declined: ${totalDeclined}`);
  console.log(`  customers served: ${totalServed}`);
  console.log(`  saves checked: ${totalSaves}`);
  console.log(`  time taken: ${((performance.now() - started) / 1000).toFixed(1)}s`);
  console.log(
    `  100,000 ticks with 4 tellers, 2 loan officers and active lending ` +
      `(seed 11, starting cash £280,000, normal strictness): ` +
      `${timing.milliseconds.toFixed(0)}ms, ${timing.loansApproved} loans in the last-200 log`,
  );

  if (totalApproved === 0) {
    console.error('FAILURE: no loans were approved across all seeds');
    process.exitCode = 1;
    return;
  }
  if (totalServed === 0) {
    console.error('FAILURE: no customers were served across all seeds');
    process.exitCode = 1;
    return;
  }
  console.log('stress: PASS');
}

main();
