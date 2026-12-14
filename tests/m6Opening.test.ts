import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  addTestBranch,
  applyCommand,
  createWorld,
  deserialise,
  expectedJoiners,
  getBranchOpeningChecklist,
  hashWorld,
  isBankTrading,
  isBranchTrading,
  postTransaction,
  replay,
  serialise,
  step,
  toMoney,
  type Command,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch, operatingBranchCommands, send } from './helpers/m5Branches.js';
import {
  buildReplacementMinimumAreaRooms,
  minimumAreaBankWorld,
  type UndersizedRoomType,
} from './helpers/minimumAreaBanks.js';
import { allocateResidentOwner } from './helpers/residents.js';

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

function openWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  return world;
}

function unopenedChecklistWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1', false);
  return world;
}

function rejectionFor(world: World, command: Command): string {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  expect(rejection).toBeDefined();
  return rejection?.type === 'command.rejected' ? rejection.reason : '';
}

describe('M6 branch opening checklist', () => {
  it('reports every missing item in a fresh branch and rejects without mutation', () => {
    const world = createWorld({ seed: 1 });
    const before = hashWorld(world);
    const reason = rejectionFor(world, { type: 'branch.open' });

    for (const item of [
      'banking hall with a working teller counter',
      'usable vault',
      'records office',
      'hired teller',
    ]) {
      expect(reason).toContain(item);
    }
    expect(world.branches[0].opened).toBe(false);
    expect(hashWorld(world)).toBe(before);
  });

  it.each([
    {
      label: 'banking hall with a working teller counter',
      breakBranch: (world: World): void => {
        send(world, { type: 'asset.sell', x: 4, y: 4, branchId: 'branch-1' });
      },
    },
    {
      label: 'usable vault',
      breakBranch: (world: World): void => {
        send(world, { type: 'asset.sell', x: 9, y: 3, branchId: 'branch-1' });
      },
    },
    {
      label: 'records office',
      breakBranch: (world: World): void => {
        send(world, { type: 'asset.sell', x: 18, y: 3, branchId: 'branch-1' });
      },
    },
    {
      label: 'hired teller',
      breakBranch: (world: World): void => {
        const teller = world.branches[0].staff.find((staff) => staff.role === 'teller');
        expect(teller).toBeDefined();
        send(world, { type: 'staff.fire', staffId: teller?.id ?? '', branchId: 'branch-1' });
      },
    },
  ])('rejects when missing $label and changes nothing', ({ label, breakBranch }) => {
    const world = unopenedChecklistWorld(2);
    breakBranch(world);
    const checklist = getBranchOpeningChecklist(world, world.branches[0]);
    expect(checklist.complete).toBe(false);
    expect(checklist.missing).toEqual([label]);

    const before = hashWorld(world);
    const reason = rejectionFor(world, { type: 'branch.open' });
    expect(reason).toContain(label);
    expect(world.branches[0].opened).toBe(false);
    expect(hashWorld(world)).toBe(before);
  });

  it.each([
    ['banking-hall', 'banking hall with a working teller counter'],
    ['vault', 'usable vault'],
    ['office', 'records office'],
  ] as Array<[UndersizedRoomType, string]>)(
    'rejects an otherwise complete bank with an undersized %s',
    (roomType, label) => {
      const world = minimumAreaBankWorld(roomType);
      const checklist = getBranchOpeningChecklist(world, world.branches[0]);
      expect(checklist.complete).toBe(false);
      expect(checklist.missing).toEqual([label]);

      const before = hashWorld(world);
      const reason = rejectionFor(world, { type: 'branch.open' });
      expect(reason).toContain(label);
      expect(world.branches[0].opened).toBe(false);
      expect(hashWorld(world)).toBe(before);

      buildReplacementMinimumAreaRooms(world);
      expect(getBranchOpeningChecklist(world, world.branches[0]).complete).toBe(true);
      const events = applyCommand(world, { type: 'branch.open' });
      expect(events.map((event) => event.type)).toEqual(['command.accepted']);
      expect(world.branches[0].opened).toBe(true);
    },
  );

  it('opens once through branch.open and rejects a second opening without mutation', () => {
    const world = unopenedChecklistWorld(3);
    expect(getBranchOpeningChecklist(world, world.branches[0]).complete).toBe(true);

    const events = applyCommand(world, { type: 'branch.open' });
    expect(events.map((event) => event.type)).toEqual(['command.accepted']);
    expect(world.branches[0].opened).toBe(true);
    expect(isBranchTrading(world.branches[0])).toBe(true);
    expect(isBankTrading(world)).toBe(true);

    const before = hashWorld(world);
    const reason = rejectionFor(world, { type: 'branch.open' });
    expect(reason).toBe('branch is already open');
    expect(hashWorld(world)).toBe(before);
  });

  it('uses the same optional branchId rule as other branch commands', () => {
    const world = createWorld({ seed: 4, startingCash: 80_000_000 });
    addTestBranch(world);
    const before = hashWorld(world);
    const reason = rejectionFor(world, { type: 'branch.open' });
    expect(reason).toBe('branchId is required when the bank has more than one branch');
    expect(hashWorld(world)).toBe(before);
  });
});

describe('M6 unopened and trading behaviour', () => {
  it('runs a full unopened day with no visitors, joiners or trust rise', () => {
    const world = createWorld({ seed: 5 });
    stepToTick(world, 1440);

    expect(world.branches[0].customers).toHaveLength(0);
    expect(world.savingsAccounts).toHaveLength(0);
    expect(world.town.trust).toBe(40);
    expect(world.town.lastNightJoiners).toBe(0);
    expect(world.town.pendingVisits).toHaveLength(0);
    expect(world.customerFiguresYesterday.arrived).toBe(0);
    expect(world.customerFiguresYesterday.turnedAway).toBe(0);
    expect(world.loanFiguresYesterday.arrived).toBe(0);
    expect(world.loanFiguresYesterday.turnedAway).toBe(0);
  });

  it('creates joiners at the next midnight after opening and a joiner can open an account', () => {
    const world = openWorld(6);
    stepToTick(world, 960);

    expect(world.town.trust).toBe(41);
    expect(world.town.lastNightJoiners).toBeGreaterThan(0);
    expect(world.town.pendingVisits).toHaveLength(world.town.lastNightJoiners);

    const joinerResident = world.town.residents.find((resident) => resident.bank === 'castlegate');
    if (joinerResident === undefined) throw new Error('no Castlegate resident');
    world.town.pendingVisits = [
      {
        kind: 'joiner',
        product: 'savings',
        accountId: null,
        residentId: joinerResident.id,
        person: joinerResident.person,
        minute: 9 * 60,
      },
    ];
    stepToTick(world, 960 + 12 * 60);
    expect(world.savingsAccounts.length).toBe(1);
    expect(world.customerFiguresToday.accountsOpened).toBe(1);
  });

  it('allows loan applicants to arrive after opening', () => {
    const world = openWorld(7);
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    let arrivals = 0;
    for (let day = 0; day < 4 && arrivals === 0; day += 1) {
      stepToTick(world, world.tick + 1440);
      arrivals = Math.max(
        arrivals,
        world.loanFiguresToday.arrived,
        world.loanFiguresYesterday.arrived,
      );
    }
    expect(arrivals).toBeGreaterThan(0);
  });

  it('expects no joiners and no trust rise when an opened branch loses its filing cabinet', () => {
    const world = openWorld(8);
    send(world, { type: 'asset.sell', x: 18, y: 3, branchId: 'branch-1' });

    expect(world.branches[0].opened).toBe(true);
    expect(expectedJoiners(world)).toBe(0);
    expect(isBankTrading(world)).toBe(false);
    stepToTick(world, 960);
    expect(world.town.trust).toBe(40);
    expect(world.town.lastNightJoiners).toBe(0);
    expect(world.town.pendingVisits).toHaveLength(0);
  });

  it('stays open after losing its vault and follows the existing joiner refusal rules', () => {
    const world = openWorld(9);
    send(world, { type: 'asset.sell', x: 9, y: 3, branchId: 'branch-1' });
    expect(world.branches[0].opened).toBe(true);
    expect(isBranchTrading(world.branches[0])).toBe(false);
    expect(expectedJoiners(world)).toBe(0);

    const joinerResident = world.town.residents.find((resident) => resident.bank === 'castlegate');
    if (joinerResident === undefined) throw new Error('no Castlegate resident');
    world.town.pendingVisits = [
      {
        kind: 'joiner',
        product: 'savings',
        accountId: null,
        residentId: joinerResident.id,
        person: joinerResident.person,
        minute: 10 * 60,
      },
    ];
    stepToTick(world, 10 * 60 - 8 * 60);
    expect(world.customerFiguresToday.accountsLost).toBe(1);
    expect(world.customerFiguresToday.arrived).toBe(0);
    expect(world.savingsAccounts).toHaveLength(0);
  });

  it('never sends visitors to an unopened second branch', () => {
    const world = createWorld({ seed: 10, startingCash: 80_000_000 });
    buildOperatingBranch(world, 'branch-1');
    const branch2 = addTestBranch(world);
    buildOperatingBranch(world, branch2.id, false);

    const visitors = world.town.residents.filter((resident) => resident.bank === 'castlegate');
    if (visitors.length < 8) throw new Error('not enough Castlegate residents');
    world.town.pendingVisits = visitors.slice(0, 8).map((resident) => ({
      kind: 'joiner' as const,
      product: 'savings' as const,
      accountId: null,
      residentId: resident.id,
      person: resident.person,
      minute: 12 * 60,
    }));
    stepToTick(world, 12 * 60 - 8 * 60);

    expect(world.branches[0].customers.length).toBeGreaterThan(0);
    expect(branch2.customers).toHaveLength(0);
  });
});

describe('M6 opening persistence', () => {
  it('saves, reloads and validates branch opened state', () => {
    const world = openWorld(11);
    const save = serialise(world);
    const restored = deserialise(save);
    expect(restored.branches[0].opened).toBe(true);
    expect(hashWorld(restored)).toBe(hashWorld(world));

    const parsed = JSON.parse(save) as { world: World };
    delete (parsed.world.branches[0] as Partial<World['branches'][number]>).opened;
    expect(() => deserialise(JSON.stringify(parsed))).toThrow(
      'branch opened state must be boolean',
    );
  });

  it('replay reproduces the opened branch state and hash', () => {
    const config = { seed: 12, startingCash: 80_000_000 };
    const commandLog = operatingBranchCommands('branch-1').map((command) => ({
      tick: 0,
      command,
    }));

    const manual = createWorld(config);
    for (const entry of commandLog) send(manual, entry.command);
    stepToTick(manual, 1000);

    const replayed = replay(config, commandLog, 1000);
    expect(replayed.world.branches[0].opened).toBe(true);
    expect(replayed.hash).toBe(hashWorld(manual));
  });

  it('keeps existing leaver refusal behaviour when trading stops', () => {
    const world = openWorld(13);
    const deposit = postTransaction(world.ledger, world.tick, 'Test deposit', [
      { accountId: 'cash-branch-1', amount: toMoney(50_000) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-50_000) },
    ]);
    expect(deposit.ok).toBe(true);
    const accountOwner = allocateResidentOwner(world);
    world.savingsAccounts.push({
      id: 'account-1',
      product: 'savings',
      openedDay: 1,
      residentId: accountOwner.id,
      person: { ...accountOwner.person },
      mood: 70,
      balance: toMoney(50_000),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: true,
    });
    send(world, { type: 'asset.sell', x: 4, y: 4, branchId: 'branch-1' });

    // The leaver visit mirrors what midnight scheduling writes: the account
    // owner's own resident id and person copy.
    world.town.pendingVisits = [
      {
        kind: 'leaver',
        product: 'savings',
        accountId: 'account-1',
        residentId: accountOwner.id,
        person: { ...accountOwner.person },
        minute: 10 * 60,
      },
    ];
    stepToTick(world, 10 * 60 - 8 * 60);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    expect(world.savingsAccounts[0]?.leaving).toBe(true);
  });
});
