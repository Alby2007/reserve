import { addTestBranch, applyCommand, createWorld, type Command, type World } from '@reserve/sim';

export function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

export function buildOperatingBranch(world: World, branchId: string): void {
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
  send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'north', branchId });
  send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'north', branchId });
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
}

export function twoBranchWorld(seed = 9): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  const branch2 = addTestBranch(world);
  buildOperatingBranch(world, branch2.id);
  return world;
}
