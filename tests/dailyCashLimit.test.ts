import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getActiveBranch,
  getVaultCashBalance,
  hashWorld,
  postTransaction,
  serialise,
  deserialise,
  step,
  toMoney,
  worldTimeAtTick,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch } from './helpers/m5Branches.js';
import { allocateResidentOwner, joinerVisitFor } from './helpers/residents.js';

function stepToMinute(world: World, minuteOfDay: number): void {
  while (worldTimeAtTick(world.tick).minuteOfDay !== minuteOfDay) step(world);
}

function stepUntil(world: World, predicate: () => boolean, maxTicks: number): boolean {
  const end = world.tick + maxTicks;
  while (world.tick < end) {
    step(world);
    if (predicate()) return true;
  }
  return false;
}

/**
 * A small operating bank with one account, mirroring the notice lifecycle
 * fixture: direct pending-visit injection is the only deterministic way to
 * engineer exact withdrawals; the visit itself plays through the real
 * service path.
 */
function fixtureWorld(options: {
  balancePence: number;
  leaving?: boolean;
  notice?: boolean;
}): World {
  const world = createWorld({ seed: 5, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  if (options.notice === true) {
    applyCommand(world, {
      type: 'cash.set-notice-threshold',
      enabled: true,
      thresholdPence: 200_000,
      branchId: 'branch-1',
    });
  }
  const result = postTransaction(world.ledger, world.tick, 'Test deposit', [
    { accountId: 'cash-branch-1', amount: toMoney(options.balancePence) },
    { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-options.balancePence) },
  ]);
  expect(result.ok).toBe(true);
  // The vault carries well more than the test balance: these tests exercise
  // the limit, never cash logistics, so cash starvation must never interfere.
  postTransaction(world.ledger, world.tick, 'Extra vault float', [
    { accountId: 'cash-branch-1', amount: toMoney(2_000_000) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-2_000_000) },
  ]);
  const owner = allocateResidentOwner(world);
  world.savingsAccounts.push({
    id: 'account-1',
    product: 'savings',
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood: 70,
    balance: toMoney(options.balancePence),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    leaving: options.leaving ?? false,
  });
  // The manual push bypasses the opening path, so the id counter must be
  // bumped by hand: serialization rejects a counter that does not exceed
  // every existing account number.
  world.nextSavingsAccountNumber = 2;
  return world;
}

// Town pending visits carry no amount: a leaver visit always closes for the
// full balance at spawn, which is exactly the deterministic large-withdrawal
// path these tests need. Partial organic withdrawals are covered separately.
function injectLeaverVisit(world: World, minute = 9 * 60 + 5): void {
  // The visit mirrors what midnight scheduling writes for a real leaver: the
  // account's own resident and person copy.
  const account = world.savingsAccounts.find((candidate) => candidate.id === 'account-1');
  const owner = world.town.residents.find((resident) => resident.id === account?.residentId);
  if (account === undefined || owner === undefined) throw new Error('fixture account missing');
  world.town.pendingVisits.push({
    kind: 'leaver',
    product: 'savings',
    accountId: 'account-1',
    residentId: owner.id,
    person: { ...owner.person },
    minute,
  });
}

function enableLimit(world: World, limitPence = 50_000): void {
  const events = applyCommand(world, {
    type: 'cash.set-daily-limit',
    enabled: true,
    limitPence,
  });
  expect(events.some((event) => event.type === 'command.accepted')).toBe(true);
}

describe('cash.set-daily-limit validation', () => {
  it('defaults to disabled', () => {
    const world = createWorld({ seed: 1 });
    expect(world.dailyCashLimit.enabled).toBe(false);
  });

  it('accepts £500 and emits the event', () => {
    const world = fixtureWorld({ balancePence: 100_000 });
    const events = applyCommand(world, {
      type: 'cash.set-daily-limit',
      enabled: true,
      limitPence: 50_000,
    });
    expect(world.dailyCashLimit).toEqual({ enabled: true, limitPence: 50_000 });
    const event = events.find((e) => e.type === 'cash.daily-limit-set');
    expect(event).toMatchObject({ enabled: true, limitPence: 50_000, trustCostApplied: true });
  });

  it.each([
    [49_999, 'multiple of £100'],
    [5_000, 'multiple of £100'],
    [50_500, 'multiple of £100'],
    [0, 'at least £100'],
    [1_100_000, 'at most £10,000'],
  ])('rejects %ip with a reason mentioning %s', (limitPence, reasonPart) => {
    const world = fixtureWorld({ balancePence: 100_000 });
    const before = hashWorld(world);
    const events = applyCommand(world, { type: 'cash.set-daily-limit', enabled: true, limitPence });
    expect(events.some((event) => event.type === 'command.rejected')).toBe(true);
    const rejection = events.find((event) => event.type === 'command.rejected');
    expect(JSON.stringify(rejection)).toContain(reasonPart);
    expect(world.dailyCashLimit.enabled).toBe(false);
    expect(hashWorld(world)).toBe(before);
  });
});

describe('the limit at the counter', () => {
  it('caps a close, serves it, counts limited not refused, and the account stays open and leaving', () => {
    const world = fixtureWorld({ balancePence: 300_000, leaving: true });
    stepToMinute(world, 8 * 60);
    enableLimit(world, 50_000);
    injectLeaverVisit(world);
    const served = stepUntil(
      world,
      () =>
        world.customerFiguresToday.withdrawalsServed > 0 ||
        world.customerFiguresToday.withdrawalsRefused > 0,
      2 * 1440,
    );
    expect(served).toBe(true);
    expect(world.customerFiguresToday.withdrawalsServed).toBe(1);
    expect(world.customerFiguresToday.withdrawalsLimited).toBe(1);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(0);
    // £500 of the £3,000 closure was paid; the account stays open and leaving.
    const account = world.savingsAccounts.find((a) => a.id === 'account-1')!;
    expect(account.balance).toBe(300_000 - 50_000);
    expect(account.cashPaidTodayPence).toBe(50_000);
    expect(account.leaving).toBe(true);
    expect(world.customerFiguresToday.accountsClosed).toBe(0);
  });

  it('is per account per day: a second visit the same day has nothing left, and midnight resets it', () => {
    const world = fixtureWorld({ balancePence: 300_000, leaving: true });
    stepToMinute(world, 8 * 60);
    enableLimit(world, 50_000);
    injectLeaverVisit(world, 9 * 60 + 5);
    const first = stepUntil(
      world,
      () => world.customerFiguresToday.withdrawalsServed > 0,
      2 * 1440,
    );
    expect(first).toBe(true);
    const account = world.savingsAccounts.find((a) => a.id === 'account-1')!;
    expect(account.cashPaidTodayPence).toBe(50_000);
    const balanceAfterFirst = account.balance;
    // A second leaver visit the same day: the £500 allowance is spent, so
    // nothing more can be paid whatever the customer asks for.
    injectLeaverVisit(world, 14 * 60);
    // A zero-remaining visit is still served — the cap leaves nothing to pay —
    // so it shows up as limited, not as a fresh payment.
    const second = stepUntil(world, () => world.customerFiguresToday.withdrawalsLimited > 1, 1440);
    expect(second).toBe(true);
    expect(account.balance).toBe(balanceAfterFirst);
    expect(account.cashPaidTodayPence).toBe(50_000);
    // Midnight starts a clean slate.
    stepToMinute(world, 8 * 60);
    expect(account.cashPaidTodayPence).toBe(0);
  });

  it('pays a closure in instalments over several days and closes at zero', () => {
    const world = fixtureWorld({ balancePence: 120_000, leaving: true });
    stepToMinute(world, 8 * 60);
    enableLimit(world, 50_000);
    injectLeaverVisit(world);
    // £500 a day against £1,200: paid down over at least three visit-days,
    // then the balance reaches zero and the account closes.
    const closed = stepUntil(
      world,
      () => !world.savingsAccounts.some((a) => a.id === 'account-1'),
      8 * 1440,
    );
    expect(closed).toBe(true);
  });

  it('a big withdrawal never pays more than the remaining allowance', () => {
    // Non-leaving savers with fat balances and injected big withdrawals: the
    // mechanism under test is the cap at the counter, not the rarity of big
    // purchases, so the visits are scheduled directly — the same shape the
    // midnight money planner writes. Whatever the size of the request, the
    // counter can never hand over more than the cap that day.
    const world = fixtureWorld({ balancePence: 500_000 });
    for (let index = 1; index < 5; index += 1) {
      const extraOwner = allocateResidentOwner(world);
      world.savingsAccounts.push({
        id: `account-${index + 1}`,
        product: 'savings',
        openedDay: 1,
        residentId: extraOwner.id,
        person: { ...extraOwner.person },
        mood: 70,
        balance: toMoney(500_000),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
    }
    world.nextSavingsAccountNumber = 6;
    stepToMinute(world, 8 * 60);
    // Big withdrawals run into thousands of pounds, so the £100 minimum cap
    // bites on every single one of them.
    enableLimit(world, 10_000);
    let sawLimited = false;
    for (let day = 0; day < 3; day += 1) {
      world.savingsAccounts.forEach((account, index) => {
        world.town.pendingVisits.push({
          kind: 'savings-withdrawal',
          product: 'savings',
          accountId: account.id,
          residentId: account.residentId,
          person: { ...account.person },
          minute: 9 * 60 + index * 10,
          amountPence: 200_000 + index * 50_000,
        });
      });
      const endOfDay = world.tick - (world.tick % 1440) + 1440;
      while (world.tick < endOfDay) {
        step(world);
        for (const account of world.savingsAccounts) {
          expect(account.cashPaidTodayPence).toBeLessThanOrEqual(10_000);
        }
        if (world.customerFiguresToday.withdrawalsLimited > 0) sawLimited = true;
      }
    }
    // Three days of big withdrawals across five savers: the cap bit.
    expect(sawLimited).toBe(true);
  });

  it('applies before notice: a capped amount below the threshold makes no booking', () => {
    const world = fixtureWorld({ balancePence: 500_000, notice: true, leaving: true });
    stepToMinute(world, 8 * 60);
    enableLimit(world, 50_000); // £500 cap, notice threshold £2,000
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    const served = stepUntil(
      world,
      () =>
        world.customerFiguresToday.withdrawalsServed > 0 ||
        world.customerFiguresToday.withdrawalsBooked > 0,
      2 * 1440,
    );
    expect(served).toBe(true);
    // The £5,000 closure caps to £500 — below the £2,000 threshold, so no
    // booking; the counter pays the £500 straight away.
    expect(world.customerFiguresToday.withdrawalsBooked).toBe(0);
    expect(branch.withdrawalBookings.length).toBe(0);
    expect(world.customerFiguresToday.withdrawalsServed).toBe(1);
    expect(world.customerFiguresToday.withdrawalsLimited).toBe(1);
  });

  it('caps a booked collection and rolls the remainder without refusing', () => {
    // £3,000: comfortably above the £2,000 notice threshold, and six £500
    // instalments — few enough that a collection occasionally unserved at
    // closing (a service-duration coin flip, nothing to do with the cap) can
    // cost a day without breaking the window. The fixture began at £5,000 and
    // ten instalments, which passed or failed on exactly that coin flip.
    const world = fixtureWorld({ balancePence: 300_000, notice: true, leaving: true });
    stepToMinute(world, 8 * 60);
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    // Book first with the limit OFF: the £3,000 closure is above the £2,000 threshold.
    const booked = stepUntil(world, () => branch.withdrawalBookings.length > 0, 2 * 1440);
    expect(booked).toBe(true);
    enableLimit(world, 50_000);
    // Witness every tick: black-box stepping can neither prove the cap's
    // signature nor count refusals, because the refusal figure resets at
    // midnight. The cap's signature is a sequence of balance drops of at most
    // £500 while the booking survives and rolls forward.
    let cappedPayments = 0;
    let cumulativeRefusals = 0;
    let sawRollForward = false;
    const drops: number[] = [];
    let lastLimited = world.customerFiguresToday.withdrawalsLimited;
    let lastRefusals = world.customerFiguresToday.withdrawalsRefused;
    let closed = false;
    const end = world.tick + 12 * 1440;
    while (world.tick < end) {
      const before = world.savingsAccounts.find((a) => a.id === 'account-1')?.balance;
      step(world);
      const account = world.savingsAccounts.find((a) => a.id === 'account-1');
      const limitedNow = world.customerFiguresToday.withdrawalsLimited;
      const refusalsNow = world.customerFiguresToday.withdrawalsRefused;
      if (limitedNow > lastLimited) {
        cappedPayments += limitedNow - lastLimited;
        if (before !== undefined && account !== undefined) {
          drops.push(Number(before) - Number(account.balance));
        }
        if (
          account !== undefined &&
          branch.withdrawalBookings.some(
            (booking) => booking.collectDay > worldTimeAtTick(world.tick).day,
          )
        ) {
          sawRollForward = true;
        }
      }
      lastLimited = limitedNow;
      // Increases accumulate; the midnight reset simply lowers the baseline.
      if (refusalsNow > lastRefusals) cumulativeRefusals += refusalsNow - lastRefusals;
      lastRefusals = refusalsNow;
      if (account === undefined) {
        closed = true;
        break;
      }
    }
    expect(closed).toBe(true);
    // The instalment path really ran: several capped payments, every one of
    // them within the £500 cap, at least one at exactly the cap — a whole
    // balance paid in one collection would close the account without any of
    // this.
    expect(cappedPayments).toBeGreaterThanOrEqual(4);
    expect(drops.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...drops)).toBeLessThanOrEqual(50_000);
    expect(drops.some((drop) => drop === 50_000)).toBe(true);
    expect(sawRollForward).toBe(true);
    expect(cumulativeRefusals).toBe(0);
  });

  it('still refuses when a staffed counter cannot pay even the capped amount', () => {
    const world = fixtureWorld({ balancePence: 500_000, leaving: true });
    stepToMinute(world, 8 * 60);
    enableLimit(world, 50_000);
    // Drain every cash account completely.
    for (const key of Object.keys(world.ledger.balances)) {
      const balance = world.ledger.balances[key] ?? 0;
      if (key.includes('cash') && balance > 0) {
        postTransaction(world.ledger, world.tick, 'Test drain', [
          { accountId: ACCOUNT_IDS.reserves, amount: toMoney(balance) },
          { accountId: key, amount: toMoney(0 - balance) },
        ]);
      }
    }
    expect(getVaultCashBalance(world, getActiveBranch(world))).toBe(0);
    injectLeaverVisit(world);
    const refused = stepUntil(
      world,
      () => world.customerFiguresToday.withdrawalsRefused > 0,
      2 * 1440,
    );
    expect(refused).toBe(true);
    expect(world.customerFiguresToday.withdrawalsLimited).toBe(0);
  });

  it('joiners fail to open accounts while the limit is on and count as accountsLost', () => {
    const world = fixtureWorld({ balancePence: 100_000 });
    stepToMinute(world, 8 * 60);
    enableLimit(world, 50_000);
    const joiner = world.town.residents.find(
      (resident) =>
        resident.bank === 'castlegate' && resident.id !== world.savingsAccounts[0]?.residentId,
    );
    if (joiner === undefined) throw new Error('no Castlegate resident available for the joiner');
    world.town.pendingVisits.push(joinerVisitFor(joiner, 9 * 60 + 5));
    const lost = stepUntil(world, () => world.customerFiguresToday.accountsLost > 0, 2 * 1440);
    expect(lost).toBe(true);
    expect(world.savingsAccounts.length).toBe(1); // only the fixture account
  });
});

describe('the teller fetch knows the limit', () => {
  it('fetches only the capped amount, never the full request', () => {
    const world = fixtureWorld({ balancePence: 500_000, leaving: true });
    stepToMinute(world, 8 * 60);
    enableLimit(world, 50_000);
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    // Watch the fetch trips: none may exceed what the £500 cap needs.
    let sawFetch = false;
    let maxFetch = 0;
    const end = world.tick + 2 * 1440;
    while (world.tick < end && world.customerFiguresToday.withdrawalsServed === 0) {
      step(world);
      for (const staff of branch.staff) {
        if (staff.cashTrip !== undefined && staff.cashTrip.kind === 'fetch') {
          sawFetch = true;
          maxFetch = Math.max(maxFetch, staff.cashTrip.amountPence);
        }
      }
    }
    expect(world.customerFiguresToday.withdrawalsServed).toBe(1);
    // Either no fetch was needed (desk float covered £500) or the fetch was
    // for at most the capped amount — never anywhere near the £2,000 request.
    if (sawFetch) expect(maxFetch).toBeLessThanOrEqual(50_000);
  });
});

describe('trust cost', () => {
  it.each([
    ['strong', 5],
    ['steady', 10],
    ['soft', 15],
    ['slump', 20],
  ] as const)('turning on in a %s economy costs %i trust', (condition, cost) => {
    const world = fixtureWorld({ balancePence: 100_000 });
    world.localEconomy.condition = condition;
    world.town.trust = 80;
    applyCommand(world, { type: 'cash.set-daily-limit', enabled: true, limitPence: 50_000 });
    expect(world.town.trust).toBe(80 - cost);
  });

  it('clamps at zero', () => {
    const world = fixtureWorld({ balancePence: 100_000 });
    world.localEconomy.condition = 'slump';
    world.town.trust = 3;
    applyCommand(world, { type: 'cash.set-daily-limit', enabled: true, limitPence: 50_000 });
    expect(world.town.trust).toBe(0);
  });

  it('changing the amount while on and turning off cost nothing; re-enabling pays again', () => {
    const world = fixtureWorld({ balancePence: 100_000 });
    world.localEconomy.condition = 'steady';
    world.town.trust = 80;
    applyCommand(world, { type: 'cash.set-daily-limit', enabled: true, limitPence: 50_000 });
    expect(world.town.trust).toBe(70);
    // Amount change while on: no cost, and the event reports no trust cost.
    let events = applyCommand(world, {
      type: 'cash.set-daily-limit',
      enabled: true,
      limitPence: 30_000,
    });
    expect(world.town.trust).toBe(70);
    expect(events.find((e) => e.type === 'cash.daily-limit-set')).toMatchObject({
      trustCostApplied: false,
    });
    // Off: no cost.
    events = applyCommand(world, {
      type: 'cash.set-daily-limit',
      enabled: false,
      limitPence: 30_000,
    });
    expect(world.town.trust).toBe(70);
    expect(events.find((e) => e.type === 'cash.daily-limit-set')).toMatchObject({
      enabled: false,
      trustCostApplied: false,
    });
    // On again: pays again.
    events = applyCommand(world, {
      type: 'cash.set-daily-limit',
      enabled: true,
      limitPence: 30_000,
    });
    expect(world.town.trust).toBe(60);
    expect(events.find((e) => e.type === 'cash.daily-limit-set')).toMatchObject({
      trustCostApplied: true,
    });
  });
});

describe('determinism', () => {
  it('same seed and commands, same hash, through a serialise round-trip with the limit on', () => {
    const run = (withRoundTrip: boolean): string => {
      const world = fixtureWorld({ balancePence: 300_000, leaving: true });
      stepToMinute(world, 8 * 60);
      enableLimit(world, 50_000);
      // No injection here: the midnight scheduler already writes a leaver
      // visit for a leaving account, and a duplicate pending leaver is
      // exactly what serialization validation rejects.
      let w = world;
      for (let index = 0; index < 2 * 1440; index += 1) {
        if (withRoundTrip && index === 500) {
          w = deserialise(serialise(w));
        }
        step(w);
      }
      return hashWorld(w);
    };
    expect(run(false)).toBe(run(false));
    expect(run(true)).toBe(run(false));
  });
});
