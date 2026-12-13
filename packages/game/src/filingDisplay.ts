/**
 * Presentation model for the filing-cabinet warning: the header item as the
 * cabinets fill and the card when they fill completely. Pure display
 * arithmetic over figures the snapshot already carries — nothing here is
 * saved, hashed or simulated.
 */
import {
  ACCOUNTS_PER_FILING_CABINET,
  FILING_CABINET_COST_PENCE,
  formatMoney,
  toMoney,
} from '@reserve/sim';

/** The share of cabinet space at which the header starts warning, in tenths. */
export const FILING_WARNING_TENTHS = 9;

export interface FilingStatusInput {
  accountsOpen: number;
  cabinetCapacity: number;
  /** The player's own Services limit, null when unset. */
  playerLimit: number | null;
}

export interface FilingWarning {
  tone: 'amber' | 'red';
  text: string;
}

/**
 * Whether the filing cabinets — not some limit the player chose — are what
 * new accounts are running out of. A player-set limit below the cabinet
 * space means they asked the bank to stop there on purpose: nothing to warn
 * about. Zero cabinets is missing infrastructure, which the Bank panel
 * already reports in its own words — there is nothing to fill up gradually,
 * so this feature stays silent there too.
 */
export function cabinetsAreTheConstraint(input: FilingStatusInput): boolean {
  if (input.cabinetCapacity === 0) return false;
  if (input.playerLimit !== null && input.playerLimit < input.cabinetCapacity) return false;
  return true;
}

/** Whether the cabinets are full right now, in the warning's own terms. */
export function filingCabinetsFull(input: FilingStatusInput): boolean {
  return cabinetsAreTheConstraint(input) && input.accountsOpen >= input.cabinetCapacity;
}

/**
 * The header warning: the amber count from 90% of cabinet space up, turning
 * red the moment the cabinets are full and joiners really are being turned
 * away. Null below the threshold, and null whenever the player's own limit
 * is the real ceiling — they chose that number.
 */
export function filingHeaderWarning(input: FilingStatusInput): FilingWarning | null {
  if (!cabinetsAreTheConstraint(input)) return null;
  if (input.accountsOpen >= input.cabinetCapacity) {
    return { tone: 'red', text: 'Filing full: turning new customers away' };
  }
  // Integer arithmetic for "90% or more": the boundary itself warns.
  if (input.accountsOpen * 10 >= input.cabinetCapacity * FILING_WARNING_TENTHS) {
    return { tone: 'amber', text: `Filing ${input.accountsOpen}/${input.cabinetCapacity}` };
  }
  return null;
}

export interface FilingFullCardModel {
  title: string;
  paragraphs: string[];
  buttonText: string;
}

/**
 * The card when the cabinets fill. Says what is happening in plain words and
 * how to fix it, with the game's own figures for cabinet size and price. It
 * deliberately does not pause: the fix is build-mode work the player can do
 * at any speed, and a full cabinet is a slow problem, not a crisis.
 */
export function filingFullCardModel(input: FilingStatusInput): FilingFullCardModel {
  return {
    title: 'The filing cabinets are full.',
    paragraphs: [
      `Every one of the ${input.cabinetCapacity} account files is taken. New customers are being turned away until there is space again.`,
      `Add a filing cabinet to a valid office. Each cabinet holds ${ACCOUNTS_PER_FILING_CABINET} accounts and costs ${formatMoney(toMoney(FILING_CABINET_COST_PENCE))}.`,
    ],
    buttonText: 'Keep going',
  };
}
