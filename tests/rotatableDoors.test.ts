import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  deriveDoorOrientation,
  deserialise,
  serialise,
  tileIndex,
  type BuildDoorCommand,
  type BuildVaultDoorCommand,
  type Command,
  type World,
} from '@reserve/sim';

function door(x: number, y: number, orientation?: 'horizontal' | 'vertical'): BuildDoorCommand {
  return orientation === undefined
    ? { type: 'build.door', x, y }
    : { type: 'build.door', x, y, orientation };
}

function vaultDoor(
  x: number,
  y: number,
  orientation?: 'horizontal' | 'vertical',
): BuildVaultDoorCommand {
  return orientation === undefined
    ? { type: 'build.vault-door', x, y }
    : { type: 'build.vault-door', x, y, orientation };
}

function tileAt(world: World, x: number, y: number) {
  const tile = world.branches[0].grid.tiles[tileIndex(world.branches[0].grid, x, y)];
  if (tile === undefined) {
    throw new Error(`missing tile ${x},${y}`);
  }
  return tile;
}

function accepted(events: { type: string }[]): boolean {
  return events.some((event) => event.type === 'command.accepted');
}

function rejectionReason(events: { type: string; reason?: string }[]): string | null {
  return events.find((event) => event.type === 'command.rejected')?.reason ?? null;
}

/** Foundation plus walls forming a T-junction at (7,5): the horizontal line y=5 x5..9 meets the vertical stub x=7 y3..5. */
function junctionWorld(): World {
  const world = createWorld({ seed: 42, plotId: 'high-street' });
  const build = (command: Command) => {
    const events = applyCommand(world, command);
    if (!accepted(events)) {
      throw new Error(`setup command rejected: ${command.type}`);
    }
  };
  build({ type: 'build.foundation', x: 3, y: 2, width: 10, height: 8 });
  build({ type: 'build.wall', from: { x: 5, y: 5 }, to: { x: 9, y: 5 } });
  build({ type: 'build.wall', from: { x: 7, y: 3 }, to: { x: 7, y: 4 } });
  return world;
}

describe('rotatable doors', () => {
  it('explicit orientation persists on the tile and round-trips through serialization', () => {
    const world = junctionWorld();
    expect(accepted(applyCommand(world, door(7, 5, 'horizontal')))).toBe(true);
    expect(tileAt(world, 7, 5).doorOrientation).toBe('horizontal');

    const restored = deserialise(serialise(world));
    expect(tileAt(restored, 7, 5).doorOrientation).toBe('horizontal');
    expect(serialise(restored)).toBe(serialise(world));
  });

  it('legacy placement without orientation stores no field and derives exactly as before', () => {
    const world = createWorld({ seed: 42, plotId: 'high-street' });
    applyCommand(world, { type: 'build.foundation', x: 3, y: 2, width: 10, height: 8 });
    applyCommand(world, { type: 'build.wall', from: { x: 5, y: 5 }, to: { x: 9, y: 5 } });
    expect(accepted(applyCommand(world, door(7, 5)))).toBe(true);
    const tile = tileAt(world, 7, 5);
    expect('doorOrientation' in tile).toBe(false);
    // east/west wall neighbours mean a horizontal wall line — the pre-rotation rule
    expect(deriveDoorOrientation(world.branches[0].grid, 7, 5)).toBe('horizontal');
    // a tile with no east/west wall-like neighbours derives vertical
    expect(deriveDoorOrientation(world.branches[0].grid, 6, 4)).toBe('vertical');

    const restored = deserialise(serialise(world));
    expect('doorOrientation' in tileAt(restored, 7, 5)).toBe(false);
    expect(serialise(restored)).toBe(serialise(world));
  });

  it('validation without orientation is unchanged: junctions reject, mid-line accepts', () => {
    const world = junctionWorld();
    const junction = applyCommand(world, door(7, 5));
    expect(accepted(junction)).toBe(false);
    expect(rejectionReason(junction)).toBe(
      'door requires wall or door neighbours on two opposite sides only',
    );

    const midline = applyCommand(world, door(6, 5));
    expect(accepted(midline)).toBe(true);

    const outOfNowhere = applyCommand(world, door(4, 4, 'horizontal'));
    expect(accepted(outOfNowhere)).toBe(false);
  });

  it('explicit orientation resolves the junction case and rejects mismatched lines', () => {
    const world = junctionWorld();
    expect(accepted(applyCommand(world, door(7, 5, 'horizontal')))).toBe(true);

    // vertical at the same tile lacks southern support — still rejected
    const world2 = junctionWorld();
    const mismatch = applyCommand(world2, door(7, 5, 'vertical'));
    expect(accepted(mismatch)).toBe(false);
    expect(rejectionReason(mismatch)).toBe(
      'door requires wall or door neighbours on both sides of the chosen wall line',
    );

    const badValue = applyCommand(world2, door(6, 5, 'diagonal' as 'horizontal'));
    expect(accepted(badValue)).toBe(false);
    expect(rejectionReason(badValue)).toBe('door orientation is unknown');
  });

  it('vault doors share the orientation machinery', () => {
    const world = junctionWorld();
    expect(accepted(applyCommand(world, vaultDoor(7, 5, 'horizontal')))).toBe(true);
    expect(tileAt(world, 7, 5).structure).toBe('vault-door');
    expect(tileAt(world, 7, 5).doorOrientation).toBe('horizontal');
    const restored = deserialise(serialise(world));
    expect(tileAt(restored, 7, 5).doorOrientation).toBe('horizontal');
  });

  it('demolition drops the orientation with the door', () => {
    const world = junctionWorld();
    applyCommand(world, door(7, 5, 'horizontal'));
    expect(tileAt(world, 7, 5).doorOrientation).toBe('horizontal');
    const events = applyCommand(world, { type: 'build.demolish', x: 7, y: 5, width: 1, height: 1 });
    expect(accepted(events)).toBe(true);
    expect(tileAt(world, 7, 5).structure).toBe('none');
    expect('doorOrientation' in tileAt(world, 7, 5)).toBe(false);
    const restored = deserialise(serialise(world));
    expect(serialise(restored)).toBe(serialise(world));
  });

  it('serialization rejects orientation on non-door tiles', () => {
    const world = junctionWorld();
    applyCommand(world, door(7, 5, 'horizontal'));
    const text = serialise(world);
    const parsed = JSON.parse(text) as {
      world: { branches: { grid: { tiles: Record<string, unknown>[] } }[] };
    };
    const width = world.branches[0].grid.width;
    parsed.world.branches[0]!.grid.tiles[5 * width + 6]!['doorOrientation'] = 'vertical';
    expect(() => deserialise(JSON.stringify(parsed))).toThrow();
  });
});
