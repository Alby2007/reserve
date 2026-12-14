import { describe, expect, it } from 'vitest';

import { decideLoanApplication, type World } from '@reserve/sim';

import { GameController } from '../packages/game/src/gameController';

describe('loan snapshot hygiene', () => {
  it('u, d, adverse-selection inputs and the recovery inputs never reach the snapshot', () => {
    const controller = new GameController(11);
    // Approve a real population loan through the sim, then read the controller snapshot.
    const world = (controller as unknown as { world: World }).world;
    world.loanRatesBps = { low: 100, medium: 100, high: 100 };
    world.loanStrictness = 'loose';
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    decideLoanApplication(world, borrower.id, 85);
    expect(world.loans.length).toBeGreaterThan(0);
    expect(world.loans[0]?.borrowerId).toBe(borrower.id);
    (controller as unknown as { snapshot: unknown }).snapshot = (
      controller as unknown as { createSnapshot: () => unknown }
    ).createSnapshot();
    const snapshot = controller.getSnapshot();
    expect(snapshot.activeLoans.length).toBeGreaterThan(0);
    const hidden = [
      'stressValue',
      'troubleDayOfTerm',
      'baseDefaultChance',
      'toleranceDefaultFactorBps',
      'toleranceDefaultFactor',
      'adverseSelectionP',
      'rateThresholdBps',
      'recoveryMeans',
      'recoveryNoise',
      'recoveryDelayDays',
    ];
    const snapshotText = JSON.stringify(snapshot);
    for (const loan of snapshot.activeLoans) {
      const keys = Object.keys(loan);
      for (const key of hidden) {
        expect(keys).not.toContain(key);
      }
    }
    for (const key of hidden) {
      expect(snapshotText).not.toContain(key);
    }
  });

  it('the snapshot still carries everything the panel reads', () => {
    const controller = new GameController(11);
    const world = (controller as unknown as { world: World }).world;
    for (let index = 0; index < 30 && world.loans.length === 0; index += 1) {
      decideLoanApplication(world, null, 85);
    }
    (controller as unknown as { snapshot: unknown }).snapshot = (
      controller as unknown as { createSnapshot: () => unknown }
    ).createSnapshot();
    const snapshot = controller.getSnapshot();
    const loan = snapshot.activeLoans[0];
    expect(loan).toBeDefined();
    if (loan !== undefined) {
      expect(typeof loan.assessment).toBe('string');
      expect(typeof loan.outstanding).toBe('number');
      expect(typeof loan.rateBps).toBe('number');
    }
  });
});
