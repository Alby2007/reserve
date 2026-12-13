import { describe, expect, it } from 'vitest';

import { breakageWarningText } from '../packages/game/src/previewText';
import { toMoney, type Item, type WorkstationBreakage } from '@reserve/sim';

function item(type: Item['type'], id: string): Item {
  return { id, type, x: 4, y: 4, facing: 'east', bookValue: toMoney(1) };
}

function breakage(
  kind: WorkstationBreakage['kind'],
  reasons: string[],
  id = 'item-1',
): WorkstationBreakage {
  return { kind, item: item(kind === 'counter' ? 'teller-counter' : 'desk', id), reasons };
}

describe('breakage warning cursor text', () => {
  it('names the counter and the most specific reason for a single breakage', () => {
    const text = breakageWarningText([
      breakage('counter', [
        'banking hall is not valid',
        'customer side is not reachable by customers',
      ]),
    ]);
    expect(text).toBe('Stops a counter working: customer side is not reachable by customers');
  });

  it('uses the sole reason when there is only one', () => {
    expect(breakageWarningText([breakage('counter', ['not in a banking hall'])])).toBe(
      'Stops a counter working: not in a banking hall',
    );
  });

  it('uses the loan desk noun for desks', () => {
    expect(
      breakageWarningText([breakage('desk', ['chair behind the desk is not reachable at all'])]),
    ).toBe('Stops a loan desk working: chair behind the desk is not reachable at all');
  });

  it('gives the count and the first reason when it breaks more than one', () => {
    const text = breakageWarningText([
      breakage('counter', ['customer side is not reachable by customers'], 'item-1'),
      breakage('counter', ['its chair is already in use'], 'item-2'),
    ]);
    expect(text).toBe('Stops 2 counters working: customer side is not reachable by customers');
  });

  it('falls back to the generic noun for mixed kinds', () => {
    const text = breakageWarningText([
      breakage('counter', ['customer side is not reachable by customers'], 'item-1'),
      breakage('desk', ['chair behind the desk is not reachable at all'], 'item-2'),
    ]);
    expect(text).toBe('Stops 2 workstations working: customer side is not reachable by customers');
  });
});
