import { describe, expect, it } from 'vitest';

import {
  BANK_RUN_NEWS_LINE,
  BANK_RUN_STATUS_TEXT,
  bankRunCardModel,
} from '../packages/game/src/bankRunDisplay';
import { GameController } from '../packages/game/src/gameController';

describe('bank run display', () => {
  it('words the run card with the queue and the ways to respond', () => {
    const card = bankRunCardModel();
    expect(card.title).toBe('Customers are queuing to take their money out.');
    expect(card.paragraphs.join(' ')).toContain('rush delivery');
    expect(card.paragraphs.join(' ')).toContain('staff more counters');
    expect(card.paragraphs.join(' ')).toContain('raise the savings rate');
    expect(card.paragraphs.join(' ')).toContain('daily withdrawal limit');
    expect(card.buttonText).toBe('Keep going');
  });

  it('describes trust in words, never as a number', () => {
    expect(BANK_RUN_NEWS_LINE).toBe('Word has got around town, and some customers are nervous.');
    expect(BANK_RUN_NEWS_LINE).not.toMatch(/\d/);
    expect(bankRunCardModel().paragraphs.join(' ')).not.toMatch(/trust \d/i);
  });

  it('uses "Run on the bank" for the status bar', () => {
    expect(BANK_RUN_STATUS_TEXT).toBe('Run on the bank');
  });
});

describe('bank run in the game controller', () => {
  function freshController(): GameController {
    return new GameController(11, 'edge-of-town', true);
  }

  function internalsOf(controller: GameController): {
    noteBankRunTransition: () => void;
    snapshot: unknown;
    createSnapshot: () => unknown;
    speed: number;
    world: { bankRun: { active: boolean; calmDays: number } };
  } {
    return controller as unknown as ReturnType<typeof internalsOf>;
  }

  it('opens the card once when a run starts, pauses, and closes it when the run ends', () => {
    const controller = freshController();
    const internals = internalsOf(controller);
    const refresh = (): void => {
      internals.snapshot = internals.createSnapshot();
    };
    internals.speed = 1;

    // The run starts: the card opens and the game pauses.
    internals.world.bankRun.active = true;
    internals.noteBankRunTransition();
    refresh();
    expect(internals.speed).toBe(0);
    expect(controller.getSnapshot().bankRunOpen).toBe(true);
    expect(controller.getSnapshot().bankRunActive).toBe(true);

    // Still active next batch: no new interruption (the card stays dismissed).
    controller.dismissBankRun();
    refresh();
    expect(controller.getSnapshot().bankRunOpen).toBe(false);
    internals.noteBankRunTransition();
    refresh();
    expect(controller.getSnapshot().bankRunOpen).toBe(false);

    // The status bar item is there while the run is active.
    expect(controller.getSnapshot().bankRunActive).toBe(true);

    // The run ends: the card state clears. A later run is a new episode and
    // interrupts again.
    internals.world.bankRun.active = false;
    internals.noteBankRunTransition();
    refresh();
    expect(controller.getSnapshot().bankRunActive).toBe(false);
    internals.world.bankRun.active = true;
    internals.noteBankRunTransition();
    refresh();
    expect(controller.getSnapshot().bankRunOpen).toBe(true);
  });

  it('does not reopen the card for a run that never ends', () => {
    const controller = freshController();
    const internals = internalsOf(controller);
    internals.world.bankRun.active = true;
    internals.noteBankRunTransition();
    controller.dismissBankRun();
    internals.noteBankRunTransition();
    internals.noteBankRunTransition();
    expect(controller.getSnapshot().bankRunOpen).toBe(false);
  });
});
