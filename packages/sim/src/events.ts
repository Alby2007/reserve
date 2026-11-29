import type { TilePosition } from './grid.js';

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

export type SimEvent =
  | CommandAcceptedEvent
  | CommandRejectedEvent
  | LedgerTransactionPostedEvent
  | WorldTilesChangedEvent
  | WorldItemsChangedEvent
  | StaffUnpaidEvent;
