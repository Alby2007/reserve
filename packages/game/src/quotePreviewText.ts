import { formatMoney, type CommandQuote, type Command } from '@reserve/sim';

type QuoteSuccess = Extract<CommandQuote, { ok: true }>;

/**
 * Cursor preview text for a successful command quote.
 * Removal commands surface their refund/write-off split honestly, and bulldozing
 * items appends the destruction count so the hidden item loss is visible.
 */
export function formatQuotePreviewText(command: Command, quote: QuoteSuccess): string {
  if (command.type === 'room.assign') {
    return 'Assign';
  }
  if (command.type === 'room.clear') {
    return 'Clear';
  }

  let text: string;
  if (quote.cost > 0) {
    text = `Cost ${formatMoney(quote.cost)}`;
  } else if (quote.refund > 0 && quote.writeOff > 0) {
    text = `Refund ${formatMoney(quote.refund)}, write-off ${formatMoney(quote.writeOff)}`;
  } else if (quote.writeOff > 0) {
    text = `No refund, write-off ${formatMoney(quote.writeOff)}`;
  } else if (quote.refund > 0) {
    text = `Refund ${formatMoney(quote.refund)}`;
  } else {
    text = 'No cost';
  }

  if (command.type === 'build.bulldoze' && quote.removedItemCount > 0) {
    const count = quote.removedItemCount;
    text += count === 1 ? ', destroys 1 item' : `, destroys ${count} items`;
  }
  return text;
}
