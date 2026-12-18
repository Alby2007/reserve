import { formatRateBps } from './bankingPanel';
import {
  formatCalendarDate,
  DAYS_PER_YEAR,
  RESERVE_ANNUAL_RATE_BPS,
  EMERGENCY_BORROWING_PENALTY_BPS,
  EMERGENCY_BORROWING_STEP_PENCE,
  localEconomyEmergencyStigmaTrustCost,
  type LocalEconomyCondition,
} from '@reserve/sim';

/**
 * What idle vault cash costs per day: vault cash earns no interest, so every
 * penny parked there forgoes the reserve rate. Shown read-only in the Bank
 * panel next to the standing cash rule so the player can price the band.
 */
export function idleVaultCashDailyCostPence(vaultCashPence: number): number {
  return Math.round((vaultCashPence * RESERVE_ANNUAL_RATE_BPS) / 10_000 / DAYS_PER_YEAR);
}

/**
 * Plain-language explanation of the standing cash rule, shown in the Bank
 * panel tooltip. Kept here so the key facts can be pinned by tests.
 */
export const STANDING_CASH_RULE_TOOLTIP =
  "Each morning at 08:00, if your vault is above the maximum, the extra goes to reserves to earn interest. If it's below the minimum, cash is ordered from reserves. Each shipment costs £30. In auto the band is re-read from your busiest of the last 7 days once a week; type your own figures and apply to take over, and Use auto hands it back.";

function groupThousands(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Whole-pounds formatting with thousands separators, for the status line. */
export function formatWholePounds(pence: number): string {
  return `£${groupThousands(Math.floor(pence / 100))}`;
}

/** Parse whole-pound inputs into pence; null when either is not a whole number. */
export function parseCashPolicyInputs(
  minimumPounds: string,
  maximumPounds: string,
): { minVaultPence: number; maxVaultPence: number } | null {
  const parse = (value: string): number | null => {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const pounds = Number(trimmed);
    if (!Number.isSafeInteger(pounds) || !Number.isSafeInteger(pounds * 100)) return null;
    return pounds * 100;
  };
  const minVaultPence = parse(minimumPounds);
  const maxVaultPence = parse(maximumPounds);
  if (minVaultPence === null || maxVaultPence === null) return null;
  return { minVaultPence, maxVaultPence };
}

/**
 * Client-side validation mirroring the cash.set-policy command checks, so the
 * player sees the problem before the command round-trip. Capacity only
 * constrains the band while the rule is switched on, exactly as in the sim.
 */
export function cashPolicyInputError(
  minimumPounds: string,
  maximumPounds: string,
  vaultCapacityPence: number,
  enabling: boolean,
): string | null {
  const parsed = parseCashPolicyInputs(minimumPounds, maximumPounds);
  if (parsed === null) return 'Enter whole numbers of pounds.';
  if (parsed.minVaultPence > parsed.maxVaultPence) {
    return 'Minimum must not be above the maximum.';
  }
  if (enabling && parsed.maxVaultPence > vaultCapacityPence) {
    return `Maximum is above the vault capacity of ${formatWholePounds(vaultCapacityPence)}.`;
  }
  return null;
}

/**
 * The effective band the sim is working to. A never-set policy stores zeroes;
 * the form pre-fills the maximum with the vault capacity instead, so the
 * comparison against the form must use the same pre-fill.
 */
export function effectiveStoredBand(
  storedMinVaultPence: number,
  storedMaxVaultPence: number,
  policyIsDefault: boolean,
  vaultCapacityPence: number,
): { minVaultPence: number; maxVaultPence: number } {
  return {
    minVaultPence: storedMinVaultPence,
    maxVaultPence: policyIsDefault ? vaultCapacityPence : storedMaxVaultPence,
  };
}

/** True when the form contents differ from the policy the sim currently holds. */
export function cashPolicyFormDiffers(
  formEnabled: boolean,
  minimumPounds: string,
  maximumPounds: string,
  storedEnabled: boolean,
  storedMinVaultPence: number,
  storedMaxVaultPence: number,
): boolean {
  const parsed = parseCashPolicyInputs(minimumPounds, maximumPounds);
  if (parsed === null) return true;
  return (
    formEnabled !== storedEnabled ||
    parsed.minVaultPence !== storedMinVaultPence ||
    parsed.maxVaultPence !== storedMaxVaultPence
  );
}

/** Apply is enabled only when the inputs are valid and the form is dirty. */
export function cashPolicyApplyEnabled(
  formEnabled: boolean,
  minimumPounds: string,
  maximumPounds: string,
  storedEnabled: boolean,
  storedMinVaultPence: number,
  storedMaxVaultPence: number,
  vaultCapacityPence: number,
): boolean {
  if (
    cashPolicyInputError(minimumPounds, maximumPounds, vaultCapacityPence, formEnabled) !== null
  ) {
    return false;
  }
  return cashPolicyFormDiffers(
    formEnabled,
    minimumPounds,
    maximumPounds,
    storedEnabled,
    storedMinVaultPence,
    storedMaxVaultPence,
  );
}

/**
 * Whether the form may be overwritten from the snapshot. Snapshot refreshes
 * alone must never clobber unapplied edits; a change in the stored policy
 * itself (Apply, save or replay load) always re-syncs.
 */
export function shouldSyncCashPolicyForm(
  storedPolicyChanged: boolean,
  formDirty: boolean,
): boolean {
  return storedPolicyChanged || !formDirty;
}

export interface WithdrawalWarningInput {
  /** Number of completed days in the branch's withdrawal history (0-7). */
  withdrawalDaysRecorded: number;
  /** Median completed-day counter withdrawals, pence. */
  typicalDailyWithdrawalsPence: number;
  /** Largest completed-day counter withdrawals, pence. */
  busyDayWithdrawalsPence: number;
  /** Standing cash rule state and minimum as the sim holds them, never form state. */
  ruleEnabled: boolean;
  ruleMinVaultPence: number;
  /** Physical cash in the vault right now, pence. */
  vaultCashPence: number;
}

/**
 * The withdrawals summary line under the idle-cost line. Hidden until at least
 * one completed day is recorded, because a median of nothing would read as a
 * false zero.
 */
export function withdrawalsSummaryLine(input: WithdrawalWarningInput): string | null {
  if (input.withdrawalDaysRecorded === 0) return null;
  return `Withdrawals: about ${formatWholePounds(input.typicalDailyWithdrawalsPence)} a day, up to ${formatWholePounds(input.busyDayWithdrawalsPence)} on busy days.`;
}

/**
 * The cash-shortfall warning, or null when the vault can cover a busy day.
 * Reads the policy the sim actually holds: with the rule on, what matters is
 * where the vault gets refilled to (the minimum); with it off, what matters is
 * what is physically in the vault right now.
 */
export function cashShortfallWarning(input: WithdrawalWarningInput): string | null {
  if (input.ruleEnabled) {
    if (input.ruleMinVaultPence < input.busyDayWithdrawalsPence) {
      return "Your vault minimum is below a busy day's withdrawals. The vault could run dry before the next delivery.";
    }
    return null;
  }
  if (input.vaultCashPence < input.busyDayWithdrawalsPence) {
    return "Vault cash is below a busy day's withdrawals.";
  }
  return null;
}

export type CashPolicyFormStatus =
  | { kind: 'error'; message: string }
  | { kind: 'not-applied' }
  | { kind: 'on'; text: string }
  | { kind: 'off'; text: string };

/**
 * The status line never disagrees with the sim: dirty forms say so outright,
 * and the on/off text is derived from the stored policy only.
 */
export function cashPolicyFormStatus(
  formEnabled: boolean,
  minimumPounds: string,
  maximumPounds: string,
  storedEnabled: boolean,
  storedMinVaultPence: number,
  storedMaxVaultPence: number,
  vaultCapacityPence: number,
): CashPolicyFormStatus {
  const error = cashPolicyInputError(minimumPounds, maximumPounds, vaultCapacityPence, formEnabled);
  if (error !== null) return { kind: 'error', message: error };
  const differs = cashPolicyFormDiffers(
    formEnabled,
    minimumPounds,
    maximumPounds,
    storedEnabled,
    storedMinVaultPence,
    storedMaxVaultPence,
  );
  if (differs) return { kind: 'not-applied' };
  if (!storedEnabled) return { kind: 'off', text: 'Rule is off.' };
  return {
    kind: 'on',
    text: `On. Keeps the vault between ${formatWholePounds(storedMinVaultPence)} and ${formatWholePounds(storedMaxVaultPence)}.`,
  };
}

/** The cash rule status line while the band is in auto: what it keeps, why,
 * and when it next re-reads, with the calendar date the rest of the panel
 * uses. Pinned by tests so the wording the brief asks for cannot drift. */
export function autoCashRuleStatusText(
  minVaultPence: number,
  maxVaultPence: number,
  busiestDayPence: number,
  nextCheckDateText: string,
): string {
  const busy =
    busiestDayPence > 0
      ? `Your busiest day in the last 7 was ${formatWholePounds(busiestDayPence)}.`
      : 'No withdrawals recorded in the last 7 days yet.';
  return `Auto: keeps ${formatWholePounds(minVaultPence)} to ${formatWholePounds(maxVaultPence)} in the vault. ${busy} Next check ${nextCheckDateText}.`;
}

/** The notice status line while the threshold is in auto. */
export function autoNoticeStatusText(thresholdPence: number): string {
  return `Auto: withdrawals over ${formatWholePounds(thresholdPence)} need a day's notice (the top tenth of balances).`;
}

/** The cash rule section's status line: the auto explanation while the band
 * is auto and on, nothing otherwise — the manual statuses already exist. */
export function cashRuleAutoStatusOrNull(
  auto: boolean,
  enabled: boolean,
  minVaultPence: number,
  maxVaultPence: number,
  busiestDayPence: number,
  nextCheckDateText: string,
): string | null {
  if (!auto || !enabled) return null;
  return autoCashRuleStatusText(minVaultPence, maxVaultPence, busiestDayPence, nextCheckDateText);
}

/** The notice section's auto line under the same rule. */
export function noticeAutoStatusOrNull(
  auto: boolean,
  enabled: boolean,
  thresholdPence: number,
): string | null {
  if (!auto || !enabled) return null;
  return autoNoticeStatusText(thresholdPence);
}

/** The Use auto button is the way back from manual; already-auto has nothing
 * to hand back, so the button only exists for a manual setting. */
export function offerUseAuto(auto: boolean): boolean {
  return !auto;
}

/**
 * Plain-language explanation of the emergency borrowing facility, shown in the
 * Bank panel tooltip. Kept here so the key facts can be pinned by tests.
 */
export const EMERGENCY_BORROWING_TOOLTIP =
  'Borrow against your loan book from the central bank, paid straight into reserves, for 14 days at a time. It costs 6 points above the reserve rate and no new loans are approved until you repay. In a soft or slumping economy, needing help costs trust.';

/** Daily interest cost of the amount owed, before remainder carry: owed x
 * penalty-inclusive rate over the 28-day year, floored to whole pence. */
export function emergencyBorrowingDailyCostPence(owedPence: number): number {
  return Math.floor(
    (owedPence * (RESERVE_ANNUAL_RATE_BPS + EMERGENCY_BORROWING_PENALTY_BPS)) /
      (10_000 * DAYS_PER_YEAR),
  );
}

export interface EmergencyBorrowingViewInput {
  owedPence: number;
  limitPence: number;
  amountPounds: string;
  localEconomy: LocalEconomyCondition;
}

/** Client-side validation mirroring the reserves.borrow/reserves.repay checks. */
export function emergencyAmountError(
  input: EmergencyBorrowingViewInput,
  direction: 'borrow' | 'repay',
  reservesPence: number,
): string | null {
  const trimmed = input.amountPounds.trim();
  if (!/^\d+$/.test(trimmed)) return 'Enter a whole number of pounds.';
  const amount = Number(trimmed) * 100;
  if (!Number.isSafeInteger(amount) || amount <= 0) return 'Enter a whole number of pounds.';
  if (direction === 'borrow') {
    if (amount % EMERGENCY_BORROWING_STEP_PENCE !== 0) {
      return `Borrow in multiples of ${formatWholePounds(EMERGENCY_BORROWING_STEP_PENCE)}.`;
    }
    if (amount > input.limitPence) {
      return `Above the current limit of ${formatWholePounds(input.limitPence)}.`;
    }
    return null;
  }
  if (amount > input.owedPence) {
    return `Above the ${formatWholePounds(input.owedPence)} owed.`;
  }
  if (amount > reservesPence) {
    return `Above the ${formatWholePounds(reservesPence)} in reserves.`;
  }
  return null;
}

/** One-line trust warning shown under the Borrow button in a weak economy
 * while nothing is owed: the first draw of an episode costs trust. */
export function emergencyStigmaWarning(input: EmergencyBorrowingViewInput): string | null {
  if (input.owedPence > 0) return null;
  if (localEconomyEmergencyStigmaTrustCost(input.localEconomy) === 0) return null;
  // Words, never numbers: the player should feel the stigma, not price it.
  if (input.localEconomy === 'slump') {
    return 'Borrowing now will badly damage trust (the economy is slumping).';
  }
  if (input.localEconomy === 'soft') {
    return 'Borrowing now will damage trust (the economy is soft).';
  }
  return null;
}

/** The lending-freeze status line, shown whenever anything is owed. */
export function emergencyFreezeStatusLine(owedPence: number): string | null {
  if (owedPence <= 0) return null;
  return 'New loans are paused while you owe the central bank.';
}

/** The immutable rush-delivery facts line shown under the Order cash row. */
export const RUSH_DELIVERY_HINT = 'Arrives in 2 hours. £500 fee.';

/** One sentence added to the cash-order fee disclosure. */
export const RUSH_DELIVERY_FEE_SENTENCE = 'Rush delivery arrives the same day for a £500 fee.';

/** Validation for the rush delivery amount, mirroring cash.rush-order:
 * positive, whole pounds in £100 steps. Reserves and in-transit checks stay
 * with the command so the message matches what the sim would say. */
export function rushOrderInputError(amountPounds: string): string | null {
  const trimmed = amountPounds.trim();
  if (!/^\d+$/.test(trimmed)) return 'Enter a whole number of pounds.';
  const pounds = Number(trimmed);
  if (!Number.isSafeInteger(pounds) || pounds <= 0) return 'Enter a whole number of pounds.';
  if ((pounds * 100) % 10_000 !== 0) return 'Rush delivery amounts must be multiples of £100.';
  return null;
}

/** The in-transit status line, or null when no rush delivery is riding. */
export function rushInTransitLine(
  rushInTransitPence: number | null,
  arrivalClockText: string | null,
): string | null {
  if (rushInTransitPence === null || arrivalClockText === null) return null;
  return `Rush delivery of ${formatWholePounds(rushInTransitPence)} arriving at ${arrivalClockText}.`;
}

/** Exact tooltip copy for the notice-for-large-withdrawals setting. */
export const NOTICE_TOOLTIP =
  "Withdrawals at or above this amount need a day's notice. The customer books it, you get the cash in, and they collect it tomorrow. A booked withdrawal you can't pay tomorrow is refused, which costs trust. In auto the threshold re-reads the top tenth of balances once a week; type your own and apply to take over, and Use auto hands it back.";

export const NOTICE_NEGATIVE_WARNING =
  "Not enough cash is coming for tomorrow's booked withdrawals. Order or rush cash.";
export const NOTICE_BUSY_WARNING =
  "After bookings, tomorrow's vault is below a busy day's withdrawals.";

export interface CashTomorrowInput {
  vaultCashPence: number;
  /** Pending 08:00 order plus any rush delivery in transit, in pence. */
  arrivingPence: number;
  bookingsDueCount: number;
  bookingsDueTotalPence: number;
  cashRuleEnabled: boolean;
  busyDayWithdrawalsPence: number;
}

export interface CashTomorrowForecast {
  resultPence: number;
  /** The one-line forecast in the pinned display format. */
  text: string;
  /** Extra line shown when the standing cash rule is on; null otherwise. */
  ruleLine: string | null;
  warningText: string | null;
}

/**
 * The Bank panel's "cash tomorrow" forecast: what the vault will hold once
 * today's inbound cash lands and tomorrow's booked withdrawals are paid.
 * Pure arithmetic over snapshot inputs so the panel stays a read-only view.
 */
export function cashTomorrowForecast(input: CashTomorrowInput): CashTomorrowForecast {
  const resultPence = input.vaultCashPence + input.arrivingPence - input.bookingsDueTotalPence;
  const customersWord = input.bookingsDueCount === 1 ? 'customer' : 'customers';
  const text =
    `Cash tomorrow: ${formatWholePounds(input.vaultCashPence)} in the vault, ` +
    `+${formatWholePounds(input.arrivingPence)} arriving, ` +
    `−${formatWholePounds(input.bookingsDueTotalPence)} booked ` +
    `(${input.bookingsDueCount} ${customersWord}) = ${formatWholePounds(resultPence)}.`;
  const ruleLine = input.cashRuleEnabled
    ? 'The standing cash rule will top up at 08:00 to cover bookings.'
    : null;
  let warningText: string | null = null;
  if (resultPence < 0) {
    warningText = NOTICE_NEGATIVE_WARNING;
  } else if (resultPence < input.busyDayWithdrawalsPence) {
    warningText = NOTICE_BUSY_WARNING;
  }
  return { resultPence, text, ruleLine, warningText };
}

/** Parse a whole-pound threshold input into pence; null when not a whole number. */
export function parseNoticeThresholdInput(thresholdPounds: string): number | null {
  const trimmed = thresholdPounds.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const pounds = Number(trimmed);
  if (!Number.isSafeInteger(pounds) || !Number.isSafeInteger(pounds * 100)) return null;
  return pounds * 100;
}

/**
 * Client-side validation mirroring the cash.set-notice-threshold command, so
 * the player sees the problem before the command round-trip. Messages are the
 * command's own rejection reasons.
 */
export function noticeThresholdInputError(
  thresholdPounds: string,
  enabled: boolean,
): string | null {
  if (!enabled) return null;
  const pence = parseNoticeThresholdInput(thresholdPounds);
  if (pence === null) {
    return 'Enter a whole number of pounds.';
  }
  if (pence % 50_000 !== 0) return 'notice threshold must be a multiple of £500';
  if (pence < 200_000) return 'notice threshold must be at least £2,000';
  if (pence > 100_000_000) return 'notice threshold must be at most £1,000,000';
  return null;
}

// ---------------------------------------------------------------------------
// Crisis measures: the daily cash limit
// ---------------------------------------------------------------------------

/** The pre-filled daily limit, labelled "Suggested" in the panel. */
export const SUGGESTED_DAILY_LIMIT_PENCE = 50_000;

export const DAILY_LIMIT_TOOLTIP =
  "Caps how much cash each customer can take out per day. It slows a run, but everyone can see the bank is rationing cash: it damages trust when you turn it on, and nobody opens an account while it's on.";

/** Input validation mirroring cash.set-daily-limit exactly. */
export function dailyLimitInputError(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === '') return 'Enter an amount.';
  const pounds = Number(trimmed);
  if (!Number.isFinite(pounds) || pounds <= 0) return 'Enter an amount in pounds.';
  const pence = Math.round(pounds * 100);
  if (pence < 10_000) return 'The daily limit must be at least £100.';
  if (pence > 1_000_000) return 'The daily limit must be at most £10,000.';
  if (!Number.isSafeInteger(pence) || pence % 10_000 !== 0) {
    return 'The daily limit must be a multiple of £100.';
  }
  return null;
}

/** Parses a pounds input string to pence, or null when invalid. */
export function parseDailyLimitInput(input: string): number | null {
  if (dailyLimitInputError(input) !== null) return null;
  return Math.round(Number(input.trim()) * 100);
}

/** The confirmation word for the trust cost, by economy — never a number. */
export function dailyLimitConfirmWord(condition: 'strong' | 'steady' | 'soft' | 'slump'): string {
  switch (condition) {
    case 'strong':
      return 'a little';
    case 'steady':
      return 'noticeably';
    case 'soft':
      return 'badly';
    case 'slump':
      return 'severely';
  }
}

/** The in-panel confirmation line revealed by the on-toggle. */
export function dailyLimitConfirmationLine(
  condition: 'strong' | 'steady' | 'soft' | 'slump',
): string {
  return `Turn on the daily limit? This will damage trust ${dailyLimitConfirmWord(condition)}.`;
}

/** The status line while the limit is on. */
export function dailyLimitStatusLine(limitPence: number): string {
  return `Daily limit on: ${formatWholePounds(limitPence)} per customer per day. New accounts can't be opened while it's on.`;
}

// ---------------------------------------------------------------------------
// Deposit insight: what unlent deposits cost, and why deposits are moving
// ---------------------------------------------------------------------------

export interface DepositCostView {
  lines: string[];
  carryLine: string | null;
  carryIsWarning: boolean;
}

/** The deposit-cost block text. Amounts are whole pounds; rates to 2dp. */
export function depositCostView(input: {
  totalDepositsPence: number;
  savingsBalancePence: number;
  currentBalancePence: number;
  savingsRateBps: number;
  averageDepositRateBps: number;
  loansOutstandingPence: number;
  unlentDepositsPence: number;
  unlentInReservesPence: number;
  unlentIdleCashPence: number;
  dailyCarryPence: number;
}): DepositCostView {
  const ratePct = (input.savingsRateBps / 100).toFixed(2);
  const avgPct = (input.averageDepositRateBps / 100).toFixed(2);
  const lines = [
    `Deposits: ${formatWholePounds(input.totalDepositsPence)} (savings ${formatWholePounds(input.savingsBalancePence)} at ${ratePct}%, current ${formatWholePounds(input.currentBalancePence)} at 0%). Average cost ${avgPct}%.`,
    `Lent out: ${formatWholePounds(input.loansOutstandingPence)}. Not lent: ${formatWholePounds(input.unlentDepositsPence)} — ${formatWholePounds(input.unlentInReservesPence)} in the reserve account earning 2.00%, ${formatWholePounds(input.unlentIdleCashPence)} as idle cash earning nothing.`,
  ];
  if (input.totalDepositsPence === 0) {
    return { lines, carryLine: 'No deposits yet.', carryIsWarning: false };
  }
  if (input.unlentDepositsPence === 0) {
    return { lines, carryLine: 'Every deposit is lent out.', carryIsWarning: false };
  }
  if (input.dailyCarryPence > 0) {
    return {
      lines,
      carryLine: `Unlent deposits cost you about ${formatWholePounds(input.dailyCarryPence)} a day.`,
      carryIsWarning: true,
    };
  }
  if (input.dailyCarryPence === 0) {
    return { lines, carryLine: 'Unlent deposits roughly break even.', carryIsWarning: false };
  }
  return {
    lines,
    carryLine: `Unlent deposits earn you about ${formatWholePounds(-input.dailyCarryPence)} a day.`,
    carryIsWarning: false,
  };
}

export type MovementFactorWord = 'above' | 'level' | 'below';
export type ServiceWord = 'good' | 'slipping' | 'poor';
export type TrustWord = 'high' | 'middling' | 'low';
export type PushFactor = 'rate' | 'service' | 'trust' | 'none';

/** Rate comparison word: within a tenth of a percent either way is level. */
export function rateComparisonWord(
  playerRateBps: number,
  rivalRateBps: number,
): MovementFactorWord {
  if (playerRateBps > rivalRateBps + 10) return 'above';
  if (playerRateBps < rivalRateBps - 10) return 'below';
  return 'level';
}

/** Service word from the share of customers who gave up or were turned away. */
export function serviceWord(unhappyShare: number): ServiceWord {
  if (unhappyShare < 0.05) return 'good';
  if (unhappyShare < 0.15) return 'slipping';
  return 'poor';
}

/** Trust word bands. */
export function trustWord(trust: number): TrustWord {
  if (trust >= 70) return 'high';
  if (trust >= 40) return 'middling';
  return 'low';
}

export interface DepositMovementView {
  summaryLine: string;
  rateLine: string;
  serviceLine: string;
  trustLine: string;
  pushLine: string;
}

/** The "why deposits are moving" block. The push line names the factor
 * furthest below neutral in its effect on the leaving chance. Price is the
 * leavers' figure, worked out the way the game works out a leaver's price —
 * including any running Castlegate offer — never the joiners' figure, which
 * ignores the offer because Castlegate's own customers are not offered the
 * deal. */
export interface DepositMovementInput {
  savingsOpened: number;
  savingsClosed: number;
  currentOpened: number;
  currentClosed: number;
  paidInPence: number;
  withdrawnPence: number;
  closedPence: number;
  playerRateBps: number;
  rivalRateBps: number;
  rivalOffer: { rateBps: number; endDay: number } | null;
  unhappyShare: number;
  trust: number;
  leaverPriceFactor: number;
  serviceFactor: number;
  trustFactor: number;
}

/** The snapshot-to-input assembly for the movement block, pulled out of the
 * HUD so the wiring itself is testable: the same function the panel renders
 * is the one tests drive from a real controller snapshot. Structurally typed
 * — the controller's snapshot satisfies it without this module importing the
 * controller. */
export function depositMovementInput(snapshot: {
  depositMovement: {
    savings: {
      opened: number;
      closed: number;
      paidInPence: number;
      withdrawnPence: number;
      closedPence: number;
    };
    current: {
      opened: number;
      closed: number;
      paidInPence: number;
      withdrawnPence: number;
      closedPence: number;
    };
    unhappyShare: number;
    leaverPriceFactor: number;
    serviceFactor: number;
    trustFactor: number;
  };
  savingsRateBps: number;
  rivalSavingsRateBps: number;
  rivalOffer: { rateBps: number; endDay: number } | null;
  town: { trust: number };
}): DepositMovementInput {
  return {
    savingsOpened: snapshot.depositMovement.savings.opened,
    savingsClosed: snapshot.depositMovement.savings.closed,
    currentOpened: snapshot.depositMovement.current.opened,
    currentClosed: snapshot.depositMovement.current.closed,
    paidInPence:
      snapshot.depositMovement.savings.paidInPence + snapshot.depositMovement.current.paidInPence,
    withdrawnPence:
      snapshot.depositMovement.savings.withdrawnPence +
      snapshot.depositMovement.current.withdrawnPence,
    closedPence:
      snapshot.depositMovement.savings.closedPence + snapshot.depositMovement.current.closedPence,
    playerRateBps: snapshot.savingsRateBps,
    rivalRateBps: snapshot.rivalSavingsRateBps,
    rivalOffer: snapshot.rivalOffer,
    unhappyShare: snapshot.depositMovement.unhappyShare,
    trust: snapshot.town.trust,
    leaverPriceFactor: snapshot.depositMovement.leaverPriceFactor,
    serviceFactor: snapshot.depositMovement.serviceFactor,
    trustFactor: snapshot.depositMovement.trustFactor,
  };
}

export function depositMovementView(input: DepositMovementInput): DepositMovementView {
  const rateWord = rateComparisonWord(input.playerRateBps, input.rivalRateBps);
  const svcWord = serviceWord(input.unhappyShare);
  const trstWord = trustWord(input.trust);
  const unhappyPct = Math.round(input.unhappyShare * 100);
  const closureClause =
    input.closedPence > 0
      ? `, including ${formatWholePounds(input.closedPence)} from closed accounts`
      : '';
  const summaryLine = `Savings: +${input.savingsOpened} opened, −${input.savingsClosed} closed. Current: +${input.currentOpened} opened, −${input.currentClosed} closed. Customers paid in ${formatWholePounds(input.paidInPence)} and took out ${formatWholePounds(input.withdrawnPence)}${closureClause}.`;
  const rateWordOffer =
    input.rivalOffer === null
      ? null
      : rateComparisonWord(input.playerRateBps, input.rivalOffer.rateBps);
  const rateLine =
    input.rivalOffer === null || rateWordOffer === null
      ? `Your savings rate is ${rateWord === 'level' ? 'level with' : rateWord} Castlegate's.`
      : `Castlegate is offering ${formatRateBps(input.rivalOffer.rateBps)} to new savers until ${formatCalendarDate(input.rivalOffer.endDay)}. Your ${formatRateBps(input.playerRateBps)} is ${
          rateWordOffer === 'level' ? 'level with' : rateWordOffer
        } it${rateWordOffer === 'below' ? ', so your savers may leave for it' : ''}.`;
  const serviceLine = `Service is ${svcWord}: ${unhappyPct}% of customers gave up or were turned away in the last 3 days.`;
  const trustLine = `Trust is ${trstWord}.`;
  // Neutral for each multiplicative factor is 1; the leaving chance grows as
  // the factor falls below 1. The furthest below is doing the most pushing.
  const gaps: Array<[PushFactor, number]> = [
    ['rate', 1 - input.leaverPriceFactor],
    ['service', 1 - input.serviceFactor],
    ['trust', 1 - input.trustFactor],
  ];
  gaps.sort((a, b) => b[1] - a[1]);
  const [worst, gap] = gaps[0]!;
  const closures = input.savingsClosed + input.currentClosed;
  const pushLine =
    closures === 0
      ? 'No customers closed accounts in the last 7 days.'
      : gap <= 0
        ? 'Nothing is pushing savers away right now.'
        : worst === 'service'
          ? 'Most leavers are reacting to service.'
          : worst === 'rate'
            ? input.rivalOffer !== null && input.playerRateBps < input.rivalOffer.rateBps
              ? "Most leavers are reacting to Castlegate's offer."
              : 'Most leavers are reacting to your rate.'
            : 'Most leavers are reacting to trust.';
  return { summaryLine, rateLine, serviceLine, trustLine, pushLine };
}
