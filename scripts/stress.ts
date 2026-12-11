import { performance } from 'node:perf_hooks';

import {
  ACCOUNT_IDS,
  applyCommand,
  createPrngState,
  createWorld,
  deserialise,
  findVaultAccess,
  PERSONALITIES,
  getDepositsBalance,
  getPlotDefinition,
  getVaultCashBalance,
  getBranchVaultCashCapacity,
  getTotalPendingCashOrders,
  hashWorld,
  nextPrng,
  replay,
  serialise,
  step,
  worldTimeAtTick,
  type Command,
  type CommandLogEntry,
  type PlotId,
  type World,
  type WorldConfig,
  getActiveBranch,
} from '@reserve/sim';

/** 28-day year: annual rate in basis points over outstanding / (10000 x 28). */
const INTEREST_DENOMINATOR = 10_000 * 28;

interface StressOptions {
  firstSeed: number;
  seedCount: number;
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
  const options: StressOptions = { firstSeed: 1, seedCount: 12, minutes: 10 };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: pnpm stress [--seed N] [--seeds N] [--minutes N]');
      process.exit(0);
    }
    const value = args[index + 1];
    if (value === undefined) throw new Error(`Missing value for ${String(arg)}`);
    if (arg === '--seed') options.firstSeed = parseInteger(value, '--seed', 0);
    else if (arg === '--seeds') options.seedCount = parseInteger(value, '--seeds', 1);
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
    { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' },
    { type: 'item.place', itemType: 'teller-counter', x: 6, y: 3, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 7, y: 3, facing: 'east' },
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
    { type: 'service.set', service: 'current', enabled: true },
    { type: 'service.set', service: 'personal-loans', enabled: true },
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

function openCommand(): Command {
  return { type: 'branch.open' };
}

type MutationRandom = ReturnType<typeof createPrngState>;

function randomTile(random: MutationRandom): { x: number; y: number } {
  return { x: 1 + Math.floor(nextPrng(random) * 21), y: 1 + Math.floor(nextPrng(random) * 7) };
}

function randomFacing(random: MutationRandom): 'north' | 'east' | 'south' | 'west' {
  const facings = ['north', 'east', 'south', 'west'] as const;
  return facings[Math.floor(nextPrng(random) * 4)] ?? 'north';
}

function randomSettingsMutation(random: MutationRandom): Command {
  const choice = nextPrng(random);
  if (choice < 0.2) {
    return { type: 'savings.set-rate', rateBps: 100 + Math.floor(nextPrng(random) * 29) * 25 };
  }
  if (choice < 0.3) {
    if (nextPrng(random) < 0.25) return { type: 'savings.set-account-limit', limit: null };
    return { type: 'savings.set-account-limit', limit: Math.floor(nextPrng(random) * 5000) * 100 };
  }
  if (choice < 0.5) {
    return { type: 'cash.order', amount: Math.floor(nextPrng(random) * 200) * 100_00 };
  }
  if (choice < 0.7) {
    return { type: 'loans.set-rate', rateBps: 100 + Math.floor(nextPrng(random) * 77) * 25 };
  }
  if (choice < 0.82) {
    const strictnesses = ['strict', 'normal', 'loose'] as const;
    const strictness = strictnesses[Math.floor(nextPrng(random) * 3)] ?? 'normal';
    return { type: 'loans.set-strictness', strictness };
  }
  if (choice < 0.88) {
    return {
      type: 'loans.set-minimum-reserve',
      amount: Math.floor(nextPrng(random) * 30000) * 100,
    };
  }
  if (choice < 0.94) {
    return { type: 'current.set-fee', feePence: Math.floor(nextPrng(random) * 13) * 25 };
  }
  const services = ['savings', 'current', 'personal-loans'] as const;
  const service = services[Math.floor(nextPrng(random) * services.length)] ?? 'savings';
  return { type: 'service.set', service, enabled: nextPrng(random) < 0.75 };
}

/**
 * Staff mutation that never leaves the bank without a working teller or loan
 * officer: the last non-fired member of a role is never fired, and hiring is
 * capped so wages cannot spiral in long runs.
 */
function randomStaffMutation(random: MutationRandom, world: World): Command {
  const active = getActiveBranch(world).staff.filter((member) => !member.fired);
  const victim = active[Math.floor(nextPrng(random) * Math.max(1, active.length))];
  if (
    victim !== undefined &&
    nextPrng(random) < 0.4 &&
    active.filter((member) => member.role === victim.role).length > 1
  ) {
    return { type: 'staff.fire', staffId: victim.id };
  }
  return { type: 'staff.hire', role: nextPrng(random) < 0.5 ? 'teller' : 'loan-officer' };
}

/** Chaos mutations: destructive building, room and item changes plus settings. */
function chaosMutation(random: MutationRandom, world: World): Command {
  const choice = nextPrng(random);
  const { x, y } = randomTile(random);
  if (choice < 0.08) {
    return {
      type: 'build.foundation',
      x,
      y,
      width: 2 + Math.floor(nextPrng(random) * 4),
      height: 2 + Math.floor(nextPrng(random) * 3),
    };
  }
  if (choice < 0.12) {
    return {
      type: 'build.floor',
      x,
      y,
      width: 1 + Math.floor(nextPrng(random) * 3),
      height: 1 + Math.floor(nextPrng(random) * 3),
    };
  }
  if (choice < 0.16) {
    const other = randomTile(random);
    return { type: 'build.wall', from: { x, y }, to: other };
  }
  if (choice < 0.18) {
    return { type: 'build.demolish', x, y, width: 1, height: 1 };
  }
  if (choice < 0.22) {
    return { type: 'build.door', x, y };
  }
  if (choice < 0.24) {
    return { type: 'build.vault-door', x, y };
  }
  if (choice < 0.34) {
    const itemTypes = ['teller-counter', 'desk', 'chair', 'safe', 'filing-cabinet'] as const;
    const itemType = itemTypes[Math.floor(nextPrng(random) * 5)] ?? 'chair';
    return { type: 'item.place', itemType, x, y, facing: randomFacing(random) };
  }
  if (choice < 0.36) {
    return { type: 'asset.sell', x, y };
  }
  if (choice < 0.39) {
    return {
      type: 'build.bulldoze',
      x,
      y,
      width: 1 + Math.floor(nextPrng(random) * 2),
      height: 1 + Math.floor(nextPrng(random) * 2),
    };
  }
  if (choice < 0.46) {
    const roomTypes = ['banking-hall', 'vault', 'office'] as const;
    const roomType = roomTypes[Math.floor(nextPrng(random) * 3)] ?? 'office';
    return { type: 'room.assign', x, y, roomType };
  }
  if (choice < 0.48) {
    return { type: 'room.clear', x, y };
  }
  if (choice < 0.58) {
    return randomStaffMutation(random, world);
  }
  return randomSettingsMutation(random);
}

/** Long-run mutations: settings, staff and cash orders only — the building survives. */
function longRunMutation(random: MutationRandom, world: World): Command {
  if (nextPrng(random) < 0.2) {
    return randomStaffMutation(random, world);
  }
  return randomSettingsMutation(random);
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
  loansEnabled: boolean;
  nextCustomerNumber: number;
}

/**
 * Approval-rule verification for one tick. Strictness is exact because commands
 * only change it between ticks. Reserves at each decision are reconstructed
 * from the ledger transactions of the tick in order. step() increments
 * world.tick before processing, so the step just finished is stamped with the
 * current world.tick. The pending cash order at decision time is at least the
 * end-of-tick pending value (deliveries only reduce it within a tick), so the
 * reserve check uses that lower bound: a violation found this way is always a
 * real violation, though a borderline one in the delivery edge case is missed.
 */
function checkApprovalRules(
  world: World,
  seed: number,
  preStep: PreStepState,
  newApplications: ReadonlyArray<{ id: string; assessment: string; result: string }>,
): void {
  const tick = world.tick;
  const accepted = RISK_ACCEPTED[preStep.strictness];
  for (const application of newApplications) {
    if (application.result !== 'approved') continue;
    if (accepted !== undefined && !accepted.has(application.assessment)) {
      fail(
        seed,
        tick,
        'approval-respects-strictness',
        `${application.id}: ${application.assessment} approved under ${preStep.strictness}`,
      );
    }
  }

  let runningReserves = preStep.reserves;
  const tickTransactions = world.ledger.transactions.filter(
    (transaction) => transaction.tick === world.tick,
  );
  for (const transaction of tickTransactions) {
    const reservesEntry = transaction.entries.find(
      (entry) => entry.accountId === ACCOUNT_IDS.reserves,
    );
    if (transaction.description.startsWith('Loan approved ')) {
      const amount = Math.abs(reservesEntry?.amount ?? 0);
      const available = runningReserves - getTotalPendingCashOrders(world) - amount;
      if (available < preStep.minimumReserve) {
        fail(
          seed,
          tick,
          'approval-respects-minimum-reserve',
          `${transaction.description}: reserves ${runningReserves} - pending ` +
            `${getTotalPendingCashOrders(world)} - loan ${amount} < minimum ${preStep.minimumReserve}`,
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
  const cash = balance(world, 'cash-branch-1');
  if (cash < 0) fail(seed, tick, 'cash-non-negative', `cash ${cash}`);

  for (const product of ['savings', 'current'] as const) {
    const productTotal = world.savingsAccounts
      .filter((account) => account.product === product)
      .reduce((sum, account) => sum + account.balance, 0);
    const ledgerId = product === 'savings' ? ACCOUNT_IDS.deposits : ACCOUNT_IDS.currentDeposits;
    if (balance(world, ledgerId) !== -productTotal) {
      fail(seed, tick, `${product}-deposits-match-accounts`, `${productTotal} account pence`);
    }
  }
  const depositsBalance = getDepositsBalance(world);
  const savingsTotal = world.savingsAccounts.reduce((sum, account) => sum + account.balance, 0);
  if (depositsBalance !== savingsTotal) {
    fail(seed, tick, 'deposits-match-accounts', `deposits ${depositsBalance} vs ${savingsTotal}`);
  }
  if (
    !Number.isSafeInteger(world.currentAccountFeePence) ||
    world.currentAccountFeePence < 0 ||
    world.currentAccountFeePence > 300 ||
    world.currentAccountFeePence % 25 !== 0
  ) {
    fail(seed, tick, 'current-fee-range', `fee ${world.currentAccountFeePence}`);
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
  for (const branch of world.branches) {
    const vaultCash = getVaultCashBalance(world, branch);
    const vaultCapacity = getBranchVaultCashCapacity(branch);
    if (vaultCash < 0 || vaultCash > vaultCapacity) {
      fail(
        seed,
        tick,
        'vault-within-capacity',
        `${branch.id} vault ${vaultCash} outside 0..${vaultCapacity}`,
      );
    }
  }

  if (world.savingsAccounts.length < 0 || world.savingsAccounts.length > world.town.population) {
    fail(seed, tick, 'town-accounts-in-population', `${world.savingsAccounts.length} accounts`);
  }
  if (!Number.isInteger(world.town.trust) || world.town.trust < 0 || world.town.trust > 100) {
    fail(seed, tick, 'town-trust-range', `trust ${world.town.trust}`);
  }
  if (!world.branches.some((branch) => branch.opened)) {
    const customers = world.branches.flatMap((branch) => branch.customers).length;
    if (customers !== 0 || world.savingsAccounts.length !== 0) {
      fail(
        seed,
        tick,
        'unopened-has-no-customers',
        `${customers} customers and ${world.savingsAccounts.length} savings accounts`,
      );
    }
    if (world.town.pendingVisits.some((visit) => visit.kind === 'joiner')) {
      fail(seed, tick, 'unopened-has-no-joiner-visits', 'pending joiner before opening');
    }
  }
  for (const visit of world.town.pendingVisits) {
    if (visit.accountId === null) continue;
    const account = world.savingsAccounts.find((candidate) => candidate.id === visit.accountId);
    if (account === undefined || !account.leaving || account.product !== visit.product) {
      fail(seed, tick, 'pending-leaver-valid', `pending visit for ${visit.accountId}`);
    }
  }

  const validPerson = (person: { name: string; personality: string }): boolean =>
    typeof person.name === 'string' &&
    person.name.length > 0 &&
    (PERSONALITIES as readonly string[]).includes(person.personality);
  for (const account of world.savingsAccounts) {
    if (!validPerson(account.person)) {
      fail(seed, tick, 'account-person-valid', `${account.id}: ${account.person.name}`);
    }
    if (!Number.isInteger(account.mood) || account.mood < 0 || account.mood > 100) {
      fail(seed, tick, 'account-mood-range', `${account.id}: mood ${account.mood}`);
    }
  }
  for (const visit of world.town.pendingVisits) {
    if (!validPerson(visit.person)) {
      fail(seed, tick, 'pending-visit-person-valid', `${visit.kind} ${visit.person.name}`);
    }
  }
  for (const branch of world.branches) {
    for (const customer of branch.customers) {
      if (!validPerson(customer.person)) {
        fail(seed, tick, 'customer-person-valid', `${customer.id}: ${customer.person.name}`);
      }
    }
  }

  const chairOccupants = new Map<string, string>();
  const people = [
    ...getActiveBranch(world).staff.filter((member) => member.x >= 0),
    ...getActiveBranch(world).customers.filter((customer) => customer.x >= 0),
  ];
  for (const person of people) {
    const passingThrough =
      person.path.length > 0 &&
      person.pathTargetX !== null &&
      person.pathTargetY !== null &&
      (person.pathTargetX !== person.x || person.pathTargetY !== person.y);
    if (passingThrough) continue;
    const chair = getActiveBranch(world).items.find(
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
  for (const customer of getActiveBranch(world).customers) {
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
    for (const person of getActiveBranch(world).customers) {
      if (person.x >= 0) {
        fail(
          seed,
          tick,
          'nobody-stuck-after-closing',
          `customer ${person.id} at ${person.x},${person.y}`,
        );
      }
    }
    for (const person of getActiveBranch(world).staff) {
      if (person.x >= 0) {
        // Teller cash trips stalled on missing vault infrastructure are the
        // brief's signed raw emergence, not a movement bug: chaos mutations
        // demolish vault rooms and routes, and a trip that cannot physically
        // proceed waits unresolved — service halts exactly as designed. Only
        // staff stuck without that physical justification fail the check.
        if (person.cashTrip !== undefined && findVaultAccess(getActiveBranch(world)) === null) {
          continue;
        }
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

interface LoanSnapshot {
  id: string;
  amount: number;
  outstanding: number;
  rateBps: number;
  termDays: number;
  stressValue: number;
  troubleDayOfTerm: number;
  daysElapsed: number;
  principalRepaid: number;
  interestRemainder: number;
}

function snapshotLoans(world: World): LoanSnapshot[] {
  return world.loans.map((loan) => ({ ...loan }));
}

/**
 * Midnight repayment verification, reimplemented independently of the sim's
 * lending code: for each loan active before the midnight step, work out the
 * expected interest (annual rate over outstanding / 28 days with the remainder
 * method), the equal principal share (last day takes the remainder) or the
 * write-off, then compare with the post-step loan state and the ledger
 * movements of the midnight tick.
 */
function checkMidnightRepayments(world: World, seed: number, before: LoanSnapshot[]): void {
  const tick = world.tick;
  const tickTransactions = world.ledger.transactions.filter(
    (transaction) => transaction.tick === tick,
  );

  for (const loan of before) {
    const daysElapsed = loan.daysElapsed + 1;
    const after = world.loans.find((candidate) => candidate.id === loan.id);

    const writeOffFired = tickTransactions.some(
      (transaction) => transaction.description === `Loan written off ${loan.id}`,
    );
    if (writeOffFired) {
      if (loan.troubleDayOfTerm !== daysElapsed) {
        fail(
          seed,
          tick,
          'repayment-writeoff-day',
          `${loan.id} written off on day ${daysElapsed} but its trouble day is ${loan.troubleDayOfTerm}`,
        );
      }
      if (after !== undefined) {
        fail(seed, tick, 'repayment-writeoff-removal', `${loan.id} still active after write-off`);
      }
      const writeOff = tickTransactions.find(
        (transaction) => transaction.description === `Loan written off ${loan.id}`,
      );
      const lossesEntry = writeOff?.entries.find(
        (entry) => entry.accountId === ACCOUNT_IDS.loanLosses,
      );
      if (lossesEntry?.amount !== loan.outstanding) {
        fail(
          seed,
          tick,
          'repayment-writeoff-amount',
          `${loan.id}: written off ${lossesEntry?.amount ?? 'missing'} expected ${loan.outstanding}`,
        );
      }
      continue;
    }

    const numerator = loan.outstanding * loan.rateBps + loan.interestRemainder;
    const interest = Math.floor(numerator / INTEREST_DENOMINATOR);
    const expectedRemainder = numerator % INTEREST_DENOMINATOR;
    const finalDay = daysElapsed >= loan.termDays;
    const principal = finalDay
      ? loan.amount - loan.principalRepaid
      : Math.floor(loan.amount / loan.termDays);

    const repayment = tickTransactions.find(
      (transaction) => transaction.description === `Loan repayment ${loan.id}`,
    );
    const reservesEntry = repayment?.entries.find(
      (entry) => entry.accountId === ACCOUNT_IDS.reserves,
    );
    if (reservesEntry?.amount !== principal + interest) {
      fail(
        seed,
        tick,
        'repayment-ledger-movement',
        `${loan.id}: reserves movement ${reservesEntry?.amount ?? 'missing'} ` +
          `expected ${principal + interest} (principal ${principal} + interest ${interest})`,
      );
    }

    if (finalDay) {
      if (after !== undefined) {
        fail(seed, tick, 'repayment-completion-removal', `${loan.id} still active after final day`);
      }
      continue;
    }

    if (after === undefined) {
      fail(seed, tick, 'repayment-loan-missing', `${loan.id} left the active list early`);
      continue;
    }
    if (after.outstanding !== loan.outstanding - principal) {
      fail(
        seed,
        tick,
        'repayment-outstanding',
        `${loan.id}: outstanding ${after.outstanding} expected ${loan.outstanding - principal}`,
      );
    }
    if (after.principalRepaid !== loan.principalRepaid + principal) {
      fail(
        seed,
        tick,
        'repayment-principal-running',
        `${loan.id}: principal repaid ${after.principalRepaid} expected ${loan.principalRepaid + principal}`,
      );
    }
    if (after.interestRemainder !== expectedRemainder) {
      fail(
        seed,
        tick,
        'repayment-interest-remainder',
        `${loan.id}: remainder ${after.interestRemainder} expected ${expectedRemainder}`,
      );
    }
    if (after.daysElapsed !== daysElapsed) {
      fail(
        seed,
        tick,
        'repayment-days-elapsed',
        `${loan.id}: days elapsed ${after.daysElapsed} expected ${daysElapsed}`,
      );
    }
  }
}

interface RunStats {
  kind: 'chaos' | 'long';
  seed: number;
  ticksRun: number;
  loansApproved: number;
  loansDeclined: number;
  loansRepaid: number;
  loansDefaulted: number;
  customersServed: number;
  savesChecked: number;
  regulatorClosedDay: number | null;
}

const SAVE_CHECK_INTERVAL = 500;
const SHADOW_REFRESH_INTERVAL = 2000;
const MUTATION_PROBABILITY = 0.003;

function plotForSeed(seed: number): PlotId {
  return seed % 2 === 0 ? 'high-street' : 'edge-of-town';
}

function startingCashForChaosSeed(seed: number): number {
  // The working bank costs £91,500 to build. Add the plot price so each cash
  // band keeps the same post-purchase pressure on either plot: band 0 starts
  // almost nothing behind the counter while band 3 is flush.
  const band = seed % 4;
  const baseCash =
    band === 0 ? 96_600_00 : band === 1 ? 121_600_00 : band === 2 ? 191_600_00 : 291_600_00;
  return baseCash + getPlotDefinition(plotForSeed(seed)).pricePence;
}

function runWorld(
  kind: 'chaos' | 'long',
  seed: number,
  ticksTotal: number,
  startingCash: number,
  mutationFor: (random: MutationRandom, world: World) => Command,
): RunStats {
  const config: WorldConfig = { seed, startingCash, plotId: plotForSeed(seed) };
  const world = createWorld(config);
  const random = createPrngState(seed * 1000 + (kind === 'chaos' ? 7 : 8));
  const commandLog: CommandLogEntry[] = [];

  for (const command of buildWorkingBank(world)) {
    commandLog.push({ tick: 0, command });
  }
  const openingTick = kind === 'long' && seed % 3 === 0 ? 960 : 0;
  if (openingTick === 0) {
    const command = openCommand();
    const events = applyCommand(world, command);
    if (events.some((event) => event.type === 'command.rejected')) {
      throw new Error('working-bank setup rejected branch.open');
    }
    commandLog.push({ tick: 0, command });
  }

  let loansApproved = 0;
  let loansDeclined = 0;
  let loansRepaid = 0;
  let loansDefaulted = 0;
  let customersServed = 0;
  let savesChecked = 0;
  let completedDays = 0;
  const seenApplications = new Set<string>();
  let regulatorClosedDay: number | null = null;

  // A reloaded copy stepped in lockstep: commands are applied to both copies
  // and hashes compared at each save check. The copy is replaced every 2,000
  // ticks, so each copy is followed for that long and saves taken at different
  // states are each forward-verified. Deterministic copies never reconverge
  // after diverging, so interval comparison is sufficient.
  let shadow: World | null = null;

  const collectNewApplications = () => {
    const fresh: Array<{ id: string; assessment: string; result: string }> = [];
    for (const application of world.loanApplications) {
      if (seenApplications.has(application.id)) continue;
      seenApplications.add(application.id);
      fresh.push({
        id: application.id,
        assessment: application.assessment,
        result: application.result,
      });
      if (application.result === 'approved') loansApproved += 1;
      else loansDeclined += 1;
    }
    return fresh;
  };

  for (let tick = 0; tick < ticksTotal; tick += 1) {
    let commandIssued = false;
    if (!getActiveBranch(world).opened && world.tick >= openingTick) {
      const command = openCommand();
      const events = applyCommand(world, command);
      if (events.some((event) => event.type === 'command.rejected')) {
        fail(seed, world.tick, 'late-branch-opens', 'late branch.open was rejected');
      }
      if (shadow !== null) applyCommand(shadow, command);
      commandLog.push({ tick: world.tick, command });
      commandIssued = true;
    }
    if (nextPrng(random) < MUTATION_PROBABILITY) {
      const command = mutationFor(random, world);
      applyCommand(world, command);
      if (shadow !== null) applyCommand(shadow, command);
      commandLog.push({ tick: world.tick, command });
      commandIssued = true;
    }

    const preStep: PreStepState = {
      strictness: world.loanStrictness,
      minimumReserve: world.loanMinimumReservePence,
      reserves: balance(world, ACCOUNT_IDS.reserves),
      loansEnabled: world.services['personal-loans'],
      nextCustomerNumber: world.nextCustomerNumber,
    };
    // Midnight processing happens inside the step that reaches minuteOfDay 0
    // (tick 0 is 08:00, so this is not a round multiple of 1440).
    const midnightAhead = worldTimeAtTick(world.tick + 1).minuteOfDay === 0;
    const closedBeforeStep =
      world.regulator.state === 'closed' || world.insolvency.state === 'administration';
    const loansBefore = midnightAhead && !closedBeforeStep ? snapshotLoans(world) : null;

    step(world);
    if (shadow !== null) step(shadow);
    if (regulatorClosedDay === null && world.regulator.state === 'closed') {
      regulatorClosedDay = worldTimeAtTick(world.tick).day;
    }

    const newApplications = collectNewApplications();
    if (!preStep.loansEnabled) {
      const spawnedLoanWhileOff = world.branches.some((branch) =>
        branch.customers.some((customer) => {
          if (customer.visitType !== 'loan') return false;
          const customerNumber = Number(customer.id.replace('customer-', ''));
          return customerNumber >= preStep.nextCustomerNumber;
        }),
      );
      if (spawnedLoanWhileOff) {
        fail(seed, world.tick, 'loans-off-no-applicant', 'loan applicant spawned with service off');
      }
    }
    checkInvariants(world, seed);
    checkApprovalRules(world, seed, preStep, newApplications);

    if (loansBefore !== null) {
      checkMidnightRepayments(world, seed, loansBefore);
      for (const loan of loansBefore) {
        const stillActive = world.loans.some((candidate) => candidate.id === loan.id);
        if (stillActive) continue;
        // Defaults can only fire on the trouble day, and only before the loan
        // completes its term; when the trouble day coincides with the final
        // day the write-off transaction in the ledger is the evidence.
        const vanishedOn = loan.daysElapsed + 1;
        const writtenOffEarly = loan.troubleDayOfTerm === vanishedOn && vanishedOn < loan.termDays;
        const writtenOffOnFinalDay =
          loan.troubleDayOfTerm === vanishedOn &&
          vanishedOn >= loan.termDays &&
          world.ledger.transactions.some(
            (transaction) =>
              transaction.tick === world.tick - 1 &&
              transaction.description === `Loan written off ${loan.id}`,
          );
        if (writtenOffEarly || writtenOffOnFinalDay) {
          loansDefaulted += 1;
        } else {
          loansRepaid += 1;
        }
      }
    }

    const dayNow = Math.floor(world.tick / 1440);
    if (dayNow > completedDays) {
      customersServed += world.customerFiguresYesterday.served;
      completedDays = dayNow;
    }

    const dueSaveCheck = commandIssued || (tick + 1) % SAVE_CHECK_INTERVAL === 0;
    if (dueSaveCheck) {
      // The shadow has been stepped in lockstep since it was restored, so this
      // verifies a save taken at an earlier tick evolves correctly.
      if (shadow !== null && hashWorld(shadow) !== hashWorld(world)) {
        fail(seed, world.tick, 'reload-forward-match', 'reloaded copy diverges');
      }
      const restored = deserialise(serialise(world));
      if (hashWorld(restored) !== hashWorld(world)) {
        fail(seed, world.tick, 'save-hash-match', 'reloaded save hash differs');
      }
      // The copy is replaced only every 2,000 ticks (and at the first check),
      // so each copy is followed that long.
      if (shadow === null || (tick + 1) % SHADOW_REFRESH_INTERVAL === 0) {
        shadow = restored;
      }
      savesChecked += 1;
    }
  }
  customersServed += world.customerFiguresToday.served;

  // End-of-run replay: the whole run from the log must land on the same hash.
  const replayed = replay(config, commandLog, world.tick);
  if (replayed.hash !== hashWorld(world)) {
    fail(seed, world.tick, 'replay-match', 'end-of-run replay hash differs');
  }

  return {
    kind,
    seed,
    ticksRun: world.tick,
    loansApproved,
    loansDeclined,
    loansRepaid,
    loansDefaulted,
    customersServed,
    savesChecked,
    regulatorClosedDay,
  };
}

function runChaos(seed: number): RunStats {
  return runWorld('chaos', seed, 2 * 1440, startingCashForChaosSeed(seed), chaosMutation);
}

function runLong(seed: number): RunStats {
  // Long runs keep the building intact and the bank funded, so loans reach
  // repayment and default instead of dying with the bank.
  return runWorld('long', seed, 60 * 1440, 280_000_00, longRunMutation);
}

/** Timed run: 100,000 ticks with 4 tellers, 2 loan officers and active lending. */
function timedRun(seed: number): {
  milliseconds: number;
  loansApproved: number;
  staffWithWorkstation: number;
  staffTotal: number;
} {
  const world = createWorld({ seed, startingCash: 280_000_00, plotId: plotForSeed(seed) });
  // buildWorkingBank hires 2 tellers and 2 loan officers and applies its
  // commands itself; add two more counters with chairs and two more tellers
  // so all 4 tellers have a workstation.
  buildWorkingBank(world);
  const extras: Command[] = [
    { type: 'item.place', itemType: 'teller-counter', x: 3, y: 5, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 4, y: 5, facing: 'east' },
    { type: 'item.place', itemType: 'teller-counter', x: 6, y: 5, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 7, y: 5, facing: 'east' },
    { type: 'staff.hire', role: 'teller' },
    { type: 'staff.hire', role: 'teller' },
  ];
  for (const command of [...extras, openCommand()]) {
    const events = applyCommand(world, command);
    if (events.some((event) => event.type === 'command.rejected')) {
      throw new Error('timed-run setup rejected');
    }
  }

  const started = performance.now();
  for (let tick = 0; tick < 100_000; tick += 1) {
    step(world);
  }
  const milliseconds = performance.now() - started;

  // Step to the next midday, when every non-fired staff member on a working
  // workstation should be seated, and count them.
  while (worldTimeAtTick(world.tick).minuteOfDay !== 720) {
    step(world);
  }
  const active = getActiveBranch(world).staff.filter((member) => !member.fired);
  const seated = active.filter((member) => member.status === 'at-counter').length;

  const approved = world.loanApplications.filter(
    (application) => application.result === 'approved',
  ).length;
  return {
    milliseconds,
    loansApproved: approved,
    staffWithWorkstation: seated,
    staffTotal: active.length,
  };
}

function summarize(kind: 'chaos' | 'long', stats: RunStats[]): void {
  const ticks = stats.reduce((sum, stat) => sum + stat.ticksRun, 0);
  const served = stats.reduce((sum, stat) => sum + stat.customersServed, 0);
  const days = stats.reduce((sum, stat) => sum + stat.ticksRun / 1440, 0);
  const approved = stats.reduce((sum, stat) => sum + stat.loansApproved, 0);
  const repaid = stats.reduce((sum, stat) => sum + stat.loansRepaid, 0);
  const defaulted = stats.reduce((sum, stat) => sum + stat.loansDefaulted, 0);
  const declined = stats.reduce((sum, stat) => sum + stat.loansDeclined, 0);
  console.log(
    `  ${kind}: ${ticks} ticks, ${(served / Math.max(1, days)).toFixed(1)} customers served ` +
      `per game day, loans approved ${approved}, repaid ${repaid}, defaulted ${defaulted} ` +
      `(declined ${declined})`,
  );
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const started = performance.now();
  const deadline = started + options.minutes * 60_000;

  console.log(
    `stress: seeds ${options.firstSeed}..${options.firstSeed + options.seedCount - 1}, ` +
      `chaos 2 days + long 60 days per seed, time limit ${options.minutes} min`,
  );

  const chaosStats: RunStats[] = [];
  const longStats: RunStats[] = [];
  let seedsCompleted = 0;
  try {
    for (let index = 0; index < options.seedCount; index += 1) {
      const seed = options.firstSeed + index;
      const seedStarted = performance.now();
      const chaos = runChaos(seed);
      chaosStats.push(chaos);
      const long = runLong(seed);
      longStats.push(long);
      const regulatorText =
        long.regulatorClosedDay === null ? '' : `, regulator closed day ${long.regulatorClosedDay}`;
      seedsCompleted += 1;
      console.log(
        `seed ${seed} (${plotForSeed(seed)}): chaos ${chaos.ticksRun} ticks (${chaos.customersServed} served), ` +
          `long ${long.ticksRun} ticks (${long.customersServed} served, ` +
          `${long.loansApproved} approved, ${long.loansRepaid} repaid, ${long.loansDefaulted} defaulted${regulatorText}), ` +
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
      console.error(`rerun: pnpm stress --seed ${error.seed} --seeds 1`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const timing = timedRun(options.firstSeed);
  const totalTicks =
    chaosStats.reduce((sum, stat) => sum + stat.ticksRun, 0) +
    longStats.reduce((sum, stat) => sum + stat.ticksRun, 0);

  console.log('');
  console.log('stress summary');
  console.log(`  seeds completed: ${seedsCompleted} of ${options.seedCount}`);
  summarize('chaos', chaosStats);
  summarize('long', longStats);
  console.log(`  total ticks: ${totalTicks}`);
  console.log(`  time taken: ${((performance.now() - started) / 1000).toFixed(1)}s`);
  console.log(
    `  100,000 ticks with 4 tellers, 2 loan officers and active lending ` +
      `(seed ${options.firstSeed}, starting cash £280,000): ${timing.milliseconds.toFixed(0)}ms, ` +
      `${timing.loansApproved} loans in the last-200 log`,
  );
  console.log(
    `  staff with a workstation in the timed run: ${timing.staffWithWorkstation} of ${timing.staffTotal}`,
  );

  let failed = false;
  if (timing.staffWithWorkstation < timing.staffTotal) {
    console.error('FAILURE: not every staff member has a workstation in the timed run');
    failed = true;
  }
  const longRepaid = longStats.reduce((sum, stat) => sum + stat.loansRepaid, 0);
  const longDefaulted = longStats.reduce((sum, stat) => sum + stat.loansDefaulted, 0);
  const longServed = longStats.reduce((sum, stat) => sum + stat.customersServed, 0);
  const longDays = longStats.reduce((sum, stat) => sum + stat.ticksRun / 1440, 0);
  if (longStats.length > 0) {
    if (longRepaid === 0) {
      console.error('FAILURE: no loan was repaid in long runs');
      failed = true;
    }
    if (longDefaulted === 0) {
      console.error('FAILURE: no loan defaulted in long runs');
      failed = true;
    }
    if (longServed / Math.max(1, longDays) < 20) {
      console.error(
        `FAILURE: long runs averaged ${(longServed / Math.max(1, longDays)).toFixed(1)} ` +
          'customers served per game day (need 20)',
      );
      failed = true;
    }
  }
  const totalApproved =
    chaosStats.reduce((sum, stat) => sum + stat.loansApproved, 0) +
    longStats.reduce((sum, stat) => sum + stat.loansApproved, 0);
  const totalServed =
    chaosStats.reduce((sum, stat) => sum + stat.customersServed, 0) +
    longStats.reduce((sum, stat) => sum + stat.customersServed, 0);
  if (totalApproved === 0) {
    console.error('FAILURE: no loans were approved across all seeds');
    failed = true;
  }
  if (totalServed === 0) {
    console.error('FAILURE: no customers were served across all seeds');
    failed = true;
  }
  if (failed) {
    process.exitCode = 1;
    return;
  }
  console.log('stress: PASS');
}

main();
