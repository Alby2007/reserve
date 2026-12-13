/**
 * The filing-cabinet warning: header thresholds, the player-limit exclusion
 * and the non-pausing card's open/dismiss/re-open lifecycle. The pure
 * display functions take exact figures; the controller tests drive the real
 * frame-derivation through the internals pattern; one test fills a cabinet
 * by genuine play so the red warning is proven against the game itself.
 */
import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  getAccountCapacity,
  serialise,
  step,
  type World,
} from '@reserve/sim';
import {
  filingCabinetsFull,
  filingFullCardModel,
  filingHeaderWarning,
} from '../packages/game/src/filingDisplay';
import { paceBankCommands } from '../scripts/paceBank.ts';

const input = (
  accountsOpen: number,
  cabinetCapacity: number,
  playerLimit: number | null = null,
) => ({
  accountsOpen,
  cabinetCapacity,
  playerLimit,
});

describe('filingHeaderWarning', () => {
  it('is silent below 90%, amber at exactly 90% and above, red only at full', () => {
    // 100-account cabinet: 89 is below, 90 is exactly the boundary.
    expect(filingHeaderWarning(input(89, 100))).toBeNull();
    const at90 = filingHeaderWarning(input(90, 100));
    expect(at90).not.toBeNull();
    expect(at90?.tone).toBe('amber');
    expect(at90?.text).toBe('Filing 90/100');
    // Still amber one short of full, red at capacity exactly.
    expect(filingHeaderWarning(input(99, 100))?.tone).toBe('amber');
    const full = filingHeaderWarning(input(100, 100));
    expect(full?.tone).toBe('red');
    expect(full?.text).toBe('Filing full: turning new customers away');
    // Over-full (a sold cabinet) is still red, not silent.
    expect(filingHeaderWarning(input(104, 100))?.tone).toBe('red');
  });

  it('uses the bank-wide cabinet capacity, here four cabinets', () => {
    expect(filingHeaderWarning(input(359, 400))).toBeNull();
    // 360/400 is exactly 90% — the playtest's 362/400 was amber.
    expect(filingHeaderWarning(input(360, 400))?.text).toBe('Filing 360/400');
    expect(filingHeaderWarning(input(362, 400))?.text).toBe('Filing 362/400');
    expect(filingHeaderWarning(input(400, 400))?.tone).toBe('red');
  });

  it('goes quiet the moment a cabinet is added', () => {
    expect(filingHeaderWarning(input(95, 100))?.tone).toBe('amber');
    expect(filingHeaderWarning(input(95, 200))).toBeNull();
    expect(filingHeaderWarning(input(100, 200))).toBeNull();
  });

  it('never warns when the player chose a lower limit of their own', () => {
    // Cabinets hold 100 but the player capped accounts at 50 in Services:
    // reaching their own number is their choice, not a surprise.
    expect(filingHeaderWarning(input(50, 100, 50))).toBeNull();
    expect(filingHeaderWarning(input(95, 100, 50))).toBeNull();
    expect(filingCabinetsFull(input(100, 100, 50))).toBe(false);
    // A limit set above the cabinets does not shield them: the cabinets are
    // still the binding constraint.
    expect(filingHeaderWarning(input(95, 100, 5000))?.tone).toBe('amber');
  });

  it('says nothing when there are no cabinets at all', () => {
    // Zero cabinets is missing infrastructure the Bank panel already reports
    // in its own words — there is nothing to fill gradually.
    expect(filingHeaderWarning(input(0, 0))).toBeNull();
  });
});

describe('filingFullCardModel', () => {
  it('uses the real capacity, cabinet size and price', () => {
    const card = filingFullCardModel(input(100, 100));
    expect(card.title).toContain('filing cabinets are full');
    const text = card.paragraphs.join('\n');
    expect(text).toContain('100');
    expect(text).toContain('turned away');
    expect(text).toContain('valid office');
    // Real figures, not hard-coded: a cabinet holds 100 and costs £400.
    expect(text).toContain('£400.00');
  });
});

describe('the filing-full card in the controller', () => {
  interface ControllerInternals {
    world: World;
    snapshot: unknown;
    createSnapshot: () => unknown;
    noteFilingTransition: () => void;
  }
  const internalsOf = async () => {
    const { GameController } = await import('../packages/game/src/gameController');
    const controller = new GameController(11, 'edge-of-town', true);
    return {
      controller,
      internals: controller as unknown as ControllerInternals,
    };
  };

  const setAccounts = (internals: ControllerInternals, count: number): void => {
    while (internals.world.savingsAccounts.length < count) {
      fixtureAccount(internals.world, internals.world.savingsAccounts.length);
    }
    if (internals.world.savingsAccounts.length > count) {
      internals.world.savingsAccounts.length = count;
    }
  };

  it('opens on the space-to-full edge, not again while full, and again after refilling', async () => {
    const { controller, internals } = await internalsOf();
    buildPaceBankWithOneCabinet(internals.world);
    // One genuine account to clone so the fixture records stay shaped right.
    seedOneAccount(internals.world);
    const capacity = getAccountCapacity(internals.world);
    expect(capacity).toBe(100);

    const transition = () => {
      internals.noteFilingTransition();
      return controller.getSnapshot().filingFullOpen;
    };
    // Below capacity: no card.
    setAccounts(internals, capacity - 1);
    expect(transition()).toBe(false);
    // The edge into full: the card opens.
    setAccounts(internals, capacity);
    expect(transition()).toBe(true);
    // Dismissing quietens it, and staying full does not reopen it.
    controller.dismissFilingFull();
    expect(controller.getSnapshot().filingFullOpen).toBe(false);
    expect(transition()).toBe(false);
    expect(transition()).toBe(false);
    // Space added by a real second cabinet: the card closes and stays shut.
    const placed = applyCommand(internals.world, {
      type: 'item.place',
      itemType: 'filing-cabinet',
      x: 18,
      y: 3,
      facing: 'north',
      branchId: 'branch-1',
    });
    expect(placed.some((event) => event.type === 'command.rejected')).toBe(false);
    expect(getAccountCapacity(internals.world)).toBe(200);
    expect(transition()).toBe(false);
    // Fill the new space too: the card opens again.
    setAccounts(internals, 200);
    expect(transition()).toBe(true);
  });

  it('never touches the speed or pause state when it opens', async () => {
    const { controller, internals } = await internalsOf();
    buildPaceBankWithOneCabinet(internals.world);
    seedOneAccount(internals.world);
    controller.setSpeed(2);
    internals.snapshot = internals.createSnapshot();
    expect(controller.getSnapshot().speed).toBe(2);
    setAccounts(internals, 100);
    internals.noteFilingTransition();
    const snapshot = controller.getSnapshot();
    expect(snapshot.filingFullOpen).toBe(true);
    expect(snapshot.speed).toBe(2);
  });

  it('shows once when a save is loaded already full', async () => {
    const { GameController } = await import('../packages/game/src/gameController');
    const first = new GameController(11, 'edge-of-town', true);
    const internals = first as unknown as ControllerInternals;
    buildPaceBankWithOneCabinet(internals.world);
    seedOneAccount(internals.world);
    setAccounts(internals, 100);
    const saveFile = {
      reserveSave: 1,
      meta: {
        name: 'full-save',
        kind: 'manual',
        savedAt: '2026-12-13T00:00:00.000Z',
        saveVersion: 47,
        townName: 'Ashcombe',
        plotName: 'Edge of town',
        day: 2,
        minuteOfDay: 600,
        netWorthPence: 0,
        resumeSpeed: 1,
      },
      config: { seed: 11, plotId: 'edge-of-town', regulatorEnabled: true },
      commandLog: [],
      state: JSON.parse(serialise(internals.world)) as Record<string, unknown>,
    };
    const loaded = GameController.fromSave(saveFile as never);
    const loadedInternals = loaded as unknown as ControllerInternals;
    // The first frame after loading fires the edge — loading starts paused,
    // and the card appears without the game ever unpausing.
    loadedInternals.noteFilingTransition();
    expect(loaded.getSnapshot().filingFullOpen).toBe(true);
    // Once means once: dismissing then re-deriving does not bring it back.
    loaded.dismissFilingFull();
    loadedInternals.noteFilingTransition();
    expect(loaded.getSnapshot().filingFullOpen).toBe(false);
  });
});

describe('filling the cabinets by playing', () => {
  it('turns a joiner away at the moment the warning says full', () => {
    const world = createWorld({ seed: 7, plotId: 'high-street' });
    buildPaceBankWithOneCabinet(world);
    expect(getAccountCapacity(world)).toBe(100);
    for (const command of [
      { type: 'service.set', service: 'current', enabled: true },
      { type: 'cash.order', amount: 3_000_000, branchId: 'branch-1' },
    ] as const) {
      const events = applyCommand(world, command);
      if (events.some((event) => event.type === 'command.rejected')) {
        throw new Error('fixture service command rejected');
      }
    }

    // Play forward, watching the warning as the cabinets fill.
    let sawAmber = false;
    let amberText: string | null = null;
    const status = () => ({
      accountsOpen: world.savingsAccounts.length,
      cabinetCapacity: 100,
      playerLimit: world.savingsAccountLimit,
    });
    const deadline = world.tick + 60 * 1440;
    while (world.savingsAccounts.length < 100 && world.tick < deadline) {
      step(world);
      const warning = filingHeaderWarning(status());
      if (warning?.tone === 'amber' && !sawAmber) {
        sawAmber = true;
        amberText = warning.text;
      }
    }
    // Anti-vacuity: the bank really did fill by playing, passing through the
    // amber days first — the count appeared before the cabinets were full.
    expect(sawAmber).toBe(true);
    expect(amberText).toMatch(/^Filing 9\d\/100$/);
    expect(world.savingsAccounts.length).toBe(100);

    // At capacity the warning is red and says so.
    const red = filingHeaderWarning(status());
    expect(red?.tone).toBe('red');
    expect(red?.text).toContain('turning new customers away');

    // And it is not a bluff: with the cabinets full a joiner really is
    // turned away, while not one more account opens beyond capacity.
    const lostBefore = world.customerFiguresToday.accountsLost;
    let turnedAway = false;
    const turnDeadline = world.tick + 10 * 1440;
    while (!turnedAway && world.tick < turnDeadline) {
      step(world);
      turnedAway = world.customerFiguresToday.accountsLost > lostBefore;
    }
    expect(turnedAway).toBe(true);
    expect(world.savingsAccounts.length).toBeLessThanOrEqual(100);
  });
});

/** A bank fixture with exactly one filing cabinet: capacity 100, fillable in days. */
function buildPaceBankWithOneCabinet(world: World): void {
  const commands = paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true });
  let cabinetsKept = 0;
  for (const command of commands) {
    if (command.type === 'item.place' && command.itemType === 'filing-cabinet') {
      cabinetsKept += 1;
      if (cabinetsKept > 1) continue;
    }
    const events = applyCommand(world, command);
    if (events.some((event) => event.type === 'command.rejected')) {
      throw new Error(`fixture command rejected: ${command.type}`);
    }
  }
}

/**
 * One honestly shaped account record, written directly because joiner
 * traffic takes days the controller tests do not have — the organic path is
 * what the playing test above proves. The balance is zero on purpose: the
 * save validation proves deposits equal the ledger's own total, so a
 * fixture balance would be counterfeit money the ledger never recorded.
 * Ids start high so they can never collide with organic account numbering,
 * and the world's own counter is moved past them, exactly as the loan
 * fixtures learned to.
 */
const FIXTURE_ACCOUNT_FIRST = 9001;

function fixtureAccount(world: World, serial: number): void {
  const person = world.borrowers[0]?.person;
  if (person === undefined) throw new Error('fixture needs a person to hold the account');
  world.savingsAccounts.push({
    id: `account-${FIXTURE_ACCOUNT_FIRST + serial}`,
    product: 'savings',
    openedDay: 1,
    person: structuredClone(person),
    mood: 100,
    balance: 0 as never,
    interestRemainder: 0,
    leaving: false,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
  } as never);
  world.nextSavingsAccountNumber = Math.max(
    world.nextSavingsAccountNumber,
    FIXTURE_ACCOUNT_FIRST + serial + 1,
  );
}

function seedOneAccount(world: World): void {
  if (world.savingsAccounts.length > 0) return;
  fixtureAccount(world, 0);
}
