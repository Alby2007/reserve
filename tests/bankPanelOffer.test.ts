/**
 * The Bank panel during a Castlegate offer: the rate line compares with the
 * offer and names it, the push line can name the offer as what is pushing
 * savers away, and the leavers' price figure — never the joiners' — drives
 * both. Model tests pin exact wording; the real-game test forces an offer
 * through the measurement hook and reads the panel from the same world the
 * leavers are deciding in.
 */
import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  depositMovementTotals,
  forceRivalOffer,
  leaverPricePart,
  postTransaction,
  productPricePart,
  step,
  toMoney,
  worldTimeAtTick,
  type World,
} from '@reserve/sim';
import {
  depositMovementInput,
  depositMovementView,
  type DepositMovementInput,
} from '../packages/game/src/bankPanelModel';
import { buildOperatingBranch } from './helpers/m5Branches.js';
import { allocateResidentOwner } from './helpers/residents.js';

/** The playtest shape: both normal rates level, the offer a point above. */
const playtestInput = (overrides: Partial<DepositMovementInput> = {}): DepositMovementInput => ({
  savingsOpened: 2,
  savingsClosed: 29,
  currentOpened: 1,
  currentClosed: 0,
  paidInPence: 100_000,
  withdrawnPence: 400_000,
  closedPence: 3_886_100,
  playerRateBps: 225,
  rivalRateBps: 225,
  rivalOffer: { rateBps: 325, endDay: 73 },
  unhappyShare: 0.02,
  trust: 80,
  leaverPriceFactor: 0.6,
  serviceFactor: 1.05,
  trustFactor: 1.05,
  ...overrides,
});

describe('the rate line during an offer', () => {
  it('names the offer and warns when your rate is below it — the playtest case', () => {
    const view = depositMovementView(playtestInput());
    expect(view.rateLine).toBe(
      'Castlegate is offering 3.25% to new savers until 14/03/26. Your 2.25% is below it, so your savers may leave for it.',
    );
  });

  it('names the offer without the warning when your rate is level with it', () => {
    // Inside the same tenth-of-a-point band the ordinary comparison uses.
    const view = depositMovementView(playtestInput({ playerRateBps: 320 }));
    expect(view.rateLine).toBe(
      'Castlegate is offering 3.25% to new savers until 14/03/26. Your 3.20% is level with it.',
    );
    expect(view.rateLine).not.toContain('may leave');
  });

  it('names the offer without the warning when your rate is above it', () => {
    const view = depositMovementView(playtestInput({ playerRateBps: 350 }));
    expect(view.rateLine).toBe(
      'Castlegate is offering 3.25% to new savers until 14/03/26. Your 3.50% is above it.',
    );
    expect(view.rateLine).not.toContain('may leave');
  });

  it('reads exactly as it always did when no offer runs', () => {
    const view = depositMovementView(playtestInput({ rivalOffer: null }));
    expect(view.rateLine).toBe("Your savings rate is level with Castlegate's.");
    const below = depositMovementView(playtestInput({ rivalOffer: null, playerRateBps: 200 }));
    expect(below.rateLine).toBe("Your savings rate is below Castlegate's.");
  });
});

describe('the push line during an offer', () => {
  it('names the offer when your rate is below it and price is the push', () => {
    const view = depositMovementView(playtestInput());
    expect(view.pushLine).toBe("Most leavers are reacting to Castlegate's offer.");
  });

  it('never names the offer as the push when your rate is at or above it', () => {
    // Deliberately extreme: even if the price gap is somehow the worst push
    // in the input, a rate level with or above the offer cannot have savers
    // leaving for it — the wording must not claim they are.
    for (const playerRateBps of [325, 400]) {
      const view = depositMovementView(playtestInput({ playerRateBps }));
      expect(view.pushLine).toBe('Most leavers are reacting to your rate.');
      expect(view.pushLine).not.toContain('offer');
    }
  });

  it('says your rate, never the offer, when no offer runs', () => {
    const view = depositMovementView(playtestInput({ rivalOffer: null }));
    expect(view.pushLine).toBe('Most leavers are reacting to your rate.');
  });

  it('still names service when service is the bigger push, offer or no offer', () => {
    const view = depositMovementView(playtestInput({ leaverPriceFactor: 0.9, serviceFactor: 0.5 }));
    expect(view.pushLine).toBe('Most leavers are reacting to service.');
    expect(view.pushLine).not.toContain('offer');
  });
});

describe('in a real game with a forced offer', () => {
  interface ControllerInternals {
    world: World;
    createSnapshot: () => Parameters<typeof depositMovementInput>[0];
  }

  const seedSavers = (world: World, count: number): void => {
    for (let index = 0; index < count; index += 1) {
      // Ledger-consistent fixture: the deposit liability and the cash move
      // together or serialization rightly rejects the world.
      postTransaction(world.ledger, world.tick, 'Test deposit', [
        { accountId: 'cash-branch-1', amount: toMoney(100_000) },
        { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-100_000) },
      ]);
      const owner1 = allocateResidentOwner(world);
      world.savingsAccounts.push({
        id: `fixture-saver-${index}`,
        product: 'savings',
        openedDay: 1,
        residentId: owner1.id,
        person: { ...owner1.person },
        mood: 70,
        balance: toMoney(100_000),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
    }
  };

  const stepDays = (world: World, days: number): void => {
    const targetDay = worldTimeAtTick(world.tick).day + days;
    while (worldTimeAtTick(world.tick).day < targetDay) step(world);
  };

  it('reads the panel from the same figures the leavers decide on, then reverts', async () => {
    const { GameController } = await import('../packages/game/src/gameController');
    const controller = new GameController(5, 'edge-of-town', true);
    const internals = controller as unknown as ControllerInternals;
    buildOperatingBranch(internals.world, 'branch-1');
    seedSavers(internals.world, 30);
    const world = internals.world;

    // Both normal rates level at 2.00%: the joiner and leaver figures agree.
    expect(world.savingsRateBps).toBe(world.town.rivalSavingsRateBps);
    const joinerBefore = productPricePart(world, 'savings');
    expect(leaverPricePart(world, 'savings', 'ordinary')).toBe(joinerBefore);

    // Force the offer through the measurement hook — the same machinery the
    // nightly scheduler uses — a point above the normal rate.
    const today = worldTimeAtTick(world.tick).day;
    forceRivalOffer(world.town.rival, today, world.town.rivalSavingsRateBps);
    const offer = world.town.rival.offer;
    expect(offer).not.toBeNull();
    expect(offer!.rateBps).toBe(world.town.rivalSavingsRateBps + 100);

    // The joiners' figure does not move: the offer is not for Castlegate's
    // own customers, so joining is still judged against the normal rate.
    expect(productPricePart(world, 'savings')).toBe(joinerBefore);
    // The leavers' figure does: the panel must read the pushed-down figure.
    const leaverNow = leaverPricePart(world, 'savings', 'ordinary');
    expect(leaverNow).toBeLessThan(joinerBefore);

    // The controller snapshot carries exactly the figure the game works out
    // for a leaver — the panel reads the same world the leavers decide in.
    const snapshot = internals.createSnapshot();
    expect(snapshot.depositMovement.leaverPriceFactor).toBe(leaverNow);
    expect(snapshot.rivalOffer).toEqual({ rateBps: offer!.rateBps, endDay: offer!.endDay });

    // The panel the player sees: the offer named, your rate below it.
    const view = depositMovementView(depositMovementInput(snapshot));
    expect(view.rateLine).toBe(
      `Castlegate is offering 3.00% to new savers until 15/01/26. Your 2.00% is below it, so your savers may leave for it.`,
    );

    // Real savers close over the window — the push is genuine, not staged.
    // With the factor at 0.6 the per-account nightly chance is about 1%, so
    // thirty savers over a fortnight reliably close some accounts; the test
    // asserts they did rather than assuming it.
    stepDays(world, 6);
    const movement = depositMovementTotals(world, 'savings');
    expect(movement.closed).toBeGreaterThan(0);
    expect(movement.closedPence).toBeGreaterThan(0);
    const midView = depositMovementView(depositMovementInput(internals.createSnapshot()));
    expect(midView.pushLine).toBe("Most leavers are reacting to Castlegate's offer.");

    // The offer ends: the panel goes back to normal, word for word.
    stepDays(world, 10);
    expect(worldTimeAtTick(world.tick).day).toBeGreaterThanOrEqual(offer!.endDay);
    const afterSnapshot = internals.createSnapshot();
    expect(afterSnapshot.rivalOffer).toBeNull();
    expect(afterSnapshot.depositMovement.leaverPriceFactor).toBe(
      productPricePart(world, 'savings'),
    );
    const afterView = depositMovementView(depositMovementInput(afterSnapshot));
    expect(afterView.rateLine).toBe("Your savings rate is level with Castlegate's.");
    expect(afterView.pushLine).not.toContain('offer');
  }, 30000);
});
