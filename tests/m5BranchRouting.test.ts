import { describe, expect, it } from 'vitest';
import {
  addTestBranch,
  applyCommand,
  createWorld,
  step,
  type Command,
  type World,
} from '@reserve/sim';
import { testPerson } from './helpers/people.js';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function buildOperatingBranch(world: World, branchId: string): void {
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7, branchId });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5, branchId });
  send(world, { type: 'build.foundation', x: 14, y: 1, width: 5, height: 5, branchId });
  send(world, { type: 'build.door', x: 4, y: 7, branchId });
  send(world, { type: 'build.vault-door', x: 7, y: 4, branchId });
  send(world, { type: 'build.door', x: 16, y: 5, branchId });
  send(world, {
    type: 'item.place',
    itemType: 'teller-counter',
    x: 4,
    y: 4,
    facing: 'east',
    branchId,
  });
  send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'east', branchId });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall', branchId });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north', branchId });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north', branchId });
  send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 3, facing: 'north', branchId });
  send(world, {
    type: 'item.place',
    itemType: 'filing-cabinet',
    x: 17,
    y: 3,
    facing: 'north',
    branchId,
  });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault', branchId });
  send(world, { type: 'room.assign', x: 16, y: 3, roomType: 'office', branchId });
  send(world, { type: 'staff.hire', role: 'teller', branchId });
  send(world, { type: 'staff.hire', role: 'loan-officer', branchId });
  send(world, { type: 'branch.open', branchId });
}

function twoBranchWorld(): World {
  const world = createWorld({ seed: 9, startingCash: 80_000_000 });
  const branch2 = addTestBranch(world);
  buildOperatingBranch(world, branch2.id);
  for (let index = 0; index < 8; index += 1) {
    world.town.pendingVisits.push({
      kind: 'joiner',
      product: 'savings',
      accountId: null,
      person: testPerson(),
      minute: 9 * 60 + index * 20,
    });
  }
  return world;
}

function runCustomerTicks(world: World): { sawCustomer: boolean; stoodOnWall: boolean } {
  const branch2 = world.branches[1];
  if (branch2 === undefined) throw new Error('missing branch-2');
  let sawCustomer = false;
  let stoodOnWall = false;
  for (let index = 0; index < 570; index += 1) {
    step(world);
    for (const customer of branch2.customers) {
      if (customer.x < 0 || customer.y < 0) continue;
      sawCustomer = true;
      const tile = branch2.grid.tiles[customer.y * branch2.grid.width + customer.x];
      if (tile?.structure === 'wall') stoodOnWall = true;
    }
  }
  return { sawCustomer, stoodOnWall };
}

describe('M5 branch customer routing', () => {
  it('never routes branch-2 customers through branch-2 walls when branch-1 is empty', () => {
    const world = twoBranchWorld();
    const result = runCustomerTicks(world);
    expect(result.sawCustomer).toBe(true);
    expect(result.stoodOnWall).toBe(false);
  });

  it('still routes branch-2 customers when branch-1 has a doorless foundation over the same area', () => {
    const world = twoBranchWorld();
    send(world, {
      type: 'build.foundation',
      x: 1,
      y: 1,
      width: 7,
      height: 7,
      branchId: 'branch-1',
    });
    const result = runCustomerTicks(world);
    expect(result.sawCustomer).toBe(true);
  });
});
