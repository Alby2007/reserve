import { describe, expect, it } from 'vitest';

import {
  createWorld,
  getEmergencyLenderStatus,
  toMoney,
  type LenderCalledEvent,
  type LenderLoansTakenEvent,
} from '@reserve/sim';
import { GameController } from '../packages/game/src/gameController';
import {
  LENDER_SAFER_LOANS_LINE,
  lenderCalledCardModel,
  lenderLoansTakenCardModel,
  lenderPanelLines,
  lenderRolledOverMessage,
  lenderStatusBarText,
} from '../packages/game/src/lenderDisplay';

const called: LenderCalledEvent = {
  type: 'lender.called',
  tick: 1,
  day: 15,
  amountPence: toMoney(140_000),
  deadlineDay: 18,
  reason: 'shortfall',
};

const taken: LenderLoansTakenEvent = {
  type: 'lender.loans-taken',
  tick: 2,
  day: 18,
  loansTaken: 2,
  clearedPence: toMoney(95_700),
  lostPence: toMoney(223_300),
  surplusPence: toMoney(0),
  owedPence: toMoney(145_000),
  stillUnpaidPence: toMoney(44_300),
  dueDay: 32,
};

describe('central bank cards', () => {
  it('words the called card with the amount, the days and the reason', () => {
    const card = lenderCalledCardModel(called);
    expect(card.title).toBe('The central bank wants £1,400.00 back within 3 days.');
    expect(card.paragraphs).toEqual([
      'Your loans no longer cover what you owe.',
      'If it is not repaid, the central bank will take some of your loans to cover it.',
      'Word has got around town, and some customers are nervous.',
    ]);
    expect(lenderCalledCardModel({ ...called, reason: 'insolvent' }).paragraphs[0]).toBe(
      "Your bank can't meet its debts.",
    );
  });

  it('words the loans-taken card with the amount cleared and what the bank lost', () => {
    const card = lenderLoansTakenCardModel(taken);
    expect(card.title).toBe('The central bank has taken 2 of your loans to cover what you owed.');
    expect(card.paragraphs).toEqual([
      'Debt cleared: £957.00. Your bank lost £2,233.00 on the loans.',
      'Word has got around town, and some customers are nervous.',
      '£443.00 of the call is still owed.',
    ]);
    // With nothing left unpaid only the loss line and the town-news line remain.
    expect(
      lenderLoansTakenCardModel({ ...taken, stillUnpaidPence: toMoney(0), loansTaken: 1 })
        .paragraphs,
    ).toHaveLength(2);
  });

  it('words the rolled-over notice', () => {
    expect(lenderRolledOverMessage()).toBe(
      'The central bank has rolled over your emergency loan for another 14 days.',
    );
  });
});

describe('central bank panel and status bar', () => {
  const world = createWorld({ seed: 3 });

  it('shows the due day, the security value and the safer-loans line', () => {
    const status = {
      ...getEmergencyLenderStatus(world),
      dueDay: 17,
      daysToDue: 9,
      securityValuePence: toMoney(240_000),
    };
    expect(lenderPanelLines(status, 100_000)).toEqual([
      'Due back in 9 days.',
      'Security value £2,400.00.',
      'The central bank counts safer loans for more when deciding how much it will lend.',
    ]);
    expect(LENDER_SAFER_LOANS_LINE).toContain('safer loans for more');
    expect(lenderPanelLines({ ...status, daysToDue: 1 }, 100_000)[0]).toBe('Due back in 1 day.');
  });

  it('shows no due line while nothing is owed', () => {
    const lines = lenderPanelLines(getEmergencyLenderStatus(world), 0);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^Security value/);
  });

  it('shows the call in the panel and the status bar only while a call is open', () => {
    const open = {
      ...getEmergencyLenderStatus(world),
      call: {
        amountPence: toMoney(40_000),
        deadlineDay: 18,
        daysLeft: 3,
        reason: 'shortfall' as const,
      },
    };
    expect(lenderStatusBarText(open)).toBe('Central bank call: 3 days left');
    expect(lenderStatusBarText({ ...open, call: { ...open.call, daysLeft: 1 } })).toBe(
      'Central bank call: 1 day left',
    );
    expect(lenderStatusBarText(getEmergencyLenderStatus(world))).toBeNull();
    expect(lenderPanelLines(open, 100_000)[0]).toBe('Called: £400.00 due back within 3 days.');
  });
});

describe('central bank in the game controller', () => {
  function controllerWith(regulatorEnabled: boolean): GameController {
    return new GameController(11, 'edge-of-town', regulatorEnabled);
  }

  it('opens the called card and the taken card and pauses, in both modes', () => {
    for (const regulatorEnabled of [true, false]) {
      const controller = controllerWith(regulatorEnabled);
      const internals = controller as unknown as {
        noteLenderEvent: (events: unknown[]) => void;
        snapshot: unknown;
        createSnapshot: () => unknown;
        speed: number;
      };
      const refresh = (): void => {
        internals.snapshot = internals.createSnapshot();
      };
      internals.speed = 1;
      internals.noteLenderEvent([called]);
      refresh();
      expect(internals.speed).toBe(0);
      expect(controller.getSnapshot().lenderCall).toEqual(called);
      controller.dismissLenderCall();
      expect(controller.getSnapshot().lenderCall).toBeNull();
      internals.noteLenderEvent([taken]);
      refresh();
      expect(controller.getSnapshot().lenderTaken).toEqual(taken);
      expect(controller.getSnapshot().lenderCall).toBeNull();
      controller.dismissLenderTaken();
      expect(controller.getSnapshot().lenderTaken).toBeNull();
    }
  });

  it('shows the rolled-over notice as a message without a card', () => {
    const controller = controllerWith(true);
    (controller as unknown as { noteLenderEvent: (events: unknown[]) => void }).noteLenderEvent([
      { type: 'lender.rolled-over', tick: 1, day: 15, owedPence: 100_000, dueDay: 29 },
    ]);
    expect((controller as unknown as { lastMessage: { text: string } }).lastMessage.text).toBe(
      lenderRolledOverMessage(),
    );
    expect((controller as unknown as { lenderCall: unknown }).lenderCall).toBeNull();
  });
});
