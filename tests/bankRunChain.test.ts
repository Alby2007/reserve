import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  RIVAL_RULES,
  applyCommand,
  BANK_RUN_RULES,
  createWorld,
  getCashBalance,
  getNetWorthBalance,
  postTransaction,
  step,
  toMoney,
  vaultCashAccountId,
  worldTimeAtTick,
  type ActiveLoan,
  type Command,
  type SimEvent,
  type World,
} from '@reserve/sim';

function post(world: World, entries: Array<{ accountId: string; amount: number }>): void {
  const result = postTransaction(
    world.ledger,
    world.tick,
    'Bank-run chain adjustment',
    entries.map((entry) => ({ ...entry, amount: toMoney(entry.amount) })),
  );
  expect(result.ok).toBe(true);
}

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined && rejection.type === 'command.rejected') {
    throw new Error(`unexpected rejection: ${rejection.reason}`);
  }
}

function buildOperatingBank(world: World, extraTellers: number): void {
  const branchId = 'branch-1';
  const commands: Command[] = [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7, branchId },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5, branchId },
    { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5, branchId },
    { type: 'build.door', x: 4, y: 7, branchId },
    { type: 'build.vault-door', x: 7, y: 4, branchId },
    { type: 'build.door', x: 16, y: 5, branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east', branchId },
    ...(extraTellers > 0
      ? ([
          { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east', branchId },
          { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east', branchId },
        ] as Command[])
      : []),
    { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall', branchId },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 18, y: 3, facing: 'north', branchId },
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault', branchId },
    { type: 'room.assign', x: 16, y: 3, roomType: 'office', branchId },
    { type: 'staff.hire', role: 'teller', branchId },
    ...Array.from(
      { length: Math.max(0, extraTellers) },
      () => ({ type: 'staff.hire', role: 'teller', branchId }) as const,
    ),
    { type: 'staff.hire', role: 'loan-officer', branchId },
    { type: 'branch.open', branchId },
    { type: 'service.set', service: 'personal-loans', enabled: true },
  ];
  for (const command of commands) send(world, command);
}

function addLoan(world: World, id: string, outstanding: number, doomed: boolean): void {
  post(world, [
    { accountId: ACCOUNT_IDS.loans, amount: outstanding },
    { accountId: ACCOUNT_IDS.reserves, amount: 0 - outstanding },
  ]);
  const loan: ActiveLoan = {
    id,
    amount: toMoney(outstanding),
    outstanding: toMoney(outstanding),
    rateBps: 0,
    termDays: 1_000_000,
    assessment: 'high',
    approvedDay: 1,
    interestRemainder: 0,
    stressValue: doomed ? 0 : 1,
    troubleDayOfTerm: doomed ? 3 : 999,
    baseDefaultChance: doomed ? 0.5 : 0,
    recoveryMeans: 0.5,
    recoveryNoise: 0.5,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: null,
    pricingBand: 'high',
  };
  world.loans.push(loan);
  world.nextLoanNumber += 1;
}

function addAccount(world: World, id: string, balancePence: number, index: number): void {
  // The panic wave needs worrier account holders, and the register supplies
  // them: the scenario owns the first `accounts` worriers in the town rather
  // than inventing people. The account snapshot is the resident's own person,
  // exactly as a real opening would record it.
  const worriers = world.town.residents.filter(
    (resident) => resident.person.personality === 'worrier',
  );
  const owner = worriers[index];
  if (owner === undefined) {
    throw new Error(
      `fewer than ${index + 1} worriers in the register — the panic wave depends on them`,
    );
  }
  owner.bank = 'you';
  world.savingsAccounts.push({
    id,
    product: 'savings',
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood: 70,
    balance: toMoney(balancePence),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    leaving: false,
  });
}

export interface ChainResult {
  world: World;
  /** One line per simulated day, for the report. */
  log: string[];
  /** Ordered interesting events with the day they fired. */
  chainEvents: Array<{ day: number; type: string }>;
  /** First day a withdrawal was refused, if any. */
  firstRefusalDay: number | null;
  /** First day the run state went active, if any. */
  runActiveDay: number | null;
  /** Trust on each midnight, by day. */
  trustByDay: Map<number, number>;
}

/**
 * The reckless-bank scenario. A thinly capitalised bank with a history (trust
 * 36 — panic terms are still dormant, with only a couple of points of slack
 * against a 10-point lender-call hit) lends recklessly: four high-band loans,
 * two doomed to default on day 3, and a maximum draw
 * against them. The player never repays the call. The vault is stocked so the
 * bank serves normally until the real trouble starts; most spare cash is
 * parked in equipment so net worth survives the loan losses but the cash
 * buffer stays thin enough for a run to drain.
 */
function runChainScenario(options: {
  cashLeftPence: number;
  tellers: number;
  days?: number;
}): ChainResult {
  const accounts = 200;
  const balance = 100_000;
  const loanSize = 2_000_000;
  const world = createWorld({
    seed: 23,
    regulatorEnabled: false,
    startingCash: 20_000_000,
  });
  buildOperatingBank(world, options.tellers - 1);
  world.regulator.hasTakenDeposit = true;
  world.town.trust = 36;
  for (let index = 0; index < accounts; index += 1) {
    addAccount(world, `acct-${index}`, balance, index);
  }
  post(world, [
    { accountId: ACCOUNT_IDS.reserves, amount: accounts * balance },
    { accountId: ACCOUNT_IDS.deposits, amount: -accounts * balance },
  ]);
  addLoan(world, 'loan-1', loanSize, false);
  addLoan(world, 'loan-2', loanSize, false);
  addLoan(world, 'loan-3', loanSize, true);
  addLoan(world, 'loan-4', loanSize, true);
  send(world, { type: 'reserves.borrow', amountPence: 2_400_000 });
  // The first review is pinned to day 8 as scenario choreography: after the
  // doomed loans have written off and shrunk the security, before the run's
  // insolvency clock can pre-empt the lender. The natural fourteen-day term
  // would race the deposit drain unpredictably — which midnight lands first
  // is chaos, not mechanism — while everything the review then does (the
  // call, the deadline, the seizure) is the real machinery either way.
  world.emergencyLender.dueDay = 8;
  // The loan book in this scenario is the four fixture loans and nothing
  // else: organic lending would re-inflate the security with noise the chain
  // never meant to test, so the officer's service stays off here. The deposit
  // side of the branch runs exactly as before.
  send(world, { type: 'service.set', service: 'personal-loans', enabled: false });
  // The loan-market inputs are pinned for the same reason the rival's
  // reactions are frozen below: the chain is calibrated choreography, and
  // loan demand is pure noise in it — yet market activation reads the
  // cheaper of the two banks' advertised low rates every tick, and the
  // per-tick application rolls consume the shared town stream. When the
  // society's normal rates moved with the Castlegate-lends tuning, the
  // demand noise reshuffled every downstream draw and the calibrated
  // deadline race flipped. Pinning both sides keeps the noise constant —
  // the values are the ones the scenario was calibrated against, and the
  // pin is what the freeze comment already promises.
  world.loanRatesBps.low = 700;
  world.town.rivalLoanRatesBps = { low: 650, medium: 850 };
  const move = getCashBalance(world) - options.cashLeftPence;
  if (move > 0) {
    post(world, [
      { accountId: ACCOUNT_IDS.equipment, amount: move },
      { accountId: ACCOUNT_IDS.reserves, amount: 0 - move },
    ]);
  }
  post(world, [
    { accountId: vaultCashAccountId(world.branches[0]), amount: options.cashLeftPence },
    { accountId: ACCOUNT_IDS.reserves, amount: 0 - options.cashLeftPence },
  ]);
  // The standing policy keeps a meaningful share of the buffer physically in
  // the vault — the original fixed £3,000-£6,000 bands were calibrated when
  // the counter's withdrawal traffic was a stream of small holder draws that
  // a thin vault trickle could keep up with. Resident money changed the mix:
  // the stress case is now a wave of full-balance closures, and a vault
  // restocked only in £6,000 slices cannot physically supply it — the bank
  // would refuse payment while its reserves sit full off-site, which is a
  // logistics artifact of the fixture rather than the thin-buffer story the
  // chain is about. A quarter-to-half band is what a bank treating this
  // buffer as its operating float would actually hold.
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: Math.floor(options.cashLeftPence / 4),
    maxVaultPence: Math.floor(options.cashLeftPence / 2),
  });

  const log: string[] = [];
  const chainEvents: Array<{ day: number; type: string }> = [];
  const trustByDay = new Map<number, number>();
  let firstRefusalDay: number | null = null;
  let runActiveDay: number | null = null;
  const endDay = options.days ?? 40;
  let day = worldTimeAtTick(world.tick).day;
  while (
    day < endDay &&
    world.insolvency.state !== 'administration' &&
    world.regulator.state !== 'closed'
  ) {
    const events: SimEvent[] = step(world);
    const now = worldTimeAtTick(world.tick);
    for (const event of events) {
      if (
        event.type.includes('lender') ||
        event.type.includes('insolvency') ||
        event.type.includes('written-off')
      ) {
        chainEvents.push({ day: now.day, type: event.type });
      }
    }
    if (firstRefusalDay === null && world.customerFiguresToday.withdrawalsRefused > 0) {
      firstRefusalDay = now.day;
    }
    if (runActiveDay === null && world.bankRun.active) {
      runActiveDay = now.day;
    }
    if (now.day !== day) {
      day = now.day;
      trustByDay.set(day, world.town.trust);
      const yesterday = world.customerFiguresYesterday;
      log.push(
        `day ${day}: trust ${world.town.trust} leavers ${world.town.lastNightLeavers} ` +
          `run ${world.bankRun.active ? 'ON' : 'off'} peak ${world.closingQueuePeakYesterday} ` +
          `ref/served ${yesterday.withdrawalsRefused}/${yesterday.withdrawalsServed} ` +
          `cash £${Math.round(getCashBalance(world) / 100)} nw £${Math.round(getNetWorthBalance(world) / 100)} ` +
          `accts ${world.savingsAccounts.length}`,
      );
    }
  }
  return { world, log, chainEvents, firstRefusalDay, runActiveDay, trustByDay };
}

// The run chain is about cash, queues and trust; the rival is noise in it.
// Freeze Castlegate's reactions so the scenario plays out as tuned, and
// restore the shared rules object afterwards for other files in the worker.
const frozenRivalRules = {
  reviewActChance: RIVAL_RULES.reviewActChance,
  offerNightlyChance: RIVAL_RULES.offerNightlyChance,
  partMoveNightlyChance: RIVAL_RULES.partMoveNightlyChance,
};

beforeAll(() => {
  RIVAL_RULES.reviewActChance = 0;
  RIVAL_RULES.offerNightlyChance = 0;
  RIVAL_RULES.partMoveNightlyChance = 0;
});

afterAll(() => {
  RIVAL_RULES.reviewActChance = frozenRivalRules.reviewActChance;
  RIVAL_RULES.offerNightlyChance = frozenRivalRules.offerNightlyChance;
  RIVAL_RULES.partMoveNightlyChance = frozenRivalRules.partMoveNightlyChance;
});

describe('bank runs: the whole chain', () => {
  it('runs from bad news through queues, a wave, empty tills and refusals to administration', () => {
    const result = runChainScenario({ cashLeftPence: 2_500_000, tellers: 1 });
    if (process.env['RUN_CHAIN_LOG'] !== undefined) console.log(result.log.join('\n'));

    const first = (type: string): number =>
      result.chainEvents.find((event) => event.type === type)?.day ?? -1;

    // The news: bad loans shrink the security, the call is not met, loans are taken.
    expect(first('loan.written-off')).toBeGreaterThanOrEqual(3);
    expect(first('lender.called')).toBeGreaterThan(first('loan.written-off'));
    expect(first('lender.loans-taken')).toBeGreaterThan(first('lender.called'));

    // Then the queue and the wave: the run state activates after the news.
    expect(result.runActiveDay).not.toBeNull();
    expect(result.runActiveDay!).toBeGreaterThan(first('lender.loans-taken'));

    // Trust collapses only after the queue amplifier has had its say.
    const trustAtTaken = result.trustByDay.get(first('lender.loans-taken') + 1);
    expect(trustAtTaken).toBeDefined();
    expect(trustAtTaken!).toBeGreaterThan(0);
    expect(Math.min(...result.trustByDay.values())).toBe(0);

    // Cash runs out, withdrawals are refused for lack of it, and only then
    // does the insolvency warning arrive — while net worth is still positive.
    expect(result.firstRefusalDay).not.toBeNull();
    expect(first('insolvency.warned')).toBeGreaterThan(first('lender.loans-taken'));
    expect(first('insolvency.warned')).toBeGreaterThanOrEqual(result.firstRefusalDay!);
    expect(getNetWorthBalance(result.world)).toBeGreaterThan(0);
    expect(first('insolvency.administration')).toBeGreaterThan(first('insolvency.warned'));
    expect(result.world.insolvency.state).toBe('administration');
  }, 30_000);

  it('lets the same bank survive with a healthy cash buffer and enough tellers', () => {
    const result = runChainScenario({ cashLeftPence: 8_000_000, tellers: 2, days: 40 });
    if (process.env['RUN_CHAIN_LOG'] !== undefined) console.log(result.log.join('\n'));

    const types = result.chainEvents.map((event) => event.type);
    // The same news lands.
    expect(types).toContain('lender.called');
    expect(types).toContain('lender.loans-taken');
    // The wave of leavers is real — several a night at its peak, draining a
    // third of the cash — but two tellers keep the closing queue short, so
    // fear never amplifies it and the run state may never even trigger.
    const peakLeavers = Math.max(
      ...result.log.map((line) => Number(/leavers (\d+)/.exec(line)?.[1] ?? 0)),
    );
    expect(peakLeavers).toBeGreaterThanOrEqual(5);
    expect(result.firstRefusalDay).toBeNull();
    expect(types).not.toContain('insolvency.warned');
    expect(types).not.toContain('insolvency.administration');
    expect(result.world.insolvency.state).toBe('none');
    expect(result.world.bankRun.active).toBe(false);
    expect(result.world.savingsAccounts.length).toBeGreaterThan(100);
  }, 30_000);

  it('keeps the starting values in BANK_RUN_RULES as the brief lists them', () => {
    expect(BANK_RUN_RULES.trustCostNoticeServed).toBe(8);
    expect(BANK_RUN_RULES.trustCostLenderCalled).toBe(10);
    expect(BANK_RUN_RULES.trustCostLoansTaken).toBe(15);
    expect(BANK_RUN_RULES.trustCostInsolvencyWarned).toBe(20);
    expect(BANK_RUN_RULES.queueThreshold).toBe(6);
    expect(BANK_RUN_RULES.queueTrustCostPerPerson).toBe(2);
    expect(BANK_RUN_RULES.queueTrustCostCapPerNight).toBe(15);
    expect(BANK_RUN_RULES.leaverCapShareNormal).toBeCloseTo(0.15);
    expect(BANK_RUN_RULES.leaverCapShareAtZeroTrust).toBeCloseTo(0.3);
    expect(BANK_RUN_RULES.leaverCapTrustFloor).toBe(20);
  });
});
