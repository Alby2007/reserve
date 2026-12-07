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

export type SimEvent =
  | CommandAcceptedEvent
  | CommandRejectedEvent
  | LedgerTransactionPostedEvent
  | WorldTilesChangedEvent
  | WorldItemsChangedEvent
  | StaffUnpaidEvent
  | StaffCandidatePoolEvent
  | CashPolicyCollectEvent
  | CashPolicyOrderEvent;
