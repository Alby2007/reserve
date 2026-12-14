/**
 * The header's single warning slot: severity ordering, the count of
 * waiting items, and the click-action mapping. The click mapping matters
 * because the slot is the only place these warnings now live — a kind that
 * lost its click behaviour here would be a regression a player cannot
 * route around.
 */
import { describe, expect, it } from 'vitest';

import { headerSlotView, type HeaderSlotInput } from '../packages/game/src/headerSlotDisplay';

const quiet: HeaderSlotInput = {
  bankEndedText: null,
  bankRunText: null,
  failingNowText: null,
  insolvencyText: null,
  regulatorNoticeText: null,
  lenderText: null,
  alertMessageText: null,
  thinCushionText: null,
  filingWarning: null,
  infoMessageText: null,
};

describe('headerSlotView', () => {
  it('is empty when nothing is showing', () => {
    const view = headerSlotView(quiet);
    expect(view.items).toEqual([]);
    expect(view.slotText).toBeNull();
    expect(view.primary).toBeNull();
    expect(view.restCount).toBe(0);
  });

  it('shows a lone item without a count suffix', () => {
    const view = headerSlotView({ ...quiet, infoMessageText: 'Autosaved' });
    expect(view.slotText).toBe('Autosaved');
    expect(view.primary?.kind).toBe('info-message');
    expect(view.restCount).toBe(0);
    expect(view.items).toHaveLength(1);
  });

  it('puts the most serious warning first and counts the rest', () => {
    // The playtest combination: a bank run with the lender calling and the
    // filing cabinets full. The run is the crisis closest to losing the
    // bank, so it owns the slot.
    const view = headerSlotView({
      ...quiet,
      bankRunText: 'Run on the bank',
      lenderText: 'Central bank call: 2 days left',
      filingWarning: { tone: 'red', text: 'Filing full: turning new customers away' },
    });
    expect(view.primary?.kind).toBe('bank-run');
    expect(view.slotText).toBe('Run on the bank (+2 more)');
    expect(view.restCount).toBe(2);
    expect(view.items.map((slotItem) => slotItem.kind)).toEqual([
      'bank-run',
      'lender-call',
      'filing',
    ]);
  });

  it('orders every kind by proximity to losing the bank', () => {
    const everything = headerSlotView({
      bankEndedText: 'In administration',
      bankRunText: 'Run on the bank',
      failingNowText: 'Below minimum',
      insolvencyText: "Can't meet debts: 3 days left",
      regulatorNoticeText: 'Regulator notice: 5 days left',
      lenderText: 'Central bank call: 2 days left',
      alertMessageText: 'A saver was refused',
      thinCushionText: 'Thin cushion',
      filingWarning: { tone: 'amber', text: 'Filing 95/100' },
      infoMessageText: 'Autosaved',
    });
    expect(everything.items.map((slotItem) => slotItem.kind)).toEqual([
      'bank-ended',
      'bank-run',
      'failing-now',
      'insolvency',
      'regulator-notice',
      'lender-call',
      'alert-message',
      'thin-cushion',
      'filing',
      'info-message',
    ]);
    expect(everything.slotText).toBe('In administration (+9 more)');
  });

  it('outranks standing warnings with an alert, but never a countdown', () => {
    const alertWithStanding = headerSlotView({
      ...quiet,
      alertMessageText: 'A saver was refused',
      thinCushionText: 'Thin cushion',
      filingWarning: { tone: 'amber', text: 'Filing 95/100' },
    });
    expect(alertWithStanding.primary?.kind).toBe('alert-message');
    const alertWithCountdown = headerSlotView({
      ...quiet,
      alertMessageText: 'A saver was refused',
      lenderText: 'Central bank call: 2 days left',
    });
    expect(alertWithCountdown.primary?.kind).toBe('lender-call');
  });

  it('keeps the click actions the warnings had before they shared one slot', () => {
    // Before the slot, the countdown warnings were buttons that reopened
    // their card or the Bank panel; the standing notices and messages were
    // plain text. Losing one of those actions here would strand the player.
    const everything = headerSlotView({
      bankEndedText: 'In administration',
      bankRunText: 'Run on the bank',
      failingNowText: 'Below minimum',
      insolvencyText: "Can't meet debts: 3 days left",
      regulatorNoticeText: 'Regulator notice: 5 days left',
      lenderText: 'Central bank call: 2 days left',
      alertMessageText: 'A saver was refused',
      thinCushionText: 'Thin cushion',
      filingWarning: { tone: 'red', text: 'Filing full: turning new customers away' },
      infoMessageText: 'Autosaved',
    });
    const clickableByKind = Object.fromEntries(
      everything.items.map((slotItem) => [slotItem.kind, slotItem.clickable]),
    );
    expect(clickableByKind).toEqual({
      'bank-ended': false,
      'bank-run': true,
      'failing-now': true,
      insolvency: true,
      'regulator-notice': true,
      'lender-call': true,
      'alert-message': false,
      'thin-cushion': false,
      filing: false,
      'info-message': false,
    });
  });

  it('maps a red filing warning to the critical tone and amber to warning', () => {
    const red = headerSlotView({
      ...quiet,
      filingWarning: { tone: 'red', text: 'Filing full: turning new customers away' },
    });
    expect(red.primary?.tone).toBe('critical');
    const amber = headerSlotView({
      ...quiet,
      filingWarning: { tone: 'amber', text: 'Filing 95/100' },
    });
    expect(amber.primary?.tone).toBe('warning');
  });

  it('carries the exact text it is given, so wording stays owned upstream', () => {
    // The slot must not edit wording: the brief keeps the wording of every
    // warning and message out of scope, so whatever the upstream models
    // compose is what the player reads.
    const view = headerSlotView({
      ...quiet,
      insolvencyText: "Can't meet debts: 1 days left",
    });
    expect(view.primary?.text).toBe("Can't meet debts: 1 days left");
  });
});
