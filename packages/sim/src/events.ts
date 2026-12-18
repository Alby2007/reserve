import type { TilePosition } from './grid.js';
import type { Livelihood } from './livelihoods.js';
import type { Money } from './money.js';

export interface CommandAcceptedEvent {
  type: 'command.accepted';
  tick: number;
  commandType: string;
}

export interface CommandRejectedEvent {
  type: 'command.rejected';
  tick: number;
  commandType: string;
  reason: string;
}

export interface LedgerTransactionPostedEvent {
  type: 'ledger.transaction-posted';
  tick: number;
  transactionId: string;
  description: string;
}

export interface WorldTilesChangedEvent {
  type: 'world.tiles-changed';
  tick: number;
  tiles: TilePosition[];
}

export interface WorldItemsChangedEvent {
  type: 'world.items-changed';
  tick: number;
  tiles: TilePosition[];
}

export interface StaffUnpaidEvent {
  type: 'staff.unpaid';
  tick: number;
  staffId: string;
  staffName: string;
}

export interface StaffCandidatePoolEvent {
  type: 'staff.candidate-arrived' | 'staff.candidate-passed' | 'staff.candidate-left';
  tick: number;
  candidateId: string;
  name: string;
  role: 'teller' | 'loan-officer';
}

export interface CashPolicyCollectEvent {
  type: 'cash.policy-collect';
  tick: number;
  branchId: string;
  amountPence: Money;
  targetPence: Money;
  /** Cash the busy-day guard stopped from being swept out of the vault. */
  guardKeptPence: Money;
  /** Cash the morning drawer refills are expected to draw after this decision. */
  drawerRefillPence: Money;
}

export interface CashPolicyOrderEvent {
  type: 'cash.policy-order';
  tick: number;
  branchId: string;
  requestedPence: Money;
  orderedPence: Money;
  shortfallPence: Money;
  targetPence: Money;
  /** Extra cash ordered because the busy-day guard raised the target. */
  guardAddedPence: Money;
  /** Cash the morning drawer refills are expected to draw after this decision. */
  drawerRefillPence: Money;
  /** Binding constraint when the order cannot reach its target. */
  shortfallReason: 'reserves' | 'vault-space' | 'no-safe' | null;
}

export interface CashPolicyAutoBandEvent {
  type: 'cash.policy-auto-band';
  tick: number;
  branchId: string;
  minVaultPence: Money;
  maxVaultPence: Money;
  /** The busiest of the last seven completed days' counter withdrawals the
   * band was read from - zero when the floor band applied. */
  busiestDayPence: Money;
}

export interface CashDailyLimitSetEvent {
  type: 'cash.daily-limit-set';
  tick: number;
  enabled: boolean;
  limitPence: Money;
  trustCostApplied: boolean;
}

export interface ReservesBorrowedEvent {
  type: 'reserves.borrowed';
  tick: number;
  amountPence: Money;
  /** Total owed after this draw, including it. */
  owedPence: Money;
  /** Trust actually removed by stigma on this draw (first draw of an episode
   * only, clamped at zero trust); zero on later draws and in strong/steady
   * economies. */
  trustCostApplied: number;
}

export interface ReservesRepaidEvent {
  type: 'reserves.repaid';
  tick: number;
  amountPence: Money;
  /** Total still owed after this repayment. */
  owedPence: Money;
}

export interface CashRushOrderedEvent {
  type: 'cash.rush-ordered';
  tick: number;
  branchId: string;
  amountPence: Money;
  feePence: Money;
  arrivesAtTick: number;
}

/** Cash physically landed in a vault from a shipment. Emitted for manual
 * 08:00 order deliveries and same-day rush arrivals; the standing cash rule
 * keeps its own policy events. */
export interface CashDeliveredEvent {
  type: 'cash.delivered';
  tick: number;
  branchId: string;
  amountPence: Money;
  source: 'order' | 'rush';
}

export interface WithdrawalBookedEvent {
  type: 'withdrawal.booked';
  tick: number;
  branchId: string;
  accountId: string;
  amountPence: number;
  collectDay: number;
}

export interface WithdrawalCollectedEvent {
  type: 'withdrawal.collected';
  tick: number;
  branchId: string;
  accountId: string;
  amountPence: number;
}

export interface LoanWrittenOffEvent {
  type: 'loan.written-off';
  tick: number;
  count: number;
  totalWrittenOffPence: Money;
}

/** Talk in town that one livelihood group may be in trouble. */
export interface LivelihoodRumourEvent {
  type: 'livelihood.rumour';
  tick: number;
  day: number;
  group: Livelihood;
  lineIndex: number;
}

/** The news is real: a downturn hits one livelihood group. */
export interface LivelihoodShockEvent {
  type: 'livelihood.shock';
  tick: number;
  day: number;
  group: Livelihood;
  lineIndex: number;
}

/** The talk came to nothing. */
export interface LivelihoodRumourFadedEvent {
  type: 'livelihood.rumour-faded';
  tick: number;
  day: number;
  group: Livelihood;
  lineIndex: number;
}

export interface RegulatorWarnedEvent {
  type: 'regulator.warned';
  tick: number;
  day: number;
  ownMoneyPence: Money;
  amountLentPence: Money;
}

export interface RegulatorNoticeServedEvent {
  type: 'regulator.notice-served';
  tick: number;
  day: number;
  deadlineDay: number;
  repeat: boolean;
  ownMoneyPence: Money;
  amountLentPence: Money;
}

export interface RegulatorNoticeLiftedEvent {
  type: 'regulator.notice-lifted';
  tick: number;
  day: number;
  ownMoneyPence: Money;
  amountLentPence: Money;
}

export interface RegulatorClosedEvent {
  type: 'regulator.closed';
  tick: number;
  day: number;
  ownMoneyPence: Money;
  amountLentPence: Money;
}

export interface StaffQuitEvent {
  type: 'staff.quit';
  tick: number;
  staffId: string;
  staffName: string;
  unpaidDays: number;
}

export interface InsolvencyWarnedEvent {
  type: 'insolvency.warned';
  tick: number;
  day: number;
  deadlineDay: number;
  netWorthPence: Money;
  owesMoreThanOwns: boolean;
  missedWage: boolean;
  missedWithdrawal: boolean;
}

export interface InsolvencyLiftedEvent {
  type: 'insolvency.lifted';
  tick: number;
  day: number;
  netWorthPence: Money;
}

export interface InsolvencyAdministrationEvent {
  type: 'insolvency.administration';
  tick: number;
  day: number;
  netWorthPence: Money;
}

export interface LenderRolledOverEvent {
  type: 'lender.rolled-over';
  tick: number;
  day: number;
  owedPence: Money;
  dueDay: number;
}

export interface LenderCalledEvent {
  type: 'lender.called';
  tick: number;
  day: number;
  amountPence: Money;
  deadlineDay: number;
  reason: 'shortfall' | 'insolvent';
}

export interface LenderCallMetEvent {
  type: 'lender.call-met';
  tick: number;
  day: number;
  owedPence: Money;
  /** The new due day, or null when nothing is left owed and the episode ends. */
  dueDay: number | null;
}

export interface LenderLoansTakenEvent {
  type: 'lender.loans-taken';
  tick: number;
  day: number;
  loansTaken: number;
  /** Debt cleared by the loans taken (security value applied to the call). */
  clearedPence: Money;
  /** Net worth lost: the loans' outstanding amount less what they cleared or paid out. */
  lostPence: Money;
  /** Surplus from the last loan taken, paid into reserves. */
  surplusPence: Money;
  /** What is still owed to the central bank after the taking. */
  owedPence: Money;
  /** The call amount that no loans were left to cover. */
  stillUnpaidPence: Money;
  /** The next due day for what is still owed, or null when nothing is. */
  dueDay: number | null;
}

export type SimEvent =
  | CommandAcceptedEvent
  | CommandRejectedEvent
  | LedgerTransactionPostedEvent
  | WorldTilesChangedEvent
  | WorldItemsChangedEvent
  | StaffUnpaidEvent
  | StaffQuitEvent
  | StaffCandidatePoolEvent
  | CashDailyLimitSetEvent
  | CashPolicyCollectEvent
  | CashRushOrderedEvent
  | CashDeliveredEvent
  | WithdrawalBookedEvent
  | WithdrawalCollectedEvent
  | CashPolicyOrderEvent
  | CashPolicyAutoBandEvent
  | ReservesBorrowedEvent
  | ReservesRepaidEvent
  | LoanWrittenOffEvent
  | RegulatorWarnedEvent
  | RegulatorNoticeServedEvent
  | RegulatorNoticeLiftedEvent
  | RegulatorClosedEvent
  | InsolvencyWarnedEvent
  | InsolvencyLiftedEvent
  | InsolvencyAdministrationEvent
  | LenderRolledOverEvent
  | LenderCalledEvent
  | LenderCallMetEvent
  | LenderLoansTakenEvent
  | LivelihoodRumourEvent
  | LivelihoodShockEvent
  | LivelihoodRumourFadedEvent;
