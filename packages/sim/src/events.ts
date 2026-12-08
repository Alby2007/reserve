import type { TilePosition } from './grid.js';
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
}

export interface CashPolicyOrderEvent {
  type: 'cash.policy-order';
  tick: number;
  branchId: string;
  requestedPence: Money;
  orderedPence: Money;
  shortfallPence: Money;
  targetPence: Money;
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

export type SimEvent =
  | CommandAcceptedEvent
  | CommandRejectedEvent
  | LedgerTransactionPostedEvent
  | WorldTilesChangedEvent
  | WorldItemsChangedEvent
  | StaffUnpaidEvent
  | StaffCandidatePoolEvent
  | CashPolicyCollectEvent
  | CashPolicyOrderEvent
  | ReservesBorrowedEvent
  | ReservesRepaidEvent;
