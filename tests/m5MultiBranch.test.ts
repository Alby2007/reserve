import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  addTestBranch,
  applyCommand,
  completeCustomerTransaction,
  createWorld,
  deserialise,
  getAccountCapacity,
  getVaultCashBalance,
  getVaultCashCapacity,
  hashWorld,
  postTransaction,
  serialise,
  step,
  tileIndex,
  toMoney,
  vaultCashAccountId,
  type Command,
  type World,
  TRANSIT_FEE_PENCE,
} from '@reserve/sim';
import { buildOperatingBranch, send, twoBranchWorld } from './helpers/m5Branches.js';
import { testPerson } from './helpers/people.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function rejection(world: World, command: unknown): string {
  const before = hashWorld(world);
  const events = applyCommand(world, command);
  expect(events).toHaveLength(1);
  expect(events[0]?.type).toBe('command.rejected');
  expect(hashWorld(world)).toBe(before);
  return events[0]?.type === 'command.rejected' ? events[0].reason : '';
}

function emptyTwoBranchWorld(): World {
  const world = createWorld({ seed: 41, startingCash: 80_000_000 });
  addTestBranch(world);
  return world;
}

function operatingTwoBranchWorld(): World {
  const world = twoBranchWorld(43);
  buildOperatingBranch(world, 'branch-1');
  return world;
}

type SaveShape = {
  world: {
    branches: Array<{
      id: string;
      items: Array<Record<string, unknown>>;
      staff: Array<Record<string, unknown>>;
      customers: Array<Record<string, unknown>>;
    }>;
  };
};
const serialized = (world: World): SaveShape => JSON.parse(serialise(world)) as SaveShape;

describe('M5 multi-branch commands and isolation', () => {
  it('creates a test-only empty second branch with the same dimensions', () => {
    const world = createWorld({ seed: 40, width: 9, height: 11 });
    const before = clone(world.branches[0]);
    const branch = addTestBranch(world);
    expect(branch.id).toBe('branch-2');
    expect(branch.grid.width).toBe(9);
    expect(branch.grid.height).toBe(11);
    expect(branch.items).toHaveLength(0);
    expect(branch.staff).toHaveLength(0);
    expect(branch.customers).toHaveLength(0);
    expect(world.ledger.accounts[vaultCashAccountId(branch)]).toEqual({ type: 'asset' });
    expect(world.ledger.balances[vaultCashAccountId(branch)]).toBe(0);
    expect(world.branches[0]).toEqual(before);
    expect(() => addTestBranch(world, 'branch-2')).toThrow('Duplicate branch id');
  });

  it('requires a valid branchId for branch commands when two branches exist', () => {
    const command: Command = { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 };
    const world = emptyTwoBranchWorld();
    expect(rejection(world, command)).toBe(
      'branchId is required when the bank has more than one branch',
    );
    expect(rejection(world, { ...command, branchId: 'branch-9' })).toBe('unknown branch: branch-9');
    expect(rejection(world, { ...command, branchId: 2 })).toBe(
      'branchId must be a non-empty string',
    );
  });

  it('changes only the targeted branch and rejected commands leave the world unchanged', () => {
    const world = emptyTwoBranchWorld();
    const branch1Before = clone(world.branches[0]);
    const branch2Before = clone(world.branches[1]);
    send(world, {
      type: 'build.foundation',
      x: 1,
      y: 1,
      width: 3,
      height: 3,
      branchId: 'branch-2',
    });
    expect(world.branches[0]).toEqual(branch1Before);
    expect(world.branches[1]).not.toEqual(branch2Before);
    expect(world.branches[1]!.grid.tiles[tileIndex(world.branches[1]!.grid, 1, 1)]?.structure).toBe(
      'wall',
    );
    expect(world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, 1, 1)]?.structure).toBe(
      'none',
    );

    const before = hashWorld(world);
    const events = applyCommand(world, {
      type: 'item.place',
      itemType: 'safe',
      x: 1,
      y: 1,
      facing: 'north',
      branchId: 'branch-2',
    });
    expect(events[0]?.type).toBe('command.rejected');
    expect(hashWorld(world)).toBe(before);
    expect(world.branches[0]).toEqual(branch1Before);
  });

  it('hires only into the targeted branch', () => {
    const world = emptyTwoBranchWorld();
    const branch2Before = clone(world.branches[1]);
    send(world, { type: 'staff.hire', role: 'teller', branchId: 'branch-1' });
    expect(world.branches[0].staff.map((staff) => staff.id)).toEqual(['staff-1']);
    expect(world.branches[1]).toEqual(branch2Before);
  });

  it('keeps an empty second branch unchanged while staff and customers use branch-1', () => {
    const world = createWorld({ seed: 44, startingCash: 80_000_000 });
    addTestBranch(world);
    buildOperatingBranch(world, 'branch-1');
    const branch2Before = clone(world.branches[1]);
    let sawBranch1Customer = false;
    for (let index = 0; index < 600; index += 1) {
      step(world);
      if (world.branches[0].customers.length > 0) sawBranch1Customer = true;
    }
    expect(sawBranch1Customer).toBe(true);
    expect(world.branches[0].staff.length).toBeGreaterThan(0);
    expect(world.branches[1]).toEqual(branch2Before);
  });

  it('aggregates vault and account capacity across branches and invalidates branch-local changes', () => {
    const world = operatingTwoBranchWorld();
    expect(getVaultCashCapacity(world)).toBe(20_000_000);
    expect(getAccountCapacity(world)).toBe(200);
    send(world, { type: 'asset.sell', x: 9, y: 3, branchId: 'branch-1' });
    expect(getVaultCashCapacity(world)).toBe(10_000_000);
    expect(getAccountCapacity(world)).toBe(200);
    send(world, { type: 'asset.sell', x: 18, y: 3, branchId: 'branch-2' });
    expect(getVaultCashCapacity(world)).toBe(10_000_000);
    expect(getAccountCapacity(world)).toBe(100);
  });
});

describe('M5 multi-branch save validation and determinism', () => {
  it('saves, reloads and steps a two-branch world deterministically', () => {
    const world = operatingTwoBranchWorld();
    for (let index = 0; index < 240; index += 1) step(world);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    for (let index = 0; index < 240; index += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('rejects a duplicate branch id', () => {
    const world = emptyTwoBranchWorld();
    const save = serialized(world);
    save.world.branches[1]!.id = 'branch-1';
    expect(() => deserialise(JSON.stringify(save))).toThrow('duplicate branch id: branch-1');
  });

  it('rejects an empty branch id', () => {
    const world = emptyTwoBranchWorld();
    const save = serialized(world);
    save.world.branches[1]!.id = '';
    expect(() => deserialise(JSON.stringify(save))).toThrow(/branch 1 id/);
  });

  it('rejects duplicate item, staff and customer ids across branches', () => {
    const world = operatingTwoBranchWorld();
    for (let index = 0; index < 500 && world.branches[0].customers.length === 0; index += 1)
      step(world);
    expect(world.branches[0].customers.length).toBeGreaterThan(0);

    const duplicateItem = serialized(world);
    const item = duplicateItem.world.branches[0]!.items[0]!;
    duplicateItem.world.branches[1]!.items.push({ ...item, x: 2, y: 2 });
    expect(() => deserialise(JSON.stringify(duplicateItem))).toThrow(/duplicate item id/);

    const duplicateStaff = serialized(world);
    duplicateStaff.world.branches[1]!.staff.push({
      ...duplicateStaff.world.branches[0]!.staff[0]!,
      counterId: null,
    });
    expect(() => deserialise(JSON.stringify(duplicateStaff))).toThrow(/duplicate staff id/);

    const duplicateCustomer = serialized(world);
    duplicateCustomer.world.branches[1]!.customers.push({
      ...duplicateCustomer.world.branches[0]!.customers[0]!,
      counterId: null,
    });
    expect(() => deserialise(JSON.stringify(duplicateCustomer))).toThrow(/duplicate customer id/);
  });

  it('rejects duplicate queue ordinals across branches', () => {
    const world = operatingTwoBranchWorld();
    for (let index = 0; index < 500 && world.branches[0].customers.length === 0; index += 1)
      step(world);
    const save = serialized(world);
    const customer = save.world.branches[0]!.customers[0]!;
    customer['queueOrdinal'] = 1;
    save.world.branches[1]!.customers.push({ ...customer, id: 'customer-900', counterId: null });
    expect(() => deserialise(JSON.stringify(save))).toThrow(/duplicate customer queue ordinal/);
  });

  it('rejects a counter id that belongs to another branch', () => {
    const world = operatingTwoBranchWorld();
    const save = serialized(world);
    const branch2Counter = save.world.branches[1]!.items.find(
      (item) => item['type'] === 'teller-counter',
    );
    save.world.branches[0]!.staff[0]!['counterId'] = branch2Counter!['id'];
    expect(() => deserialise(JSON.stringify(save))).toThrow(/references an unknown counter/);
  });
});

describe('M5 two-branch simulation', () => {
  it('runs customers, staff, savings and loans in both branches for several days', () => {
    const world = operatingTwoBranchWorld();
    const sawCustomers = [false, false];
    for (let index = 0; index < 3 * 1440; index += 1) {
      step(world);
      world.branches.forEach((branch, branchIndex) => {
        if (branch.customers.length > 0) sawCustomers[branchIndex] = true;
      });
    }
    expect(sawCustomers).toEqual([true, true]);
    expect(world.branches[0].staff.length).toBeGreaterThan(0);
    expect(world.branches[1]?.staff.length).toBeGreaterThan(0);
    const allItems = world.branches.flatMap((branch) => branch.items);
    const allStaff = world.branches.flatMap((branch) => branch.staff);
    const allCustomers = world.branches.flatMap((branch) => branch.customers);
    expect(new Set(allItems.map((item) => item.id)).size).toBe(allItems.length);
    expect(new Set(allStaff.map((staff) => staff.id)).size).toBe(allStaff.length);
    expect(new Set(allCustomers.map((customer) => customer.id)).size).toBe(allCustomers.length);
    const queueOrdinals = allCustomers
      .map((customer) => customer.queueOrdinal)
      .filter((ordinal): ordinal is number => ordinal !== null);
    expect(new Set(queueOrdinals).size).toBe(queueOrdinals.length);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);
    expect(world.loanApplications.length).toBeGreaterThan(0);
    expect(Object.values(world.ledger.balances).reduce((sum, balance) => sum + balance, 0)).toBe(0);
    expect(world.ledger.balances[ACCOUNT_IDS.reserves]).toBeGreaterThanOrEqual(0);
  });
});

describe('M5 part 2 multi-branch cash', () => {
  const customer = (
    transactionType: 'open' | 'deposit' | 'withdraw' | 'close',
    amount: number,
    accountId: string | null = null,
    residentId: string | null = null,
  ) =>
    ({
      transactionType,
      transactionAmount: toMoney(amount),
      accountId,
      residentId,
      person: testPerson(),
    }) as Parameters<typeof completeCustomerTransaction>[2];

  const firstResidentId = (world: World): string => {
    const resident = world.town.residents[0];
    if (resident === undefined) throw new Error('register empty');
    return resident.id;
  };

  function reduceReservesTo(world: World, target: number): void {
    const current = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    const reduction = current - target;
    if (reduction <= 0) return;
    const result = postTransaction(world.ledger, world.tick, 'Test capital adjustment', [
      { accountId: ACCOUNT_IDS.shareCapital, amount: toMoney(reduction) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-reduction) },
    ]);
    expect(result.ok).toBe(true);
  }

  function moveReservesToVault(world: World, branchId: string, amount: number): void {
    const result = postTransaction(world.ledger, world.tick, 'Test cash transfer', [
      { accountId: `cash-${branchId}`, amount: toMoney(amount) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
    ]);
    expect(result.ok).toBe(true);
  }

  function injectVault(world: World, branchId: string, amount: number): void {
    const result = postTransaction(world.ledger, world.tick, 'Test vault injection', [
      { accountId: `cash-${branchId}`, amount: toMoney(amount) },
      { accountId: ACCOUNT_IDS.shareCapital, amount: toMoney(-amount) },
    ]);
    expect(result.ok).toBe(true);
  }

  it('puts an opening deposit only in its own branch vault', () => {
    const world = operatingTwoBranchWorld();
    completeCustomerTransaction(
      world,
      world.branches[1]!,
      customer('open', 25_000, null, firstResidentId(world)),
    );
    expect(getVaultCashBalance(world, world.branches[0])).toBe(0);
    expect(getVaultCashBalance(world, world.branches[1]!)).toBe(25_000);
    expect(world.savingsAccounts).toHaveLength(1);
  });

  it('refuses a withdrawal from an empty branch vault even when another branch has cash', () => {
    const world = operatingTwoBranchWorld();
    const accountOwner = world.town.residents[0];
    if (accountOwner === undefined) throw new Error('register empty');
    accountOwner.bank = 'you';
    world.savingsAccounts.push({
      id: 'account-1',
      product: 'savings',
      openedDay: 1,
      residentId: accountOwner.id,
      person: accountOwner.person,
      mood: 70,
      balance: toMoney(20_000),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
    world.nextSavingsAccountNumber = 2;
    injectVault(world, 'branch-2', 50_000);
    completeCustomerTransaction(
      world,
      world.branches[0],
      customer('withdraw', 10_000, 'account-1'),
    );
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    expect(world.savingsAccounts[0]?.balance).toBe(20_000);
    expect(getVaultCashBalance(world, world.branches[1]!)).toBe(50_000);
  });

  it('applies an order only to its branch', () => {
    const world = operatingTwoBranchWorld();
    // The manual order's branch isolation is what is tested here; the default
    // auto rule would order for the other branch at the same 08:00 cycle, so
    // it is switched off on both.
    for (const branch of world.branches) {
      send(world, {
        type: 'cash.set-policy',
        enabled: false,
        minVaultPence: 0,
        maxVaultPence: 0,
        branchId: branch.id,
      });
    }
    send(world, { type: 'cash.order', amount: 300_000, branchId: 'branch-2' });
    expect(world.branches[0].pendingCashOrderPence).toBe(0);
    expect(world.branches[1]?.pendingCashOrderPence).toBe(300_000);
    world.tick = 1439;
    step(world);
    expect(getVaultCashBalance(world, world.branches[0])).toBe(0);
    expect(getVaultCashBalance(world, world.branches[1]!)).toBe(300_000);
  });

  it('fills two orders in branch list order when reserves cover only part', () => {
    const world = operatingTwoBranchWorld();
    send(world, { type: 'cash.order', amount: 600_000, branchId: 'branch-1' });
    send(world, { type: 'cash.order', amount: 500_000, branchId: 'branch-2' });
    reduceReservesTo(world, 800_000);
    world.tick = 1439;
    step(world);
    // Branch-1 fills in full (600k principal); its fee leaves reserves at
    // 197k. Branch-2's delivery is what remains — and its own fee is then
    // taken from the cash just delivered, since reserves are empty.
    expect(getVaultCashBalance(world, world.branches[0])).toBe(600_000);
    expect(getVaultCashBalance(world, world.branches[1]!)).toBe(200_000 - 2 * TRANSIT_FEE_PENCE);
    expect(world.ledger.balances[ACCOUNT_IDS.reserves]).toBe(0);
  });

  it('requires a valid branchId for cash.order with two branches', () => {
    const world = operatingTwoBranchWorld();
    expect(rejection(world, { type: 'cash.order', amount: 1_000 })).toBe(
      'branchId is required when the bank has more than one branch',
    );
    expect(rejection(world, { type: 'cash.order', amount: 1_000, branchId: 'branch-9' })).toBe(
      'unknown branch: branch-9',
    );
    expect(rejection(world, { type: 'cash.order', amount: 1_000, branchId: 3 })).toBe(
      'branchId must be a non-empty string',
    );
  });

  it('splits one construction payment between reserves and only that branch vault', () => {
    const world = operatingTwoBranchWorld();
    injectVault(world, 'branch-2', 1_000_000);
    reduceReservesTo(world, 800_000);
    moveReservesToVault(world, 'branch-1', 500_000);
    const branch2Before = getVaultCashBalance(world, world.branches[1]!);
    const transactionsBefore = world.ledger.transactions.length;
    send(world, {
      type: 'item.place',
      itemType: 'safe',
      x: 9,
      y: 4,
      facing: 'north',
      branchId: 'branch-1',
    });
    const transaction = world.ledger.transactions[transactionsBefore];
    expect(transaction?.entries).toEqual([
      { accountId: ACCOUNT_IDS.equipment, amount: 800_000 },
      { accountId: ACCOUNT_IDS.reserves, amount: -300_000 },
      { accountId: 'cash-branch-1', amount: -500_000 },
    ]);
    expect(getVaultCashBalance(world, world.branches[1]!)).toBe(branch2Before);
  });

  it('cannot use another branch vault for wages', () => {
    const world = operatingTwoBranchWorld();
    reduceReservesTo(world, 0);
    expect(getVaultCashBalance(world, world.branches[0])).toBe(0);
    injectVault(world, 'branch-2', 100_000);
    world.tick = 40;
    send(world, { type: 'staff.hire', role: 'teller', branchId: 'branch-1' });
    step(world);
    step(world);
    expect(world.branches[0].staff.some((staff) => staff.status === 'unpaid')).toBe(true);
    expect(getVaultCashBalance(world, world.branches[1]!)).toBe(100_000);
  });

  it('moves only the altered branch excess to reserves when a safe is removed', () => {
    const world = operatingTwoBranchWorld();
    injectVault(world, 'branch-1', 100_000);
    injectVault(world, 'branch-2', 100_000);
    const reservesBefore = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    send(world, { type: 'asset.sell', x: 9, y: 3, branchId: 'branch-1' });
    expect(getVaultCashBalance(world, world.branches[0])).toBe(0);
    expect(getVaultCashBalance(world, world.branches[1]!)).toBe(100_000);
    expect(world.ledger.balances[ACCOUNT_IDS.reserves]).toBe(reservesBefore + 500_000);
  });
});
