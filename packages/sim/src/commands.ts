import type { CommandRejectedEvent, SimEvent } from './events.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import { isMoneyValue, toMoney } from './money.js';
import type { World } from './world.js';

export interface DebugSpendCommand {
  type: 'debug.spend';
  amount: number;
}

export type Command = DebugSpendCommand;

function rejection(world: World, commandType: string, reason: string): CommandRejectedEvent {
  return { type: 'command.rejected', tick: world.tick, commandType, reason };
}

function commandTypeOf(command: unknown): string {
  if (typeof command !== 'object' || command === null || !('type' in command)) {
    return 'unknown';
  }

  const type = command.type;
  return typeof type === 'string' ? type : 'unknown';
}

export function applyCommand(world: World, command: Command): SimEvent[] {
  const commandType = commandTypeOf(command);

  if (typeof command !== 'object' || command === null || command.type !== 'debug.spend') {
    return [rejection(world, commandType, `unknown command: ${commandType}`)];
  }

  if (!isMoneyValue(command.amount) || command.amount <= 0) {
    return [
      rejection(world, commandType, 'spend amount must be a positive integer number of pence'),
    ];
  }

  const amount = toMoney(command.amount);
  const result = postTransaction(world.ledger, world.tick, 'Debug spend', [
    { accountId: ACCOUNT_IDS.miscellaneousExpense, amount },
    { accountId: ACCOUNT_IDS.cash, amount: toMoney(0 - amount) },
  ]);

  if (!result.ok) {
    return [rejection(world, commandType, result.reason)];
  }

  return [
    {
      type: 'ledger.transaction-posted',
      tick: world.tick,
      transactionId: result.transaction.id,
      description: result.transaction.description,
    },
    { type: 'command.accepted', tick: world.tick, commandType },
  ];
}
