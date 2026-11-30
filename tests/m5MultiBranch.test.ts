import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  addTestBranch,
  applyCommand,
  createWorld,
  deserialise,
  getAccountCapacity,
  getVaultCashCapacity,
  hashWorld,
  serialise,
  step,
  tileIndex,
  vaultCashAccountId,
  type Command,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch, send, twoBranchWorld } from './helpers/m5Branches.js';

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
    send(world, { type: 'item.remove', x: 9, y: 3, branchId: 'branch-1' });
    expect(getVaultCashCapacity(world)).toBe(10_000_000);
    expect(getAccountCapacity(world)).toBe(200);
    send(world, { type: 'item.remove', x: 17, y: 3, branchId: 'branch-2' });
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
