import { describe, expect, it } from 'vitest';

import { toMoney, type SimEvent } from '@reserve/sim';
import { GameController } from '../packages/game/src/gameController';

function refresh(controller: GameController): void {
  (controller as unknown as { snapshot: unknown }).snapshot = (
    controller as unknown as { createSnapshot: () => unknown }
  ).createSnapshot();
}

function noteCashPolicyEvent(controller: GameController, events: SimEvent[]): void {
  (
    controller as unknown as { noteCashPolicyEvent: (events: SimEvent[]) => void }
  ).noteCashPolicyEvent(events);
}

function autoBandEvent(): SimEvent {
  return {
    type: 'cash.policy-auto-band',
    tick: 0,
    branchId: 'branch-1',
    minVaultPence: toMoney(500_000),
    maxVaultPence: toMoney(1_000_000),
    busiestDayPence: toMoney(482_003),
  };
}

function collectEvent(): SimEvent {
  return {
    type: 'cash.policy-collect',
    tick: 0,
    branchId: 'branch-1',
    amountPence: toMoney(100_000),
    targetPence: toMoney(700_000),
    drawerRefillPence: toMoney(0),
    guardKeptPence: toMoney(0),
  };
}

describe('cash policy controller messages', () => {
  it('shows the band move when it is the only event', () => {
    const controller = new GameController(11);
    noteCashPolicyEvent(controller, [autoBandEvent()]);
    refresh(controller);
    expect(controller.getSnapshot().lastMessage?.text).toBe(
      'Standing cash rule: band moved to £5,000.00 to £10,000.00 (busiest day £4,820.03).',
    );
  });

  it('keeps the band move visible when a shipment fires in the same batch', () => {
    // The weekly re-read runs before the standing rule in the same 08:00
    // cycle, so the band move and the collect it triggers arrive together.
    // Writing them as two messages overwrote the move in the same frame.
    const controller = new GameController(11);
    noteCashPolicyEvent(controller, [autoBandEvent(), collectEvent()]);
    refresh(controller);
    const text = controller.getSnapshot().lastMessage?.text ?? '';
    expect(text).toContain('band moved to £5,000.00 to £10,000.00');
    expect(text).toContain('collected £1,000.00');
  });

  it('shows the ordinary shipment message when the band does not move', () => {
    const controller = new GameController(11);
    noteCashPolicyEvent(controller, [collectEvent()]);
    refresh(controller);
    expect(controller.getSnapshot().lastMessage?.text).toContain('collected £1,000.00');
  });
});
