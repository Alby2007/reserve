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

  it('opens and pauses on a standalone loan write-off card', () => {
    const controller = new GameController(11);
    noteRegulatorEvent(controller, [
      { type: 'loan.written-off', tick: 0, count: 2, totalWrittenOffPence: toMoney(904_768) },
    ]);
    refresh(controller);
    expect(controller.getSnapshot().loanWriteOffOpen).toBe(true);
    expect(controller.getSnapshot().loanWriteOff).toEqual({
      count: 2,
      totalWrittenOffPence: 904_768,
    });
    expect((controller as unknown as { speed: number }).speed).toBe(0);

    controller.dismissLoanWriteOff();
    expect(controller.getSnapshot().loanWriteOffOpen).toBe(false);
    expect(controller.getSnapshot().loanWriteOff).toBeNull();
  });

  it('merges a write-off with a notice instead of stacking a second card', () => {
    const controller = new GameController(11);
    noteRegulatorEvent(controller, [
      { type: 'loan.written-off', tick: 0, count: 1, totalWrittenOffPence: toMoney(904_768) },
      {
        type: 'regulator.notice-served',
        tick: 0,
        day: 2,
        deadlineDay: 16,
        repeat: false,
        ownMoneyPence: toMoney(10_000),
        amountLentPence: toMoney(150_000),
      },
    ]);
    refresh(controller);
    expect(controller.getSnapshot().regulatorNoticeOpen).toBe(true);
    expect(controller.getSnapshot().loanWriteOffOpen).toBe(false);
    expect(controller.getSnapshot().loanWriteOff?.count).toBe(1);
  });

  it('does not merge write-offs and regulator cards from different midnights', () => {
    const controller = new GameController(11);
    noteRegulatorEvent(controller, [
      { type: 'loan.written-off', tick: 0, count: 1, totalWrittenOffPence: toMoney(100_000) },
      {
        type: 'regulator.notice-served',
        tick: 1_440,
        day: 3,
        deadlineDay: 17,
        repeat: false,
        ownMoneyPence: toMoney(10_000),
        amountLentPence: toMoney(150_000),
      },
    ]);
    refresh(controller);
    expect(controller.getSnapshot().regulatorNoticeOpen).toBe(true);
    expect(controller.getSnapshot().loanWriteOffOpen).toBe(true);

    controller.dismissRegulatorNotice();
    expect(controller.getSnapshot().loanWriteOffOpen).toBe(true);
    expect(controller.getSnapshot().loanWriteOff).not.toBeNull();
  });
});
