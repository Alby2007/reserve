import { describe, expect, it } from 'vitest';

import { forceRivalOffer, worldTimeAtTick, type TownLogEntry } from '@reserve/sim';
import { GameController } from '../packages/game/src/gameController';
import { seasonStartDay, seasonSummaryText } from '../packages/game/src/rivalDisplay';

function entry(overrides: Partial<TownLogEntry>): TownLogEntry {
  return {
    day: 1,
    kind: 'joined',
    product: 'savings',
    personName: 'Test Person',
    driver: 'price',
    amountPence: null,
    text: 'Day 1: test line',
    ...overrides,
  };
}

describe('season summary line', () => {
  it('aligns seasons to the review boundaries', () => {
    expect(seasonStartDay(1)).toBe(1);
    expect(seasonStartDay(7)).toBe(1);
    expect(seasonStartDay(8)).toBe(8);
    expect(seasonStartDay(14)).toBe(8);
    expect(seasonStartDay(15)).toBe(15);
  });

  it('is null before anything happens this season', () => {
    expect(seasonSummaryText([], 3)).toBeNull();
    // Lines from last season do not count.
    expect(seasonSummaryText([entry({ day: 2 })], 9)).toBeNull();
  });

  it('counts joins, leaves and moves in the season so far', () => {
    const log: TownLogEntry[] = [
      entry({ day: 9, kind: 'joined' }),
      entry({ day: 9, kind: 'joined' }),
      entry({ day: 10, kind: 'left' }),
      entry({ day: 10, kind: 'moved' }),
      entry({ day: 7, kind: 'joined' }), // last season — not counted
    ];
    const text = seasonSummaryText(log, 10);
    expect(text).toContain('This season: 2 joined, 1 left, 1 moved money.');
  });

  it('mentions what most leavers blamed', () => {
    const log: TownLogEntry[] = [
      entry({ day: 2, kind: 'left', driver: 'price' }),
      entry({ day: 2, kind: 'left', driver: 'price' }),
      entry({ day: 3, kind: 'left', driver: 'worry' }),
    ];
    const text = seasonSummaryText(log, 3);
    expect(text).toContain("Most who left mentioned Castlegate's better rate.");
  });

  it('mentions joiners when nobody has left', () => {
    const log: TownLogEntry[] = [
      entry({ day: 2, kind: 'joined', driver: 'service' }),
      entry({ day: 2, kind: 'joined', driver: 'service' }),
    ];
    const text = seasonSummaryText(log, 3);
    expect(text).toContain('Most who joined mentioned the good service.');
  });

  it('names nothing when no-reason leavers are the majority', () => {
    const log: TownLogEntry[] = [
      entry({ day: 2, kind: 'left', driver: 'service' }),
      entry({ day: 2, kind: 'left', driver: null }),
      entry({ day: 2, kind: 'left', driver: null }),
      entry({ day: 2, kind: 'joined', driver: 'price' }),
      entry({ day: 2, kind: 'joined', driver: 'price' }),
      entry({ day: 2, kind: 'joined', driver: 'price' }),
    ];
    const text = seasonSummaryText(log, 3)!;
    // One service complaint against two no-reasons names nothing — and the
    // joiner majority never takes over a leaver season's sentence.
    expect(text).toContain('This season: 3 joined, 3 left.');
    expect(text).not.toContain('Most who');
  });

  it('names nothing when no-reason leavers tie the real driver', () => {
    const log: TownLogEntry[] = [
      entry({ day: 2, kind: 'left', driver: 'price' }),
      entry({ day: 2, kind: 'left', driver: null }),
    ];
    expect(seasonSummaryText(log, 3)).not.toContain('Most who');
  });

  it('still names a real driver when it beats the no-reason count', () => {
    const log: TownLogEntry[] = [
      entry({ day: 2, kind: 'left', driver: 'price' }),
      entry({ day: 2, kind: 'left', driver: 'price' }),
      entry({ day: 2, kind: 'left', driver: null }),
    ];
    const text = seasonSummaryText(log, 3);
    expect(text).toContain("Most who left mentioned Castlegate's better rate.");
  });

  it('never switches to joiners when leavers give no reason', () => {
    const log: TownLogEntry[] = [
      entry({ day: 2, kind: 'left', driver: null }),
      entry({ day: 2, kind: 'joined', driver: 'service' }),
      entry({ day: 2, kind: 'joined', driver: 'service' }),
    ];
    const text = seasonSummaryText(log, 3)!;
    expect(text).not.toContain('Most who');
  });

  it('applies the same majority rule to joiners in a joiner-only season', () => {
    const log: TownLogEntry[] = [
      entry({ day: 2, kind: 'joined', driver: 'price' }),
      entry({ day: 2, kind: 'joined', driver: null }),
      entry({ day: 2, kind: 'joined', driver: null }),
    ];
    expect(seasonSummaryText(log, 3)).not.toContain('Most who');
  });

  it('never counts Castlegate lines as joins or leaves', () => {
    const log: TownLogEntry[] = [
      entry({ day: 2, kind: 'castlegate', driver: null, personName: null, product: null }),
    ];
    expect(seasonSummaryText(log, 3)).toBeNull();
  });
});

describe('rival state in the game controller', () => {
  interface Internals {
    world: {
      town: {
        rival: Parameters<typeof forceRivalOffer>[0];
        rivalSavingsRateBps: number;
      };
      tick: number;
    };
    snapshot: unknown;
    createSnapshot: () => unknown;
  }

  function internalsOf(controller: GameController): Internals {
    return controller as unknown as Internals;
  }

  it('the snapshot carries the dynamic fee, offers, the log and the season line', () => {
    const controller = new GameController(11, 'edge-of-town', true);
    const internals = internalsOf(controller);
    const today = worldTimeAtTick(internals.world.tick).day;
    internals.world.town.rivalSavingsRateBps = 225;
    forceRivalOffer(internals.world.town.rival, today, 225);
    internals.snapshot = internals.createSnapshot();
    const snapshot = controller.getSnapshot();
    expect(snapshot.rivalSavingsRateBps).toBe(225);
    expect(snapshot.rivalCurrentAccountFeePence).toBe(100);
    expect(snapshot.rivalOffer).not.toBeNull();
    expect(snapshot.rivalOffer!.rateBps).toBe(325);
    expect(snapshot.rivalOffer!.endDay).toBe(today + 14);
    expect(Array.isArray(snapshot.townLog)).toBe(true);
  });

  it('an offer changes only the rival-offer fields and the leaver price figure, nothing else', () => {
    const controller = new GameController(11, 'edge-of-town', true);
    const internals = internalsOf(controller);
    internals.snapshot = internals.createSnapshot();
    const baseline = controller.getSnapshot() as unknown as Record<string, unknown>;
    const today = worldTimeAtTick(internals.world.tick).day;
    forceRivalOffer(internals.world.town.rival, today, 200);
    internals.snapshot = internals.createSnapshot();
    const offered = controller.getSnapshot() as unknown as Record<string, unknown>;
    // Compare the whole snapshot field by field: an offer must not produce a
    // card, a pause or any other surprise anywhere — under any field name.
    const differing = Object.keys(offered).filter(
      (key) => JSON.stringify(offered[key]) !== JSON.stringify(baseline[key]),
    );
    // depositMovement differs only because it carries the leaver price figure,
    // which is offer-aware by design; the sub-field comparison below pins that.
    expect(differing.sort()).toEqual(['depositMovement', 'rivalOffer']);
    const movementBefore = baseline['depositMovement'] as Record<string, unknown>;
    const movementAfter = offered['depositMovement'] as Record<string, unknown>;
    const movementDiffering = Object.keys(movementAfter).filter(
      (key) => JSON.stringify(movementAfter[key]) !== JSON.stringify(movementBefore[key]),
    );
    expect(movementDiffering).toEqual(['leaverPriceFactor']);
    // Anti-vacuity: the offer really did land in the snapshot and really did
    // move the leaver figure down, so the comparisons above had something to prove.
    expect(offered['rivalOffer']).not.toBeNull();
    expect(baseline['rivalOffer']).toBeNull();
    expect(movementAfter['leaverPriceFactor'] as number).toBeLessThan(
      movementBefore['leaverPriceFactor'] as number,
    );
  });
});
