import { describe, expect, it } from 'vitest';

import { decideLoanApplication } from '@reserve/sim';

import { GameController } from '../packages/game/src/gameController';

describe('loan snapshot hygiene', () => {
  it('u, d and the recovery inputs never reach the snapshot', () => {
    const controller = new GameController(11);
    // Approve a real loan through the sim, then read the controller snapshot.
    const world = (controller as unknown as { world: import('@reserve/sim').World }).world;
    for (let index = 0; index < 30 && world.loans.length === 0; index += 1) {
      decideLoanApplication(world, null, 85);
    }
    expect(world.loans.length).toBeGreaterThan(0);
    (controller as unknown as { snapshot: unknown }).snapshot = (
      controller as unknown as { createSnapshot: () => unknown }
    ).createSnapshot();
    const snapshot = controller.getSnapshot();
    expect(snapshot.activeLoans.length).toBeGreaterThan(0);
    for (const loan of snapshot.activeLoans) {
      const keys = Object.keys(loan);
      for (const hidden of [
        'stressValue',
        'troubleDayOfTerm',
        'baseDefaultChance',
        'recoveryMeans',
        'recoveryNoise',
        'recoveryDelayDays',
      ]) {
        expect(keys).not.toContain(hidden);
      }
    }
  });

  it('the snapshot still carries everything the panel reads', () => {
    const controller = new GameController(11);
    const world = (controller as unknown as { world: import('@reserve/sim').World }).world;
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
