import { describe, expect, it } from 'vitest';

import {
  withdrawalRefusedAlertText,
  initialRefusalWatch,
  noteWithdrawalRefusals,
  WITHDRAWAL_REFUSED_ALERT,
  type RefusalWatch,
} from '../packages/game/src/refusalAlert';

function advance(watch: RefusalWatch, day: number, count: number) {
  return noteWithdrawalRefusals(watch, day, count);
}

describe('noteWithdrawalRefusals', () => {
  it('fires on the first refusal of the day', () => {
    const result = advance(initialRefusalWatch, 3, 1);
    expect(result.fire).toBe(true);
    expect(result.watch).toEqual({ day: 3, seen: 1, alerted: true });
  });

  it('does not fire again the same day as refusals continue', () => {
    let state = advance(initialRefusalWatch, 3, 1);
    expect(state.fire).toBe(true);
    state = advance(state.watch, 3, 2);
    expect(state.fire).toBe(false);
    state = advance(state.watch, 3, 5);
    expect(state.fire).toBe(false);
    expect(state.watch).toEqual({ day: 3, seen: 5, alerted: true });
  });

  it('fires again the next day when refusals continue', () => {
    let state = advance(initialRefusalWatch, 3, 1);
    expect(state.fire).toBe(true);
    // Midnight resets the figure to zero as the day rolls over.
    state = advance(state.watch, 4, 0);
    expect(state.fire).toBe(false);
    state = advance(state.watch, 4, 1);
    expect(state.fire).toBe(true);
    expect(state.watch).toEqual({ day: 4, seen: 1, alerted: true });
  });

  it('stays silent on days without refusals', () => {
    let state = advance(initialRefusalWatch, 1, 0);
    expect(state.fire).toBe(false);
    state = advance(state.watch, 2, 0);
    expect(state.fire).toBe(false);
    expect(state.watch.alerted).toBe(false);
  });

  it('fires once when several refusals land inside one frame', () => {
    const result = advance(initialRefusalWatch, 3, 4);
    expect(result.fire).toBe(true);
    expect(result.watch.seen).toBe(4);
  });

  it('fires once for refusals already on the board when a save loads mid-day', () => {
    // The watch starts cold: a count already above zero is the first detection
    // of the day, so the player still gets the warning exactly once.
    let state = advance(initialRefusalWatch, 7, 3);
    expect(state.fire).toBe(true);
    state = advance(state.watch, 7, 3);
    expect(state.fire).toBe(false);
  });

  it('pins the alert text', () => {
    expect(WITHDRAWAL_REFUSED_ALERT).toBe(
      'Withdrawal refused: the vault is out of cash. Each refusal costs trust. Order cash now.',
    );
  });
});

describe('withdrawalRefusedAlertText', () => {
  it('appends the rush hint only while no rush delivery is in transit', () => {
    expect(withdrawalRefusedAlertText(false)).toBe(
      `${WITHDRAWAL_REFUSED_ALERT} Rush delivery arrives in 2 hours.`,
    );
    expect(withdrawalRefusedAlertText(true)).toBe(WITHDRAWAL_REFUSED_ALERT);
  });
});
