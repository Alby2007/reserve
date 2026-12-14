/**
 * Presentation model for the header's single warning slot: everything that
 * comes and goes — warnings, alerts and the status message — competes for
 * one fixed position after the speed controls, so no arriving or departing
 * item can ever move a button. Pure ordering and assembly over text the
 * HUD already composes; the click handlers stay in the HUD, keyed by kind.
 *
 * The severity order is by proximity to losing the bank: the terminal
 * states first, then the active crises in countdown order, then event
 * alerts (which just happened and stay until replaced), then standing
 * operational warnings, then routine feedback last.
 */

export type HeaderSlotItemKind =
  | 'bank-ended'
  | 'bank-run'
  | 'failing-now'
  | 'insolvency'
  | 'regulator-notice'
  | 'lender-call'
  | 'alert-message'
  | 'thin-cushion'
  | 'filing'
  | 'info-message';

export interface HeaderSlotInput {
  /** "In administration" / "Bank closed" — terminal. */
  bankEndedText: string | null;
  bankRunText: string | null;
  failingNowText: string | null;
  insolvencyText: string | null;
  regulatorNoticeText: string | null;
  lenderText: string | null;
  alertMessageText: string | null;
  thinCushionText: string | null;
  filingWarning: { tone: 'amber' | 'red'; text: string } | null;
  infoMessageText: string | null;
}

export interface HeaderSlotItem {
  kind: HeaderSlotItemKind;
  text: string;
  /** Whether clicking performs an action (reopens a card or panel). */
  clickable: boolean;
  /** Display tone: critical red, warning amber, or plain message yellow. */
  tone: 'critical' | 'warning' | 'message';
}

export interface HeaderSlotView {
  items: HeaderSlotItem[];
  /** The primary item plus "(+N more)" when further items compete. */
  slotText: string | null;
  primary: HeaderSlotItem | null;
  /** Everything active, for the hover list, most serious first. */
  restCount: number;
}

/** Severity ranks — lower wins the slot. */
const SEVERITY: Record<HeaderSlotItemKind, number> = {
  'bank-ended': 0,
  'bank-run': 1,
  'failing-now': 2,
  insolvency: 3,
  'regulator-notice': 4,
  'lender-call': 5,
  'alert-message': 6,
  'thin-cushion': 7,
  filing: 8,
  'info-message': 9,
};

/** Click behaviour by kind: the countdown warnings reopen their card or
 * panel; the standing notices and messages never had an action. */
const CLICKABLE: Record<HeaderSlotItemKind, boolean> = {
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
};

function item(
  kind: HeaderSlotItemKind,
  text: string,
  tone: HeaderSlotItem['tone'],
): HeaderSlotItem {
  return { kind, text, clickable: CLICKABLE[kind], tone };
}

export function headerSlotView(input: HeaderSlotInput): HeaderSlotView {
  const items: HeaderSlotItem[] = [];
  if (input.bankEndedText !== null) items.push(item('bank-ended', input.bankEndedText, 'critical'));
  if (input.bankRunText !== null) items.push(item('bank-run', input.bankRunText, 'critical'));
  if (input.failingNowText !== null)
    items.push(item('failing-now', input.failingNowText, 'critical'));
  if (input.insolvencyText !== null)
    items.push(item('insolvency', input.insolvencyText, 'warning'));
  if (input.regulatorNoticeText !== null)
    items.push(item('regulator-notice', input.regulatorNoticeText, 'warning'));
  if (input.lenderText !== null) items.push(item('lender-call', input.lenderText, 'warning'));
  if (input.alertMessageText !== null)
    items.push(item('alert-message', input.alertMessageText, 'critical'));
  if (input.thinCushionText !== null)
    items.push(item('thin-cushion', input.thinCushionText, 'warning'));
  if (input.filingWarning !== null) {
    items.push(
      item(
        'filing',
        input.filingWarning.text,
        input.filingWarning.tone === 'red' ? 'critical' : 'warning',
      ),
    );
  }
  if (input.infoMessageText !== null)
    items.push(item('info-message', input.infoMessageText, 'message'));

  // Fixed severity ranks; at most one item of any kind can be active.
  items.sort((a, b) => SEVERITY[a.kind] - SEVERITY[b.kind]);

  const primary = items[0] ?? null;
  const restCount = primary === null ? 0 : items.length - 1;
  const slotText =
    primary === null ? null : restCount > 0 ? `${primary.text} (+${restCount} more)` : primary.text;
  return { items, slotText, primary, restCount };
}
