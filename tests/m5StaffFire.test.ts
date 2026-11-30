import { describe, expect, it } from 'vitest';
import {
  addTestBranch,
  applyCommand,
  createWorld,
  hashWorld,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function rejection(world: World, command: unknown): string {
  const before = hashWorld(world);
  const events = applyCommand(world, command);
  expect(events).toHaveLength(1);
  expect(events[0]?.type).toBe('command.rejected');
  expect(hashWorld(world)).toBe(before);
  return events[0]?.type === 'command.rejected' ? events[0].reason : '';
}

function twoStaffWorld(): World {
  const world = createWorld({ seed: 31 });
  addTestBranch(world);
  send(world, { type: 'staff.hire', role: 'teller', branchId: 'branch-1' });
  send(world, { type: 'staff.hire', role: 'teller', branchId: 'branch-2' });
  return world;
}

describe('M5 staff.fire branch resolution', () => {
  it('requires branchId when more than one branch exists', () => {
    const world = twoStaffWorld();
    expect(rejection(world, { type: 'staff.fire', staffId: 'staff-1' })).toBe(
      'branchId is required when the bank has more than one branch',
    );
    expect(world.branches[0].staff).toHaveLength(1);
    expect(world.branches[1]?.staff).toHaveLength(1);
  });

  it('rejects unknown and invalid branch ids without mutation', () => {
    const world = twoStaffWorld();
    expect(rejection(world, { type: 'staff.fire', staffId: 'staff-1', branchId: 'branch-9' })).toBe(
      'unknown branch: branch-9',
    );
    expect(rejection(world, { type: 'staff.fire', staffId: 'staff-1', branchId: 2 })).toBe(
      'branchId must be a non-empty string',
    );
  });

  it('does not fire staff who belong to another branch', () => {
    const world = twoStaffWorld();
    expect(rejection(world, { type: 'staff.fire', staffId: 'staff-2', branchId: 'branch-1' })).toBe(
      'unknown staff member',
    );
    expect(world.branches[1]?.staff[0]?.fired).toBe(false);
  });

  it('fires only the named branch member when branchId is correct', () => {
    const world = twoStaffWorld();
    send(world, { type: 'staff.fire', staffId: 'staff-2', branchId: 'branch-2' });
    expect(world.branches[0].staff).toHaveLength(1);
    expect(world.branches[1]?.staff).toHaveLength(0);
  });
});
