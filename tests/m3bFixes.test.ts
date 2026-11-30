import { describe, expect, it } from 'vitest';
import { applyCommand, createWorld, serialise, step, type Command, type World } from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}
function bankWorld(seed = 9): World {
  const world = createWorld({ seed });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'staff.hire', role: 'teller' });
  return world;
}
function ticks(world: World, count: number) {
  for (let index = 0; index < count; index += 1) step(world);
}
function busyWorld(): World {
  const world = bankWorld();
  ticks(world, 180);
  expect(world.customers.length).toBeGreaterThan(0);
  return world;
}

describe('M3b changes while people are on site', () => {
  it('serialises immediately after removing a counter used by customers', () => {
    const world = busyWorld();
    send(world, { type: 'item.remove', x: 4, y: 4 });
    expect(() => serialise(world)).not.toThrow();
    expect(world.customers.every((customer) => customer.counterId !== 'item-1')).toBe(true);
  });

  it('serialises after clearing a hall and makes unserved customers inside leave', () => {
    const world = busyWorld();
    const beforeGaveUp = world.customerFiguresToday.gaveUp;
    const inside = world.customers.filter((customer) => customer.x < 8 && customer.y < 8).length;
    expect(inside).toBeGreaterThan(0);
    send(world, { type: 'room.clear', x: 4, y: 4 });
    expect(() => serialise(world)).not.toThrow();
    expect(
      world.customers.some(
        (customer) => customer.x < 8 && customer.y < 8 && customer.status === 'leaving',
      ),
    ).toBe(true);
    expect(world.customerFiguresToday.gaveUp).toBeGreaterThan(beforeGaveUp);
  });

  it('leaving customers can cross former hall and staff-side restrictions to get out', () => {
    const world = busyWorld();
    send(world, { type: 'room.clear', x: 4, y: 4 });
    const leaving = world.customers.filter((customer) => customer.status === 'leaving').length;
    expect(leaving).toBeGreaterThan(0);
    ticks(world, 80);
    expect(world.customers.filter((customer) => customer.status === 'leaving')).toHaveLength(0);
  });
});
