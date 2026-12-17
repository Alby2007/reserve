import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  deserialise,
  findPath,
  getCashBalance,
  getStaffedCounterCount,
  getUsableCounters,
  hashWorld,
  replay,
  serialise,
  step,
  toMoney,
  TELLER_DAILY_WAGE_PENCE,
  tileIndex,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
  return events;
}

function rejection(world: World, command: Command): string {
  const before = hashWorld(world);
  const events = applyCommand(world, command);
  expect(events).toHaveLength(1);
  expect(events[0]?.type).toBe('command.rejected');
  expect(hashWorld(world)).toBe(before);
  return events[0]?.type === 'command.rejected' ? events[0].reason : '';
}

function bankWorld(seed = 9): World {
  const world = createWorld({ seed });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 4 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  return world;
}

function twoCounterWorld(seed = 9): World {
  const world = bankWorld(seed);
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east' });
  return world;
}

function ticksUntilSeated(world: World, staffIndex = 0, maxTicks = 400): void {
  let elapsed = 0;
  while (elapsed < maxTicks) {
    const staff = world.branches[0].staff[staffIndex];
    if (staff?.status === 'at-counter' && staff.cashTrip === undefined) return;
    step(world);
    elapsed += 1;
  }
}

function verifySaveReloadEveryTick(createScenario: () => World, ticksToSave: number): void {
  for (let saveTick = 0; saveTick <= ticksToSave; saveTick += 1) {
    const original = createScenario();
    ticks(original, saveTick);
    const restored = deserialise(serialise(original));
    expect(hashWorld(restored)).toBe(hashWorld(original));
    for (let index = 0; index < 35; index += 1) {
      step(original);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(original));
  }
}

function ticks(world: World, count: number) {
  const events = [];
  for (let index = 0; index < count; index += 1) events.push(...step(world));
  return events;
}

describe('movement pathfinding', () => {
  it('paths deterministically through doors and chairs while walls and blocking items block', () => {
    const world = bankWorld();
    const first = findPath(world.branches[0], { x: 4, y: 29 }, { x: 5, y: 4 });
    const second = findPath(world.branches[0], { x: 4, y: 29 }, { x: 5, y: 4 });
    expect(first).not.toBeNull();
    expect(first).toEqual(second);
    expect(first?.[first.length - 1]).toEqual({ x: 5, y: 4 });
    expect(first?.some((position) => position.x === 4 && position.y === 7)).toBe(true);
    expect(first?.some((position) => position.x === 4 && position.y === 4)).toBe(false);

    const blocked = bankWorld();
    const door = blocked.branches[0].grid.tiles[tileIndex(blocked.branches[0].grid, 4, 7)];
    if (door !== undefined) door.structure = 'wall';
    expect(findPath(blocked.branches[0], { x: 4, y: 29 }, { x: 5, y: 4 })).toBeNull();
  });
});

describe('teller commands, shifts and wages', () => {
  it('accepts hire and rejects malformed or unknown staff commands without mutation', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    expect(world.branches[0].staff).toHaveLength(1);
    expect(world.branches[0].staff[0]?.id).toBe('staff-1');
    expect(rejection(world, { type: 'staff.fire', staffId: 'missing' })).toBe(
      'unknown staff member',
    );
    const before = hashWorld(world);
    const malformed = applyCommand(world, { type: 'staff.hire' });
    expect(malformed[0]?.type).toBe('command.rejected');
    expect(hashWorld(world)).toBe(before);
  });

  it('pays at 08:30, walks in, reaches the counter, leaves, and returns next day', () => {
    const world = bankWorld();
    const cashBefore = getCashBalance(world);
    send(world, { type: 'staff.hire', role: 'teller' });
    const events = ticks(world, 30);
    expect(events.some((event) => event.type === 'ledger.transaction-posted')).toBe(true);
    expect(getCashBalance(world)).toBe(cashBefore - TELLER_DAILY_WAGE_PENCE);
    expect(world.branches[0].staff[0]?.status).toBe('walking-in');
    expect(world.branches[0].staff[0]?.x).toBeGreaterThanOrEqual(0);
    expect(getStaffedCounterCount(world.branches[0])).toBe(0);

    ticks(world, 35);
    expect(world.branches[0].staff[0]?.status).toBe('at-counter');
    expect(world.branches[0].staff[0]?.counterId).toBe('item-1');
    expect(getStaffedCounterCount(world.branches[0])).toBe(1);
    expect(getUsableCounters(world.branches[0])).toHaveLength(1);

    while (world.tick < 1020) step(world);
    ticks(world, 40);
    expect(world.branches[0].staff[0]?.x).toBe(-1);
    expect(world.branches[0].staff[0]?.status).toBe('off-shift');
    while (world.tick < 1470) step(world);
    expect(world.branches[0].staff[0]?.paidDay).toBe(2);
    expect(world.branches[0].staff[0]?.status).toBe('walking-in');
  });

  it('hires during the shift with immediate payment and records unpaid tellers when cash is short', () => {
    const world = bankWorld(10);
    world.tick = 40;
    send(world, { type: 'staff.hire', role: 'teller' });
    expect(world.branches[0].staff[0]?.paidDay).toBe(1);
    expect(world.branches[0].staff[0]?.status).toBe('walking-in');

    const poor = bankWorld(11);
    send(poor, { type: 'debug.spend', amount: getCashBalance(poor) - 100 });
    send(poor, { type: 'staff.hire', role: 'teller' });
    const events = ticks(poor, 30 - poor.tick);
    expect(events.some((event) => event.type === 'staff.unpaid')).toBe(true);
    expect(poor.branches[0].staff[0]?.status).toBe('unpaid');
    expect(poor.branches[0].staff[0]?.x).toBe(-1);
  });

  it('fires a teller, who leaves without refund and is then removed', () => {
    const world = bankWorld();
    const cashBefore = getCashBalance(world);
    send(world, { type: 'staff.hire', role: 'teller' });
    ticks(world, 35);
    send(world, { type: 'staff.fire', staffId: 'staff-1' });
    expect(world.branches[0].staff[0]?.status).toBe('leaving');
    ticks(world, 40);
    expect(world.branches[0].staff).toHaveLength(0);
    expect(getCashBalance(world)).toBeLessThan(cashBefore);
  });

  it('rejects construction or items on a person with no mutation', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    ticks(world, 31);
    const staff = world.branches[0].staff[0];
    expect(staff).toBeDefined();
    if (staff === undefined) return;
    expect(rejection(world, { type: 'build.wall', from: staff, to: staff })).toBe(
      'someone is standing there',
    );
  });

  it('allows removal under a person, loses the counter, and removes trapped leavers after 30 minutes', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    ticksUntilSeated(world);
    expect(world.branches[0].staff[0]?.status).toBe('at-counter');
    send(world, { type: 'asset.sell', x: 5, y: 4 });
    ticks(world, 2);
    expect(world.branches[0].staff[0]?.status).toBe('leaving');

    const trapped = bankWorld(13);
    send(trapped, { type: 'staff.hire', role: 'teller' });
    ticksUntilSeated(trapped);
    const door = trapped.branches[0].grid.tiles[tileIndex(trapped.branches[0].grid, 4, 7)];
    if (door !== undefined) door.structure = 'wall';
    trapped.branches[0].layoutRevision += 1;
    while (trapped.tick < 1020) step(trapped);
    ticks(trapped, 31);
    expect(trapped.branches[0].staff[0]?.x).toBe(-1);
  });

  it('save and reload mid-walk continues exactly like an uninterrupted run', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    ticks(world, 34);
    expect(world.branches[0].staff[0]?.path.length).toBeGreaterThan(0);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    for (let index = 0; index < 100; index += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('rejects placing an item on a walking teller without mutation', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    let steps = 0;
    while (
      !(world.branches[0].staff[0]?.x === 5 && world.branches[0].staff[0]?.y === 5) &&
      steps < 200
    ) {
      step(world);
      steps += 1;
    }
    expect(world.branches[0].staff[0]).toMatchObject({ x: 5, y: 5 });
    const before = serialise(world);
    const events = applyCommand(world, {
      type: 'item.place',
      itemType: 'chair',
      x: 5,
      y: 5,
      facing: 'north',
    });
    expect(events.some((event) => event.type === 'command.rejected')).toBe(true);
    expect(events.find((event) => event.type === 'command.rejected')).toMatchObject({
      reason: 'someone is standing there',
    });
    expect(serialise(world)).toBe(before);
  });

  it('retries entry when a removed door is rebuilt', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    send(world, { type: 'build.demolish', x: 4, y: 7, width: 1, height: 1 });
    ticks(world, 31);
    expect(world.branches[0].staff[0]?.paidDay).toBe(1);
    expect(world.branches[0].staff[0]?.x).toBe(-1);
    send(world, { type: 'build.wall', from: { x: 4, y: 7 }, to: { x: 4, y: 7 } });
    send(world, { type: 'build.door', x: 4, y: 7 });
    ticks(world, 3);
    expect(world.branches[0].staff[0]?.x).toBeGreaterThanOrEqual(0);
    expect(world.branches[0].staff[0]?.status).toBe('walking-in');
  });

  it('releases a fired teller counter while they are still walking out', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    ticks(world, 100);
    expect(world.branches[0].staff[0]?.status).toBe('at-counter');
    send(world, { type: 'staff.fire', staffId: 'staff-1' });
    send(world, { type: 'staff.hire', role: 'teller' });
    step(world);
    expect(
      world.branches[0].staff.some((staff) => staff.id === 'staff-2' && staff.counterId !== null),
    ).toBe(true);
  });

  it('rejects a save with a teller inside a wall or blocking item', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    ticks(world, 60);
    const save = JSON.parse(serialise(world)) as {
      world: { branches: [{ staff: Array<{ x: number; y: number }> }] };
    };
    save.world.branches[0].staff[0]!.x = 1;
    save.world.branches[0].staff[0]!.y = 1;
    expect(() => deserialise(JSON.stringify(save))).toThrow('standing in a wall');
  });

  it('replays staff commands deterministically', () => {
    const config = { seed: 9, startingCash: 15_000_000, width: 40, height: 30 };
    const log = [
      {
        tick: 0,
        command: { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 } as Command,
      },
      {
        tick: 0,
        command: { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 } as Command,
      },
      { tick: 0, command: { type: 'build.door', x: 4, y: 7 } as Command },
      { tick: 0, command: { type: 'build.vault-door', x: 7, y: 4 } as Command },
      {
        tick: 0,
        command: {
          type: 'item.place',
          itemType: 'teller-counter',
          x: 4,
          y: 4,
          facing: 'east',
        } as Command,
      },
      {
        tick: 0,
        command: { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' } as Command,
      },
      {
        tick: 0,
        command: { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' } as Command,
      },
      {
        tick: 0,
        command: { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' } as Command,
      },
      {
        tick: 0,
        command: { type: 'room.assign', x: 9, y: 3, roomType: 'vault' } as Command,
      },
      { tick: 0, command: { type: 'staff.hire', role: 'teller' } as Command },
    ];
    const result = replay(config, log, 100);
    const manual = bankWorld();
    send(manual, { type: 'staff.hire', role: 'teller' });
    ticks(manual, 100);
    expect(result.hash).toBe(hashWorld(manual));
  });

  it('uses the shortest bottom-edge entry and exit tiles', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    ticks(world, 30);
    expect(world.branches[0].staff[0]).toMatchObject({ x: 4, y: 29 });
    while (world.tick < 540) step(world);
    expect(world.branches[0].staff[0]?.pathTargetX).toBe(4);
    expect(world.branches[0].staff[0]?.pathTargetY).toBe(29);
  });

  it('keeps stable assignments and assigns only paid tellers in id order', () => {
    const world = twoCounterWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    send(world, { type: 'staff.hire', role: 'teller' });
    ticks(world, 30);
    expect(world.branches[0].staff[0]?.counterId).toBe('item-1');
    expect(world.branches[0].staff[1]?.counterId).toBe('item-4');
    ticks(world, 10);
    expect(world.branches[0].staff[0]?.counterId).toBe('item-1');
    expect(world.branches[0].staff[1]?.counterId).toBe('item-4');

    const poor = twoCounterWorld(10);
    send(poor, { type: 'debug.spend', amount: getCashBalance(poor) - TELLER_DAILY_WAGE_PENCE });
    send(poor, { type: 'staff.hire', role: 'teller' });
    send(poor, { type: 'staff.hire', role: 'teller' });
    ticks(poor, 30);
    expect(poor.branches[0].staff[0]?.counterId).toBe('item-1');
    expect(poor.branches[0].staff[1]?.counterId).toBeNull();
  });

  it('turns a leaving teller back when a counter becomes free during the shift', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    ticksUntilSeated(world);
    send(world, { type: 'asset.sell', x: 5, y: 4 });
    ticks(world, 2);
    expect(world.branches[0].staff[0]?.status).toBe('leaving');
    send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
    ticks(world, 2);
    expect(world.branches[0].staff[0]?.status).not.toBe('leaving');
    expect(world.branches[0].staff[0]?.counterId).toBe('item-1');
  });

  it('serializes immediately after an assigned counter is removed', () => {
    const world = bankWorld();
    send(world, { type: 'staff.hire', role: 'teller' });
    ticksUntilSeated(world);
    expect(world.branches[0].staff[0]?.counterId).toBe('item-1');
    send(world, { type: 'asset.sell', x: 4, y: 4 });
    expect(world.branches[0].staff[0]?.counterId).toBeNull();
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    step(world);
    step(restored);
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('chooses unique names while unused names remain', () => {
    const world = bankWorld();
    for (let index = 0; index < 8; index += 1) send(world, { type: 'staff.hire', role: 'teller' });
    expect(new Set(world.branches[0].staff.map((staff) => staff.name)).size).toBe(8);
  });

  it('matches after saving and reloading at every tick while walking', () => {
    verifySaveReloadEveryTick(() => {
      const world = bankWorld();
      send(world, { type: 'staff.hire', role: 'teller' });
      return world;
    }, 45);
  }, 30000);

  it('matches after saving and reloading at every tick while trapped', () => {
    verifySaveReloadEveryTick(() => {
      const world = bankWorld(13);
      send(world, { type: 'staff.hire', role: 'teller' });
      ticks(world, 60);
      send(world, { type: 'asset.sell', x: 5, y: 4 });
      step(world);
      const door = world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, 4, 7)];
      if (door !== undefined) {
        door.structure = 'wall';
        door.bookValue = toMoney(door.bookValue - 150_000);
        world.ledger.balances['premises'] = toMoney(
          (world.ledger.balances['premises'] ?? 0) - 150_000,
        );
        world.ledger.balances['write-offs'] = toMoney(
          (world.ledger.balances['write-offs'] ?? 0) + 150_000,
        );
      }
      world.branches[0].layoutRevision += 1;
      return world;
    }, 35);
  }, 30000);

  it('matches after saving and reloading at every tick while reassigned', () => {
    verifySaveReloadEveryTick(() => {
      const world = twoCounterWorld(14);
      send(world, { type: 'staff.hire', role: 'teller' });
      ticks(world, 60);
      expect(world.branches[0].staff[0]?.counterId).toBe('item-1');
      send(world, { type: 'asset.sell', x: 4, y: 4 });
      return world;
    }, 35);
  }, 30000);

  it('keeps people off blocking tiles and the ledger balanced across mixed deterministic commands and ticks', () => {
    const world = bankWorld(12);
    send(world, { type: 'staff.hire', role: 'teller' });
    send(world, { type: 'staff.hire', role: 'teller' });
    const commands: Command[] = [
      { type: 'item.place', itemType: 'desk', x: 2, y: 2, facing: 'north' },
      { type: 'asset.sell', x: 2, y: 2 },
      { type: 'build.wall', from: { x: 8, y: 2 }, to: { x: 8, y: 6 } },
      { type: 'build.demolish', x: 8, y: 2, width: 1, height: 5 },
    ];
    for (let round = 0; round < 30; round += 1) {
      applyCommand(world, commands[round % commands.length]);
      ticks(world, 7);
      for (const staff of world.branches[0].staff) {
        if (staff.x >= 0 && staff.y >= 0) {
          const tile =
            world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, staff.x, staff.y)];
          expect(tile?.structure).not.toBe('wall');
          const item = world.branches[0].items.find(
            (candidate) => candidate.x === staff.x && candidate.y === staff.y,
          );
          expect(item === undefined || item.type === 'chair').toBe(true);
        }
      }

      expect(Object.values(world.ledger.balances).reduce((sum, balance) => sum + balance, 0)).toBe(
        0,
      );
    }
  });
});
