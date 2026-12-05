import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createPrngState,
  createWorld,
  deserialise,
  getUsableCounters,
  getUsableLoanDesks,
  loanDeskStatus,
  nextPrng,
  serialise,
  step,
  tellerCounterStatus,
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

function buildSmallOffice(world: World): void {
  send(world, { type: 'build.foundation', x: 11, y: 1, width: 7, height: 6 });
  send(world, { type: 'build.door', x: 12, y: 6 });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 14, y: 4, roomType: 'office' });
}

function buildWideOffice(world: World): void {
  send(world, { type: 'build.foundation', x: 11, y: 1, width: 9, height: 7 });
  send(world, { type: 'build.door', x: 12, y: 7 });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 12, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 14, y: 4, roomType: 'office' });
}

function buildOpeningBasics(world: World): void {
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 3, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 3 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'staff.hire', role: 'teller' });
}

describe('M4b fix2: one seat, one workstation', () => {
  it('gives a shared front chair to the desk placed first only', () => {
    const world = createWorld({ seed: 7, startingCash: 30_000_000 });
    buildOpeningBasics(world);
    buildSmallOffice(world);
    send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'west' });
    send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 3, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 12, y: 3, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 3, facing: 'north' });
    const desks = getUsableLoanDesks(world.branches[0]);
    expect(desks).toHaveLength(1);
    expect(desks[0]?.desk.x).toBe(13);
    const blocked = world.branches[0].items.find((item) => item.type === 'desk' && item.x === 15);
    expect(blocked).toBeDefined();
    if (blocked !== undefined) {
      const status = loanDeskStatus(world.branches[0], blocked);
      expect(status.usable).toBe(false);
      expect(status.reasons).toContain('its chair is already in use');
    }
  });

  it('gives a shared teller chair to the counter placed first only', () => {
    const world = createWorld({ seed: 7, startingCash: 30_000_000 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
    send(world, { type: 'build.door', x: 4, y: 7 });
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 5, y: 4, facing: 'west' });
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 4, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 4, facing: 'north' });
    send(world, { type: 'room.assign', x: 4, y: 3, roomType: 'banking-hall' });
    const counters = getUsableCounters(world.branches[0]);
    expect(counters).toHaveLength(1);
    expect(counters[0]?.counter.id).toBe('item-1');
    const blocked = world.branches[0].items.find(
      (item) => item.type === 'teller-counter' && item.id !== 'item-1',
    );
    expect(blocked).toBeDefined();
    if (blocked !== undefined) {
      const status = tellerCounterStatus(world.branches[0], blocked);
      expect(status.usable).toBe(false);
      expect(status.reasons).toContain('its chair is already in use');
    }
  });

  it('claims waiting-line floor tiles in placement order', () => {
    // Inverted-geometry collision: west-facing desk A's line runs east along row 3
    // from its rear chair at 14,3; south-facing desk B's line runs north from its
    // rear chair at 15,4 — straight into the same tile 15,3. A was placed first and
    // keeps it; B's line truncates before the claimed tile.
    const world = createWorld({ seed: 7, startingCash: 30_000_000 });
    buildWideOffice(world);
    send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'west' });
    send(world, { type: 'item.place', itemType: 'chair', x: 12, y: 3, facing: 'west' });
    send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 3, facing: 'west' });
    send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 5, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 6, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'south' });
    const desks = getUsableLoanDesks(world.branches[0]);
    expect(desks).toHaveLength(2);
    const deskA = desks.find(({ desk }) => desk.x === 13);
    const deskB = desks.find(({ desk }) => desk.x === 15);
    expect(deskA?.places).toContainEqual({ x: 15, y: 3 });
    expect(deskB?.places).toEqual([{ x: 15, y: 4 }]);
    const allTiles = desks.flatMap(({ places }) => places.map((place) => `${place.x},${place.y}`));
    expect(new Set(allTiles).size).toBe(allTiles.length);
  });
});

describe('M4b fix2: saving after any command', () => {
  function interviewWorld(): World {
    const world = createWorld({ seed: 7, startingCash: 30_000_000 });
    buildOpeningBasics(world);
    buildSmallOffice(world);
    send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 2, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'south' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'branch.open' });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    send(world, { type: 'savings.set-account-limit', limit: 0 });
    let interviewing = null;
    for (let tick = 0; tick < 1440 * 3 && interviewing === null; tick += 1) {
      step(world);
      interviewing =
        world.branches[0].customers.find(
          (customer) => customer.visitType === 'loan' && customer.status === 'being-served',
        ) ?? null;
    }
    expect(interviewing).not.toBeNull();
    return world;
  }

  it('loads a save made straight after firing the interviewing officer', () => {
    const world = interviewWorld();
    const interviewing = world.branches[0].customers.find(
      (customer) => customer.visitType === 'loan' && customer.status === 'being-served',
    );
    const officer = world.branches[0].staff.find(
      (staff) => staff.counterId === interviewing?.counterId,
    );
    expect(officer).toBeDefined();
    if (officer === undefined) return;
    send(world, { type: 'staff.fire', staffId: officer.id });
    expect(() => deserialise(serialise(world))).not.toThrow();
  });

  it('loads a save made straight after removing the interview desk', () => {
    const world = interviewWorld();
    const interviewing = world.branches[0].customers.find(
      (customer) => customer.visitType === 'loan' && customer.status === 'being-served',
    );
    const desk = world.branches[0].items.find((item) => item.id === interviewing?.counterId);
    expect(desk).toBeDefined();
    if (desk === undefined) return;
    send(world, { type: 'asset.sell', x: desk.x, y: desk.y });
    expect(() => deserialise(serialise(world))).not.toThrow();
  });

  it('still rejects a queuing applicant saved on a foreign chair', () => {
    const world = interviewWorld();
    const interviewing = world.branches[0].customers.find(
      (customer) => customer.visitType === 'loan' && customer.status === 'being-served',
    );
    expect(interviewing).toBeDefined();
    if (interviewing === undefined) return;
    const parsed = JSON.parse(serialise(world)) as {
      world: { branches: [{ customers: Array<Record<string, unknown>> }] };
    };
    const saved = parsed.world.branches[0].customers.find(
      (customer) => customer['id'] === interviewing.id,
    );
    expect(saved).toBeDefined();
    if (saved === undefined) return;
    // The foreign chair is the officer's front chair of the applicant's own
    // desk — never a valid applicant position, whichever desk they belong to.
    // (The fixture desks face south, so the officer chair is one row below.)
    const ownDesk = world.branches[0].items.find((item) => item.id === interviewing.counterId);
    expect(ownDesk).toBeDefined();
    if (ownDesk === undefined) return;
    saved['status'] = 'queuing';
    saved['x'] = ownDesk.x;
    saved['y'] = ownDesk.y + 1;
    expect(() => deserialise(JSON.stringify(parsed))).toThrow(/outside allowed customer floor/);
    saved['status'] = 'walking-in';
    expect(() => deserialise(JSON.stringify(parsed))).not.toThrow();
  });
});

describe('M4b fix2: random collisions across seeds', () => {
  function collisionWorld(): World {
    const world = createWorld({ seed: 3, startingCash: 30_000_000 });
    buildOpeningBasics(world);
    buildWideOffice(world);
    // Desks close together so chairs and lines collide:
    // A east-facing shares its would-be front chair 14,3 with B west-facing;
    // C north-facing at 15,5 has a line crossing A's line.
    send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 12, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'desk', x: 16, y: 3, facing: 'west' });
    send(world, { type: 'item.place', itemType: 'chair', x: 17, y: 3, facing: 'west' });
    send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 5, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 6, facing: 'north' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'branch.open' });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    send(world, { type: 'savings.set-account-limit', limit: 0 });
    return world;
  }

  for (const seed of [11, 23, 37, 42, 58]) {
    it(
      `keeps seat and save invariants with colliding desks (seed ${seed})`,
      { timeout: 120000 },
      () => {
        const world = collisionWorld();
        const random = createPrngState(seed);
        const interior: Array<[number, number]> = [];
        for (let x = 12; x <= 18; x += 1) for (let y = 2; y <= 6; y += 1) interior.push([x, y]);
        const days = 2;
        let maxInterviewedInADay = 0;

        const checkInvariants = () => {
          const seatedStaff = world.branches[0].staff.filter(
            (staff) => staff.status === 'at-counter' && staff.x >= 0,
          );
          const settled = world.branches[0].customers.filter(
            (customer) =>
              customer.x >= 0 &&
              (customer.status === 'queuing' || customer.status === 'being-served'),
          );
          const tiles = [
            ...seatedStaff.map((staff) => `${staff.x},${staff.y}`),
            ...settled.map((customer) => `${customer.x},${customer.y}`),
          ];
          expect(new Set(tiles).size).toBe(tiles.length);
        };
        const checkSaveLoads = () => {
          deserialise(serialise(world));
        };

        for (let tick = 0; tick < 1440 * days; tick += 1) {
          // Day 1 runs without mutations so interviews provably happen; random
          // removals, placements and firing then stress the invariants on day 2.
          if (tick >= 1440 && nextPrng(random) < 0.01) {
            const choice = nextPrng(random);
            if (choice < 0.4) {
              const [x, y] = interior[Math.floor(nextPrng(random) * interior.length)] ?? [12, 2];
              applyCommand(world, { type: 'asset.sell', x, y });
            } else if (choice < 0.7) {
              const [x, y] = interior[Math.floor(nextPrng(random) * interior.length)] ?? [12, 2];
              const itemType = nextPrng(random) < 0.5 ? 'chair' : 'desk';
              applyCommand(world, { type: 'item.place', itemType, x, y, facing: 'north' });
            } else {
              const officers = world.branches[0].staff.filter((staff) => !staff.fired);
              const victim = officers[Math.floor(nextPrng(random) * Math.max(1, officers.length))];
              if (victim !== undefined && nextPrng(random) < 0.5) {
                applyCommand(world, { type: 'staff.fire', staffId: victim.id });
              } else {
                applyCommand(world, { type: 'staff.hire', role: 'loan-officer' });
              }
            }
            checkInvariants();
            checkSaveLoads();
          }
          step(world);
          maxInterviewedInADay = Math.max(maxInterviewedInADay, world.loanFiguresToday.interviewed);
          checkInvariants();
          // Saves are validated every few ticks rather than every tick (suite
          // cost), but still after every command above.
          if (tick % 10 === 0) checkSaveLoads();
        }
        checkSaveLoads();
        expect(maxInterviewedInADay).toBeGreaterThan(0);
      },
    );
  }
});
