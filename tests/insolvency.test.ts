import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  getCashBalance,
  getNetWorthBalance,
  INSOLVENCY_WARNING_DAYS,
  postTransaction,
  serialise,
  vaultCashAccountId,
  STAFF_QUIT_UNPAID_DAYS,
  step,
  toMoney,
  worldTimeAtTick,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch, send } from './helpers/m5Branches.js';
import { allocateResidentOwner } from './helpers/residents.js';

const TICKS_PER_DAY = 1440;

function post(world: World, entries: Array<{ accountId: string; amount: number }>): void {
  const result = postTransaction(
    world.ledger,
    world.tick,
    'Insolvency test adjustment',
    entries.map((entry) => ({ ...entry, amount: toMoney(entry.amount) })),
  );
  expect(result.ok).toBe(true);
}

/** Moves net worth to a target by booking an expense against a central-bank liability. */
function setNetWorth(world: World, targetPence: number): void {
  const difference = targetPence - getNetWorthBalance(world);
  if (difference === 0) return;
  if (difference > 0) {
    post(world, [
      { accountId: ACCOUNT_IDS.reserves, amount: difference },
      { accountId: ACCOUNT_IDS.shareCapital, amount: -difference },
    ]);
  } else {
    post(world, [
      { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: -difference },
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: difference },
    ]);
  }
  expect(getNetWorthBalance(world)).toBe(targetPence);
}

function midnightStep(world: World): SimEvent[] {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  const ticksToMidnight = minute === 0 ? TICKS_PER_DAY : TICKS_PER_DAY - minute;
  world.tick += ticksToMidnight - 1;
  return step(world);
}

function insolventWorld(options: { regulatorEnabled?: boolean } = {}): World {
  const world = createWorld({ seed: 91, ...options });
  world.regulator.hasTakenDeposit = true;
  setNetWorth(world, -1_000_000);
  return world;
}

function insolvencyEventsOf(events: SimEvent[]): SimEvent[] {
  return events.filter((event) => event.type.startsWith('insolvency.'));
}

function eventsOfType(events: SimEvent[], type: SimEvent['type']): SimEvent[] {
  return events.filter((event) => event.type === type);
}

describe('insolvency: grace period and administration', () => {
  it('warns on the first insolvent midnight and enters administration at the deadline', () => {
    const world = insolventWorld();
    const first = midnightStep(world);
    expect(eventsOfType(first, 'insolvency.warned')).toHaveLength(1);
    const day = worldTimeAtTick(world.tick).day;
    expect(world.insolvency.state).toBe('warned');
    expect(world.insolvency.deadlineDay).toBe(day + INSOLVENCY_WARNING_DAYS);

    for (let night = 1; night < INSOLVENCY_WARNING_DAYS; night += 1) {
      expect(insolvencyEventsOf(midnightStep(world))).toEqual([]);
      expect(world.insolvency.state).toBe('warned');
    }
    const deadline = midnightStep(world);
    expect(eventsOfType(deadline, 'insolvency.administration')).toHaveLength(1);
    expect(world.insolvency.state).toBe('administration');
  });

  it('stops stepping and rejects commands with the administration reason', () => {
    const world = insolventWorld();
    for (let night = 0; night <= INSOLVENCY_WARNING_DAYS; night += 1) midnightStep(world);
    expect(world.insolvency.state).toBe('administration');
    const tick = world.tick;
    expect(step(world)).toEqual([]);
    expect(world.tick).toBe(tick + 1);
    const events = applyCommand(world, { type: 'savings.set-rate', rateBps: 100 });
    expect(events).toEqual([
      {
        type: 'command.rejected',
        tick: world.tick,
        commandType: 'savings.set-rate',
        reason: 'This bank is in administration.',
      },
    ]);
  });

  it('administers a free-run bank driven into debt', () => {
    const world = insolventWorld({ regulatorEnabled: false });
    const spend = applyCommand(world, { type: 'debug.spend', amount: getCashBalance(world) });
    expect(spend.some((event) => event.type === 'command.accepted')).toBe(true);
    const events: SimEvent[] = [];
    for (let night = 0; night <= INSOLVENCY_WARNING_DAYS; night += 1) {
      events.push(...midnightStep(world));
    }
    expect(eventsOfType(events, 'insolvency.administration')).toHaveLength(1);
    expect(events.some((event) => event.type.startsWith('regulator.'))).toBe(false);
    expect(world.regulator.state).toBe('healthy');
  });

  it('checks nothing before the first deposit', () => {
    const world = insolventWorld();
    world.regulator.hasTakenDeposit = false;
    for (let night = 0; night < 8; night += 1)
      expect(insolvencyEventsOf(midnightStep(world))).toEqual([]);
    expect(world.insolvency.state).toBe('none');
  });

  it('does not lift on one clear midnight, but does on two in a row', () => {
    const world = insolventWorld();
    midnightStep(world);
    setNetWorth(world, 1_000_000);
    expect(insolvencyEventsOf(midnightStep(world))).toEqual([]);
    expect(world.insolvency.state).toBe('warned');
    expect(world.insolvency.clearMidnights).toBe(1);

    setNetWorth(world, -1_000_000);
    midnightStep(world);
    expect(world.insolvency.clearMidnights).toBe(0);

    setNetWorth(world, 1_000_000);
    midnightStep(world);
    const lifted = midnightStep(world);
    expect(eventsOfType(lifted, 'insolvency.lifted')).toHaveLength(1);
    expect(world.insolvency.state).toBe('none');
    expect(world.insolvency.deadlineDay).toBeNull();
  });

  it('lets a bank that recovers within the grace period carry on', () => {
    const world = insolventWorld();
    midnightStep(world);
    midnightStep(world);
    setNetWorth(world, 1_000_000);
    for (let night = 0; night < 10; night += 1) midnightStep(world);
    expect(world.insolvency.state).toBe('none');
  });

  it('stays warned when the deadline night is clear, and administers when insolvency returns', () => {
    const world = insolventWorld();
    midnightStep(world);
    expect(world.insolvency.state).toBe('warned');
    for (let night = 1; night < INSOLVENCY_WARNING_DAYS; night += 1) midnightStep(world);
    // The deadline night is clear: no administration, no new clock.
    setNetWorth(world, 1_000_000);
    const deadline = midnightStep(world);
    expect(eventsOfType(deadline, 'insolvency.administration')).toHaveLength(0);
    expect(world.insolvency.state).toBe('warned');
    expect(world.insolvency.clearMidnights).toBe(1);
    // Insolvency returns the night after the deadline: administration falls at once.
    setNetWorth(world, -1_000_000);
    const relapse = midnightStep(world);
    expect(eventsOfType(relapse, 'insolvency.administration')).toHaveLength(1);
    expect(world.insolvency.state).toBe('administration');
  });

  it('can still be lifted after the deadline has passed', () => {
    const world = insolventWorld();
    midnightStep(world);
    for (let night = 1; night < INSOLVENCY_WARNING_DAYS; night += 1) midnightStep(world);
    setNetWorth(world, 1_000_000);
    midnightStep(world);
    expect(world.insolvency.state).toBe('warned');
    const lifted = midnightStep(world);
    expect(eventsOfType(lifted, 'insolvency.lifted')).toHaveLength(1);
    expect(eventsOfType(lifted, 'insolvency.administration')).toHaveLength(0);
    expect(world.insolvency.state).toBe('none');
  });

  it('lets the regulator closure stand when both fall on the same midnight', () => {
    const world = insolventWorld();
    midnightStep(world);
    const day = worldTimeAtTick(world.tick).day;
    world.regulator.state = 'under-notice';
    world.regulator.deadlineDay = day + 1;
    world.insolvency.deadlineDay = day + 1;
    const events = midnightStep(world);
    expect(eventsOfType(events, 'regulator.closed')).toHaveLength(1);
    expect(eventsOfType(events, 'insolvency.administration')).toHaveLength(0);
    expect(world.regulator.state).toBe('closed');
    expect(world.insolvency.state).toBe('warned');
  });
});

function operatingWorldWithLeaver(
  seed: number,
  shutDoors: boolean,
  cashLeftPence?: number,
  cashInVault = false,
): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  world.regulator.hasTakenDeposit = true;
  if (cashInVault) {
    const cash = getCashBalance(world);
    post(world, [
      { accountId: vaultCashAccountId(world.branches[0]), amount: cash },
      { accountId: ACCOUNT_IDS.reserves, amount: 0 - cash },
    ]);
  }
  if (cashLeftPence !== undefined) {
    // Cash moves into equipment, an asset swap that leaves net worth and own
    // money unchanged, so only the cash shortage can count as insolvency.
    const move = getCashBalance(world) - cashLeftPence;
    post(world, [
      { accountId: ACCOUNT_IDS.equipment, amount: move },
      { accountId: ACCOUNT_IDS.reserves, amount: 0 - move },
    ]);
    expect(getCashBalance(world)).toBe(cashLeftPence);
  }
  const owner1 = allocateResidentOwner(world);
  world.savingsAccounts.push({
    id: 'account-1',
    product: 'savings',
    openedDay: 1,
    residentId: owner1.id,
    person: { ...owner1.person },
    mood: 70,
    balance: toMoney(50_000),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    leaving: true,
  });
  if (shutDoors) send(world, { type: 'asset.sell', x: 4, y: 4, branchId: 'branch-1' });
  const owner = world.town.residents.find(
    (resident) => resident.id === world.savingsAccounts[0]?.residentId,
  );
  if (owner === undefined) throw new Error('fixture account owner missing');
  world.town.pendingVisits = [
    {
      kind: 'leaver',
      product: 'savings',
      accountId: 'account-1',
      residentId: owner.id,
      person: { ...owner.person },
      minute: 10 * 60,
    },
  ];
  while (world.tick < 10 * 60 - 8 * 60 + 120) step(world);
  return world;
}

describe('insolvency: what counts as a missed payment', () => {
  it('counts a withdrawal refused because the bank had no cash', () => {
    const world = operatingWorldWithLeaver(13, false, 45_000);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    expect(world.insolvency.missedWithdrawalToday).toBe(true);
    expect(getNetWorthBalance(world)).toBeGreaterThan(0);
    const events = midnightStep(world);
    const warned = eventsOfType(events, 'insolvency.warned');
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatchObject({
      owesMoreThanOwns: false,
      missedWage: false,
      missedWithdrawal: true,
    });
    expect(world.insolvency.missedWithdrawalToday).toBe(false);
  });

  it('gives no warning for an empty drawer when the vault is full', () => {
    // All the cash sits in the vault and the drawer starts empty. The teller
    // simply fetches from the vault, so the withdrawal may not even be
    // refused — and either way the night is clear.
    const world = operatingWorldWithLeaver(14, false, undefined, true);
    expect(getCashBalance(world)).toBeGreaterThan(50_000);
    expect(world.insolvency.missedWithdrawalToday).toBe(false);
    const events = midnightStep(world);
    expect(eventsOfType(events, 'insolvency.warned')).toHaveLength(0);
    expect(world.insolvency.state).toBe('none');
  });

  it('does not count a refusal when the reserves hold the money', () => {
    // Cash sits in the reserves with the vault and drawer empty, so the
    // counter does refuse — a logistics failure, not insolvency, because the
    // bank's total cash covers the withdrawal many times over.
    const world = operatingWorldWithLeaver(15, false);
    expect(getCashBalance(world)).toBeGreaterThan(50_000);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    expect(world.insolvency.missedWithdrawalToday).toBe(false);
    const events = midnightStep(world);
    expect(eventsOfType(events, 'insolvency.warned')).toHaveLength(0);
    expect(world.insolvency.state).toBe('none');
  });

  it('does not count a withdrawal refused only because the doors were shut', () => {
    const world = operatingWorldWithLeaver(13, true);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    expect(world.insolvency.missedWithdrawalToday).toBe(false);
    const events = midnightStep(world);
    expect(eventsOfType(events, 'insolvency.warned')).toHaveLength(0);
    expect(world.insolvency.state).toBe('none');
  });

  it('counts a withdrawal that never reached a counter when the bank had no cash', () => {
    // The counter is sold, so the leaver's visit dies at spawn — but the
    // payment is still missed, because the bank's total cash could not have
    // covered it wherever the attempt died. Without this a bank whose staff
    // have all walked out unpaid becomes insolvency-immune: no wages to
    // miss, no services to fail.
    // The visit must die at spawn, not at the counter, so the fixture is
    // built by hand: firing the teller before the leaver's arrival minute is
    // what makes the failure a spawn failure. Selling the counter instead
    // would refund its price into cash and quietly defeat the premise.
    const world = createWorld({ seed: 13, startingCash: 80_000_000 });
    buildOperatingBranch(world, 'branch-1');
    world.regulator.hasTakenDeposit = true;
    const move = getCashBalance(world) - 40_000;
    post(world, [
      { accountId: ACCOUNT_IDS.equipment, amount: move },
      { accountId: ACCOUNT_IDS.reserves, amount: 0 - move },
    ]);
    expect(getCashBalance(world)).toBe(40_000);
    const owner = allocateResidentOwner(world);
    world.savingsAccounts.push({
      id: 'account-1',
      product: 'savings',
      openedDay: 1,
      residentId: owner.id,
      person: { ...owner.person },
      mood: 70,
      balance: toMoney(50_000),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: true,
    });
    const teller = world.branches[0].staff.find((staff) => staff.role === 'teller');
    expect(teller).toBeDefined();
    send(world, { type: 'staff.fire', staffId: teller!.id });
    world.town.pendingVisits = [
      {
        kind: 'leaver',
        product: 'savings',
        accountId: 'account-1',
        residentId: owner.id,
        person: { ...owner.person },
        minute: 10 * 60,
      },
    ];
    while (world.customerFiguresToday.withdrawalsRefused === 0 && world.tick < 1440) {
      step(world);
    }
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    // Nothing was served, so the refusal can only have come from the failed
    // spawn — the service-time path never ran.
    expect(world.customerFiguresToday.served).toBe(0);
    expect(getCashBalance(world)).toBeLessThan(50_000);
    expect(world.insolvency.missedWithdrawalToday).toBe(true);
    const events = midnightStep(world);
    expect(eventsOfType(events, 'insolvency.warned')).toHaveLength(1);
  });
});

function poorWorldWithTeller(seed: number): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1', false);
  world.regulator.hasTakenDeposit = true;
  return world;
}

function stepDays(world: World, days: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let tick = 0; tick < days * TICKS_PER_DAY; tick += 1) events.push(...step(world));
  return events;
}

function drainCash(world: World): void {
  const spend = applyCommand(world, { type: 'debug.spend', amount: getCashBalance(world) });
  expect(spend.some((event) => event.type === 'command.accepted')).toBe(true);
}

describe('unpaid staff', () => {
  it('counts a missed wage as a missed payment', () => {
    const world = poorWorldWithTeller(31);
    drainCash(world);
    const events = stepDays(world, 1);
    expect(events.some((event) => event.type === 'staff.unpaid')).toBe(true);
    expect(world.insolvency.state).toBe('warned');
    expect(world.insolvency.reasonWage).toBe(true);
  });

  it('makes staff quit after three unpaid days in a row', () => {
    const world = poorWorldWithTeller(32);
    const names = world.branches[0].staff.map((staff) => staff.name);
    drainCash(world);
    const events = stepDays(world, STAFF_QUIT_UNPAID_DAYS + 1);
    const quitNames = events.flatMap((event) =>
      event.type === 'staff.quit' ? [event.staffName] : [],
    );
    expect(quitNames.sort()).toEqual([...names].sort());
    expect(events.find((event) => event.type === 'staff.quit')).toMatchObject({
      unpaidDays: STAFF_QUIT_UNPAID_DAYS,
    });
    expect(world.branches[0].staff).toHaveLength(0);
    expect(events.filter((event) => event.type === 'staff.unpaid')).toHaveLength(
      names.length * STAFF_QUIT_UNPAID_DAYS,
    );
  });

  it('resets the count on any paid day', () => {
    const world = poorWorldWithTeller(33);
    drainCash(world);
    stepDays(world, 2);
    const staffCount = world.branches[0].staff.length;
    expect(world.branches[0].staff.every((member) => member.unpaidDays === 2)).toBe(true);
    setNetWorth(world, 50_000_000);
    stepDays(world, 1);
    expect(world.branches[0].staff.every((member) => member.unpaidDays === 0)).toBe(true);
    expect(world.branches[0].staff).toHaveLength(staffCount);
  });
});

function parsed(world: World): { version: number; world: Record<string, unknown> } {
  return JSON.parse(serialise(world)) as { version: number; world: Record<string, unknown> };
}

describe('insolvency: saves', () => {
  it('survives save and reload in every state', () => {
    const world = insolventWorld();
    expect(deserialise(serialise(world)).insolvency).toEqual(world.insolvency);
    midnightStep(world);
    expect(world.insolvency.state).toBe('warned');
    expect(deserialise(serialise(world)).insolvency).toEqual(world.insolvency);
    for (let night = 0; night < INSOLVENCY_WARNING_DAYS; night += 1) midnightStep(world);
    expect(world.insolvency.state).toBe('administration');
    expect(deserialise(serialise(world)).insolvency).toEqual(world.insolvency);
  });

  it('rejects corrupt or contradictory insolvency state', () => {
    const mutate = (change: (insolvency: Record<string, unknown>) => void): void => {
      const save = parsed(createWorld({ seed: 4 }));
      change(save.world['insolvency'] as Record<string, unknown>);
      expect(() => deserialise(JSON.stringify(save))).toThrow();
    };
    mutate((value) => (value['state'] = 'bankrupt'));
    mutate((value) => (value['state'] = 'warned'));
    mutate((value) => (value['deadlineDay'] = 7));
    mutate((value) => (value['clearMidnights'] = 2));
    mutate((value) => (value['missedWageToday'] = 'yes'));
    mutate((value) => (value['reasonDebts'] = true));
    const save = parsed(createWorld({ seed: 4 }));
    delete save.world['insolvency'];
    expect(() => deserialise(JSON.stringify(save))).toThrow();
  });

  it('rejects a save in administration that the regulator also closed', () => {
    const world = insolventWorld();
    for (let night = 0; night <= INSOLVENCY_WARNING_DAYS; night += 1) midnightStep(world);
    const save = parsed(world);
    (save.world['regulator'] as Record<string, unknown>)['state'] = 'closed';
    expect(() => deserialise(JSON.stringify(save))).toThrow();
  });

  it('rejects out-of-range unpaid days on staff', () => {
    const save = parsed(poorWorldWithTeller(35));
    const branches = save.world['branches'] as Array<{ staff: Array<Record<string, unknown>> }>;
    branches[0]!.staff[0]!['unpaidDays'] = STAFF_QUIT_UNPAID_DAYS;
    expect(() => deserialise(JSON.stringify(save))).toThrow();
    branches[0]!.staff[0]!['unpaidDays'] = 'two';
    expect(() => deserialise(JSON.stringify(save))).toThrow();
  });
});
