import { describe, expect, it } from 'vitest';

import { step, type InsolvencyStatus, type World } from '@reserve/sim';
import { GameController } from '../packages/game/src/gameController';
import {
  INSOLVENCY_WAYS_OUT,
  insolvencyEndCardModel,
  insolvencyLiftedCardModel,
  insolvencyStatusBarText,
  insolvencyWarningCardModel,
  staffQuitMessage,
} from '../packages/game/src/insolvencyDisplay';

const warned: InsolvencyStatus = {
  state: 'warned',
  daysLeft: 5,
  netWorthPence: -1_000_000,
  owesMoreThanOwnsNow: true,
  reasonDebts: true,
  reasonWage: false,
  reasonWithdrawal: false,
};

describe('insolvency cards', () => {
  it('words the warning card with the reasons, the days left and the ways out', () => {
    const card = insolvencyWarningCardModel(warned);
    expect(card.title).toBe("Your bank can't meet its debts.");
    expect(card.paragraphs).toEqual([
      'It owes more than it owns.',
      "If this isn't fixed within 5 days, the bank will go into administration.",
      INSOLVENCY_WAYS_OUT,
      'Word has got around town, and some customers are nervous.',
    ]);
    expect(INSOLVENCY_WAYS_OUT).toBe(
      'Ways out: sell equipment, borrow in an emergency, bring cash in, cut costs.',
    );
  });

  it('names each missed payment, and both together', () => {
    const wage = insolvencyWarningCardModel({
      ...warned,
      reasonDebts: false,
      reasonWage: true,
      daysLeft: 1,
    });
    expect(wage.paragraphs[0]).toBe("It couldn't pay wages today.");
    expect(wage.paragraphs[1]).toContain('within 1 day,');
    const withdrawal = insolvencyWarningCardModel({
      ...warned,
      reasonDebts: false,
      reasonWithdrawal: true,
    });
    expect(withdrawal.paragraphs[0]).toBe("It couldn't pay a customer's withdrawal today.");
    const both = insolvencyWarningCardModel({
      ...warned,
      reasonWage: true,
      reasonWithdrawal: true,
    });
    expect(both.paragraphs[0]).toBe(
      "It owes more than it owns. It couldn't pay wages and a customer's withdrawal today.",
    );
  });

  it('shows the status bar item only while warned', () => {
    expect(insolvencyStatusBarText(warned)).toBe("Can't meet debts: 5 days left");
    expect(insolvencyStatusBarText({ ...warned, daysLeft: 1 })).toBe(
      "Can't meet debts: 1 day left",
    );
    expect(insolvencyStatusBarText({ ...warned, state: 'none', daysLeft: null })).toBeNull();
  });

  it('words the lifted and administration cards', () => {
    expect(insolvencyLiftedCardModel().title).toBe('Your bank can meet its debts again.');
    const end = insolvencyEndCardModel(23, -1_000_000, 32_480_700);
    expect(end.title).toBe('Your bank has gone into administration.');
    expect(end.paragraphs[0]).toBe(
      "Administrators have taken over. Customers' deposits will be paid out by the deposit protection scheme.",
    );
    expect(end.paragraphs[1]).toBe(
      'Administration began on 23/01/26. Net worth -£10,000.00; owed to depositors £324,807.00.',
    );
  });

  it('names the member of staff who quit', () => {
    expect(
      staffQuitMessage({
        type: 'staff.quit',
        tick: 1,
        staffId: 'staff-1',
        staffName: 'Priya',
        unpaidDays: 3,
      }),
    ).toBe('Priya has quit after 3 days without pay.');
  });
});

describe('insolvency in the game controller', () => {
  function insolventController(regulatorEnabled: boolean): GameController {
    return new GameController(11, 'edge-of-town', regulatorEnabled);
  }

  it('opens the warning card and ends the bank in both modes', () => {
    for (const regulatorEnabled of [true, false]) {
      const controller = insolventController(regulatorEnabled);
      const note = (
        controller as unknown as { noteInsolvencyEvent: (events: unknown[]) => void }
      ).noteInsolvencyEvent.bind(controller);
      const refresh = (): void => {
        (controller as unknown as { snapshot: unknown }).snapshot = (
          controller as unknown as { createSnapshot: () => unknown }
        ).createSnapshot();
      };
      note([{ type: 'insolvency.warned', tick: 0, day: 2 }]);
      refresh();
      expect(controller.getSnapshot().insolvencyWarningOpen).toBe(true);
      controller.dismissInsolvencyWarning();
      expect(controller.getSnapshot().insolvencyWarningOpen).toBe(false);
      note([{ type: 'insolvency.administration', tick: 0, day: 8 }]);
      refresh();
      expect(controller.getSnapshot().insolvencyEndOpen).toBe(true);
      expect(controller.getSnapshot().regulatorEnabled).toBe(regulatorEnabled);
    }
  });

  it('keeps the world stepping normally when nothing is wrong', () => {
    const controller = new GameController(11, 'edge-of-town');
    step((controller as unknown as { world: World }).world);
    expect(controller.getSnapshot().bankEnded).toBe(false);
    expect(controller.getSnapshot().insolvency.state).toBe('none');
  });
});
