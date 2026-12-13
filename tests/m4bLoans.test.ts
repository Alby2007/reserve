import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  getUsableLoanDesks,
  hashWorld,
  loanDeskStatus,
  LOAN_OFFICER_DAILY_WAGE_PENCE,
  serialise,
  step,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function stepToTick(world: World, tick: number) {
  while (world.tick < tick) step(world);
}

/** Hall, vault and office; the office desk at 13,3 faces north with chairs front and rear. The officer takes the front chair at 13,2, applicants the rear chair at 13,4. */
function createLoanBankWorld(startingCash = 30_000_000): World {
  const world = createWorld({ seed: 7, startingCash });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 11, y: 1, width: 8, height: 5 });
  send(world, { type: 'build.door', x: 3, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 3 });
  send(world, { type: 'build.door', x: 12, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 4, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 13, y: 3, roomType: 'office' });
  return world;
}

describe('M4b loan desks', () => {
  it('detects a usable loan desk in a valid office with chairs front and rear', () => {
    const world = createLoanBankWorld();
    const desks = getUsableLoanDesks(world.branches[0]);
    expect(desks).toHaveLength(1);
    expect(desks[0]?.desk.x).toBe(13);
    expect(desks[0]?.applicantChair.y).toBe(4);
    expect(desks[0]?.chair.y).toBe(2);
  });

  it('is not usable without a chair in front or behind', () => {
    const world = createLoanBankWorld();
    send(world, { type: 'asset.sell', x: 13, y: 2 });
    expect(getUsableLoanDesks(world.branches[0])).toHaveLength(0);
    const desk = world.branches[0].items.find((item) => item.type === 'desk');
    expect(desk).toBeDefined();
    if (desk === undefined) return;
    const status = loanDeskStatus(world.branches[0], desk);
    expect(status.usable).toBe(false);
    expect(status.reasons).toContain('no chair in front of the desk');
  });

  it('reports why a desk outside an office is not a loan desk', () => {
    const world = createWorld({ seed: 7 });
    send(world, { type: 'build.foundation', x: 5, y: 5, width: 4, height: 4 });
    send(world, { type: 'item.place', itemType: 'desk', x: 6, y: 6, facing: 'north' });
    const desk = world.branches[0].items.find((item) => item.type === 'desk');
    expect(desk).toBeDefined();
    if (desk === undefined) return;
    const status = loanDeskStatus(world.branches[0], desk);
    expect(status.usable).toBe(false);
    expect(status.reasons).toContain('not in an office');
  });
});

describe('M4b loan officers', () => {
  it('hires a loan officer who is paid £120 and staffs the desk', () => {
    const world = createLoanBankWorld();
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    expect(world.branches[0].staff).toHaveLength(1);
    expect(world.branches[0].staff[0]?.role).toBe('loan-officer');
    stepToTick(world, 31);
    const officer = world.branches[0].staff[0];
    expect(officer?.paidDay).toBe(1);
    expect(officer?.counterId).not.toBeNull();
    const wages = world.ledger.balances[ACCOUNT_IDS.wages] ?? 0;
    expect(wages).toBe(LOAN_OFFICER_DAILY_WAGE_PENCE);
    stepToTick(world, 120);
    expect(world.branches[0].staff[0]?.status).toBe('at-counter');
    expect(world.branches[0].staff[0]?.x).toBe(13);
    expect(world.branches[0].staff[0]?.y).toBe(2);
  });

  it('rejects unknown staff roles', () => {
    const world = createLoanBankWorld();
    const events = applyCommand(world, { type: 'staff.hire', role: 'manager' });
    expect(events[0]?.type).toBe('command.rejected');
  });
});

describe('M4b loan applicants', () => {
  function createOpenLoanWorld(options?: { limitSavings?: boolean }): World {
    const world = createLoanBankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'branch.open' });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    if (options?.limitSavings !== false) {
      send(world, { type: 'savings.set-account-limit', limit: 0 });
    }
    stepToTick(world, 120);
    return world;
  }

  it('arrives, is interviewed in the rear chair and leaves without money moving', () => {
    // Savings accounts are disabled so no savings service can happen: any money
    // movement would have to come from interviews. Deposits and cash stay untouched.
    const world = createOpenLoanWorld();
    const cashBefore = world.ledger.balances['cash-branch-1'] ?? 0;
    let interviewed = 0;
    let sawSeatedInterview = false;
    for (let tick = 0; tick < 1440 * 3 && (interviewed === 0 || !sawSeatedInterview); tick += 1) {
      step(world);
      interviewed = world.loanFiguresToday.interviewed + world.loanFiguresYesterday.interviewed;
      sawSeatedInterview ||= world.branches[0].customers.some(
        (customer) =>
          customer.visitType === 'loan' &&
          customer.status === 'being-served' &&
          customer.x === 13 &&
          customer.y === 4,
      );
    }
    expect(interviewed).toBeGreaterThan(0);
    expect(sawSeatedInterview).toBe(true);
    expect(world.loanFiguresToday.arrived + world.loanFiguresYesterday.arrived).toBeGreaterThan(0);
    expect(world.ledger.balances[ACCOUNT_IDS.deposits] ?? 0).toBe(0);
    expect(world.ledger.balances['cash-branch-1'] ?? 0).toBe(cashBefore);
  });

  it('counts loan applicants as turned away when no desk is staffed', () => {
    const world = createOpenLoanWorld();
    const officer = world.branches[0].staff.find((staff) => staff.role === 'loan-officer');
    expect(officer).toBeDefined();
    if (officer === undefined) return;
    send(world, { type: 'staff.fire', staffId: officer.id });
    for (
      let tick = 0;
      tick < 1440 * 3 &&
      world.loanFiguresToday.turnedAway + world.loanFiguresYesterday.turnedAway === 0;
      tick += 1
    ) {
      step(world);
    }
    expect(
      world.loanFiguresToday.turnedAway + world.loanFiguresYesterday.turnedAway,
    ).toBeGreaterThan(0);
    expect(world.customerFiguresToday.turnedAway).toBe(0);
  });

  it('keeps loan figures separate from savings customer figures', () => {
    // Savings accounts stay open in this world so both kinds of traffic
    // arrive: savings joiners and holders at the counter, applicants at the
    // loan desk. Counting arrivals independently of the figures: the id of
    // every customer who appears in the branch, split by visit type and
    // bucketed by the day they appeared. A customer spawns exactly where the
    // arrived figure increments and nobody can enter and leave inside one
    // tick — everyone walks in from the pavement edge — so diffing the
    // resident ids every tick counts every arrival the figures count.
    const world = createOpenLoanWorld({ limitSavings: false });
    const seen = new Set(world.branches[0].customers.map((customer) => customer.id));
    const arrivalsByDay = new Map<number, { loan: number; other: number }>();
    const countNewArrivals = (): void => {
      const day = worldTimeAtTick(world.tick).day;
      for (const customer of world.branches[0].customers) {
        if (seen.has(customer.id)) continue;
        seen.add(customer.id);
        const bucket = arrivalsByDay.get(day) ?? { loan: 0, other: 0 };
        if (customer.visitType === 'loan') bucket.loan += 1;
        else bucket.other += 1;
        arrivalsByDay.set(day, bucket);
      }
    };
    let loanTotal = 0;
    let otherTotal = 0;
    // Three day-blocks: the first completes day 1, which the fixture's
    // opening ticks already partly consumed, so it cannot be compared; the
    // second and third complete days 2 and 3, counted in full above.
    for (let block = 0; block < 3; block += 1) {
      const target = world.tick + 1440;
      while (world.tick < target) {
        step(world);
        countNewArrivals();
      }
      const completedDay = worldTimeAtTick(world.tick).day - 1;
      if (completedDay < 2) continue;
      const counted = arrivalsByDay.get(completedDay) ?? { loan: 0, other: 0 };
      expect(world.customerFiguresYesterday.arrived).toBe(counted.other);
      expect(world.loanFiguresYesterday.arrived).toBe(counted.loan);
      loanTotal += counted.loan;
      otherTotal += counted.other;
    }
    // The comparison is only honest if both kinds of traffic really arrived.
    expect(loanTotal).toBeGreaterThan(0);
    expect(otherTotal).toBeGreaterThan(0);
  });

  it('save and reload round-trips a busy loan world exactly', () => {
    const world = createOpenLoanWorld();
    stepToTick(world, world.tick + 700);
    const before = hashWorld(world);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(before);
  });

  it('rejects saves with missing loan figures', () => {
    const world = createOpenLoanWorld();
    const parsed = JSON.parse(serialise(world)) as { world: Record<string, unknown> };
    delete parsed.world['loanFiguresToday'];
    expect(() => deserialise(JSON.stringify(parsed))).toThrow(/loanFiguresToday/);
  });

  it('rejects saves whose loan visit carries a savings transaction', () => {
    const world = createOpenLoanWorld();
    // Loan customers are transient — they arrive, are interviewed and leave —
    // so a fixed tick cannot promise one is in the branch. Step until one is,
    // and prove it unconditionally: without a loan customer the corruption
    // below never happens and the test would pass while proving nothing.
    let loanCustomerPresent = false;
    for (let elapsed = 0; elapsed < 1440 * 4 && !loanCustomerPresent; elapsed += 1) {
      step(world);
      loanCustomerPresent = world.branches[0].customers.some(
        (customer) => customer.visitType === 'loan',
      );
    }
    expect(
      loanCustomerPresent,
      'a loan customer must be in the branch for the corruption to bite',
    ).toBe(true);
    const parsed = JSON.parse(serialise(world)) as {
      world: { branches: [{ customers: Array<Record<string, unknown>> }] };
    };
    const loan = parsed.world.branches[0].customers.find(
      (customer) => customer['visitType'] === 'loan',
    );
    // Unconditional: if no loan customer is around, the corruption below
    // never happens and the test would pass without proving anything.
    expect(loan, 'the save must contain a loan customer for the corruption to bite').toBeDefined();
    if (loan === undefined) throw new Error('unreachable: loan customer proven above');
    loan['transactionType'] = 'deposit';
    expect(() => deserialise(JSON.stringify(parsed))).toThrow(/loan visit/);
  });
});
