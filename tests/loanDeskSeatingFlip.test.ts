import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  getUsableLoanDesks,
  step,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

const OFFSETS = {
  north: { x: 0, y: -1 },
  south: { x: 0, y: 1 },
  east: { x: 1, y: 0 },
  west: { x: -1, y: 0 },
} as const;

/**
 * A 7x7 office (interior 2..6 both axes) with a single desk anchored at 4,4 in
 * the given facing, chairs exactly front and rear of the anchor, and a door in
 * the south wall. The line beyond the rear chair always has exactly one free
 * floor tile before a wall in every direction.
 */
function buildOffice(facing: keyof typeof OFFSETS): World {
  const world = createWorld({ seed: 7, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.door', x: 2, y: 7 });
  send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing });
  const direction = OFFSETS[facing];
  send(world, {
    type: 'item.place',
    itemType: 'chair',
    x: 4 + direction.x,
    y: 4 + direction.y,
    facing,
  });
  send(world, {
    type: 'item.place',
    itemType: 'chair',
    x: 4 - direction.x,
    y: 4 - direction.y,
    facing,
  });
  // A filing cabinet is required for office validity; 6,2 is off every facing's line axis.
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 6, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'office' });
  return world;
}

describe('loan desk seating flip: rotation symmetry', () => {
  for (const facing of ['north', 'south', 'east', 'west'] as const) {
    it(`facing ${facing}: officer on the facing side, applicants behind, line inverted`, () => {
      const world = buildOffice(facing);
      const direction = OFFSETS[facing];
      const front = { x: 4 + direction.x, y: 4 + direction.y };
      const rear = { x: 4 - direction.x, y: 4 - direction.y };
      const beyond = { x: rear.x - direction.x, y: rear.y - direction.y };
      const desks = getUsableLoanDesks(world.branches[0]);
      expect(desks).toHaveLength(1);
      const desk = desks[0];
      // The officer's chair is the front chair — the tile the desk faces toward.
      expect({ x: desk?.chair.x, y: desk?.chair.y }).toEqual(front);
      // The applicant chair is the rear chair, behind the desk.
      expect({ x: desk?.applicantChair.x, y: desk?.applicantChair.y }).toEqual(rear);
      // The waiting line starts at the rear chair and continues opposite the facing.
      expect(desk?.places).toEqual([rear, beyond]);
    });
  }
});

describe('loan desk seating flip: end-to-end positions', () => {
  it('officer seats deeper in the office than the applicants they serve', () => {
    // North-facing desk: the officer sits north of the desk (front), applicants
    // are interviewed south of it (rear) — deeper versus entrance side inverted
    // against the pre-flip arrangement, pinned by relative ordering rather than
    // absolute tiles.
    const world = buildOffice('north');
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    while (world.tick < 200) step(world);
    const officer = world.branches[0].staff[0];
    expect(officer?.status).toBe('at-counter');
    const desk = world.branches[0].items.find((item) => item.type === 'desk');
    expect(desk).toBeDefined();
    if (desk === undefined) return;
    // Officer on the facing (north) side of the desk anchor; applicant place beyond it.
    expect(officer?.y).toBeLessThan(desk.y);
    const usable = getUsableLoanDesks(world.branches[0])[0];
    expect(usable?.places[0]?.y).toBeGreaterThan(desk.y);
    expect(officer?.x).toBe(usable?.places[0]?.x);
  });
});
