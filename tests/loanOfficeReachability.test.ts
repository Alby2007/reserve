import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  getUsableLoanDesks,
  loanDeskStatus,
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

/**
 * The owner's corridor scenario on High Street: the only route from the plot
 * entrance to the loan office passes through an enclosed corridor with no
 * public zoning. Doors make the corridor its own enclosed area, so public
 * circulation cannot cross it — staff can, because staff access is not
 * circulation-restricted.
 *
 * Layout: hall at the south (its own building), a 3-wide corridor strip, then
 * the office — each separated by doors.
 */
function createCorridorWorld(): World {
  const world = createWorld({ seed: 5, plotId: 'high-street' });
  // One building, two chambers: the west chamber is the entrance corridor,
  // the east chamber is the office. An interior dividing wall with a single
  // door makes the corridor the only route in — there is no outdoor bypass.
  // Doors are closed structures for enclosure, so the corridor is its own
  // enclosed area; left unzoned it is staff-only circulation.
  send(world, { type: 'build.foundation', x: 8, y: 1, width: 12, height: 6 });
  send(world, { type: 'build.door', x: 8, y: 3 });
  send(world, { type: 'build.wall', from: { x: 12, y: 2 }, to: { x: 12, y: 5 } });
  send(world, { type: 'build.door', x: 12, y: 3 });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 15, y: 3, roomType: 'office' });
  return world;
}

function corridorOfficeDesk(world: World) {
  const branch = world.branches[0];
  const desk = branch.items.find((item) => item.type === 'desk');
  if (desk === undefined) throw new Error('fixture has no desk');
  return { branch, desk };
}

/**
 * Extends the corridor world into a fully open bank: banking hall, vault,
 * staff, opening and loan services — so loan applicants actually generate.
 */
function createOpenCorridorWorld(): World {
  const world = createCorridorWorld();
  send(world, { type: 'build.foundation', x: 1, y: 8, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 8, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 3, y: 14 });
  send(world, { type: 'build.vault-door', x: 7, y: 10 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 10, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 10, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 10, facing: 'north' });
  send(world, { type: 'room.assign', x: 3, y: 10, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 9, y: 10, roomType: 'vault' });
  send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'staff.hire', role: 'loan-officer' });
  send(world, { type: 'branch.open' });
  send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
  return world;
}

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

describe('loan office reachability feedback', () => {
  it('counts route-failed applicants as turned away instead of stranding them silently', () => {
    const world = createOpenCorridorWorld();
    stepToTick(world, 1440);
    const figures = world.loanFiguresToday;
    // No usable desk means applicants are honestly refused at spawn and
    // accounted — the pre-fix behavior left them stranded off-plot burning
    // patience, invisible in every figure.
    expect(figures.turnedAway + world.loanFiguresYesterday.turnedAway).toBeGreaterThan(0);
    expect(figures.interviewed + world.loanFiguresYesterday.interviewed).toBe(0);
    // And nobody is stuck walking-in with an empty path off the plot edge.
    const stranded = world.branches[0].customers.filter(
      (customer) =>
        customer.visitType === 'loan' &&
        customer.status === 'walking-in' &&
        customer.path.length === 0,
    );
    expect(stranded).toHaveLength(0);
  });

  it('applicants arrive once the corridor is zoned as public circulation', () => {
    const world = createOpenCorridorWorld();
    send(world, { type: 'room.assign', x: 10, y: 3, roomType: 'banking-hall' });
    stepToTick(world, 1440);
    const arrived = world.loanFiguresToday.arrived + world.loanFiguresYesterday.arrived;
    expect(arrived).toBeGreaterThan(0);
  });

  it('reports the desk unusable when applicants must cross unzoned enclosed corridor', () => {
    const world = createCorridorWorld();
    const { branch, desk } = corridorOfficeDesk(world);
    // Staff can physically reach everything; the public cannot. The desk must
    // not report usable — before the fix, the High Street waiver reported it
    // usable regardless of interior circulation.
    expect(getUsableLoanDesks(branch).some((candidate) => candidate.desk.id === desk.id)).toBe(
      false,
    );
    const status = loanDeskStatus(branch, desk);
    expect(status.usable).toBe(false);
    expect(status.reasons.join(' ')).toMatch(/public circulation|zone/i);
  });

  it('seats the loan officer anyway — staff access is not circulation-restricted', () => {
    const world = createCorridorWorld();
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    for (
      let index = 0;
      index < 200 && world.branches[0].staff.every((s) => s.counterId === null);
      index += 1
    )
      step(world);
    const officer = world.branches[0].staff.find((s) => s.role === 'loan-officer');
    expect(officer?.counterId).not.toBeNull();
  });

  it('clears the signal once the corridor is zoned as public circulation', () => {
    const world = createCorridorWorld();
    const { branch, desk } = corridorOfficeDesk(world);
    expect(loanDeskStatus(branch, desk).usable).toBe(false);
    send(world, { type: 'room.assign', x: 10, y: 3, roomType: 'banking-hall' });
    expect(loanDeskStatus(branch, desk).usable).toBe(true);
    expect(getUsableLoanDesks(branch).some((candidate) => candidate.desk.id === desk.id)).toBe(
      true,
    );
  });
});
