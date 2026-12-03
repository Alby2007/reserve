import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  createWorld,
  deserialise,
  findPath,
  getUsableCounters,
  hashWorld,
  serialise,
  step,
  type Command,
  type World,
} from '@reserve/sim';
import { testPerson } from './helpers/people.js';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}
function bankWorld(seed = 9): World {
  const world = createWorld({ seed });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 4 });
  send(world, { type: 'build.door', x: 16, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 16, y: 3, roomType: 'office' });
  send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'branch.open' });
  return world;
}
function scheduleJoiners(world: World): void {
  for (let index = 0; index < 8; index += 1) {
    world.town.pendingVisits.push({
      kind: 'joiner',
      product: 'savings',
      accountId: null,
      person: testPerson(),
      minute: 9 * 60 + index * 30,
    });
  }
}
function ticks(world: World, count: number) {
  for (let index = 0; index < count; index += 1) step(world);
}

describe('customers and queues', () => {
  it('generates a deterministic day of arrivals, serves customers and reconciles figures', () => {
    const world = bankWorld();
    scheduleJoiners(world);
    ticks(world, 570);
    const figures = world.customerFiguresToday;
    expect(figures.arrived).toBeGreaterThan(5);
    expect(figures.arrived).toBeLessThan(30);
    expect(figures.served).toBeGreaterThan(0);
    const onSite = world.branches[0].customers.length;
    expect(figures.arrived).toBe(
      figures.served + figures.gaveUp + figures.unservedAtClosing + onSite,
    );
    ticks(world, 60);
    expect(world.branches[0].customers).toHaveLength(0);
  });

  it('matches exactly after saving and reloading while customers are busy', () => {
    const world = bankWorld();
    scheduleJoiners(world);
    ticks(world, 180);
    expect(world.branches[0].customers.length).toBeGreaterThan(0);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    for (let index = 0; index < 80; index += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('gates vault doors by functional open state in pathfinding', () => {
    const world = createWorld({ seed: 3, width: 5, height: 5 });
    for (let x = 0; x < 5; x += 1) {
      const tile = world.branches[0].grid.tiles[2 * 5 + x];
      if (tile !== undefined) tile.structure = x === 2 ? 'vault-door' : 'wall';
    }
    const doorTile = world.branches[0].grid.tiles[2 * 5 + 2];
    // Closed (or never-opened) vault doors block everyone, staff included.
    expect(findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'staff')).toBeNull();
    expect(findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'customer')).toBeNull();
    // Fully open vault doors pass staff but never customers.
    if (doorTile !== undefined) doorTile.vaultDoor = { phase: 'open', sinceTick: 0 };
    expect(findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'staff')).not.toBeNull();
    expect(findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'customer')).toBeNull();
    // Opening or closing doors are still blocked for everyone.
    if (doorTile !== undefined) doorTile.vaultDoor = { phase: 'opening', sinceTick: 0 };
    expect(findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'staff')).toBeNull();
  });

  it('does not count a bank unreachable from the street as usable', () => {
    const world = bankWorld();
    for (let x = 0; x < world.branches[0].grid.width; x += 1) {
      const tile =
        world.branches[0].grid.tiles[
          (world.branches[0].grid.height - 1) * world.branches[0].grid.width + x
        ];
      if (tile !== undefined) tile.structure = 'wall';
    }
    world.branches[0].layoutRevision += 1;
    expect(getUsableCounters(world.branches[0])).toHaveLength(0);
  });

  it('rejects firing an already fired teller without mutation', () => {
    const world = bankWorld();
    world.tick = 30;
    const staff = world.branches[0].staff[0];
    if (staff !== undefined) {
      Object.assign(staff, { x: 5, y: 4, status: 'at-counter', counterId: 'item-1', paidDay: 1 });
    }
    applyCommand(world, { type: 'staff.fire', staffId: 'staff-1' });
    expect(staff?.fired).toBe(true);
    const before = hashWorld(world);
    const events = applyCommand(world, { type: 'staff.fire', staffId: 'staff-1' });
    expect(events[0]?.type).toBe('command.rejected');
    expect(events[0]?.type === 'command.rejected' ? events[0].reason : '').toBe(
      'staff member already fired',
    );
    expect(hashWorld(world)).toBe(before);
  });
});
