import { describe, expect, it } from 'vitest';

import { toMoney, type SimEvent } from '@reserve/sim';
import { GameController } from '../packages/game/src/gameController';

function refresh(controller: GameController): void {
  (controller as unknown as { snapshot: unknown }).snapshot = (
    controller as unknown as { createSnapshot: () => unknown }
  ).createSnapshot();
}

function noteRegulatorEvent(controller: GameController, events: SimEvent[]): void {
  (
    controller as unknown as { noteRegulatorEvent: (events: SimEvent[]) => void }
  ).noteRegulatorEvent(events);
}

describe('regulator controller messages', () => {
  it('opens the lifted card and pauses when the notice is lifted', () => {
    const controller = new GameController(11);
    noteRegulatorEvent(controller, [
      {
        type: 'regulator.notice-lifted',
        tick: 0,
        day: 2,
        ownMoneyPence: toMoney(10_000),
        amountLentPence: toMoney(0),
      },
    ]);
    refresh(controller);
    expect(controller.getSnapshot().regulatorLiftedOpen).toBe(true);
    expect((controller as unknown as { speed: number }).speed).toBe(0);

    controller.dismissRegulatorLifted();
    expect(controller.getSnapshot().regulatorLiftedOpen).toBe(false);
  });

  it('shows a visible thin-cushion message when warned', () => {
    const controller = new GameController(11);
    noteRegulatorEvent(controller, [
      {
        type: 'regulator.warned',
        tick: 0,
        day: 2,
        ownMoneyPence: toMoney(10_000),
        amountLentPence: toMoney(150_000),
      },
    ]);
    refresh(controller);
    expect(controller.getSnapshot().lastMessage?.text).toBe(
      'Regulator warning: your cushion is thin.',
    );
  });

  it('names a fired loan officer in the acceptance message', () => {
    const controller = new GameController(11);
    controller.sendCommand({ type: 'staff.hire', role: 'loan-officer' });
    controller.sendCommand({ type: 'staff.fire', staffId: 'staff-1' });
    expect(controller.getSnapshot().lastMessage?.text).toBe('Fire loan officer accepted');
  });
});
