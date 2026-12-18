import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  getVaultCashBalance,
  step,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command): void {
  applyCommand(world, command);
}

function buildBank(world: World): void {
  for (const command of [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 },
    { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 },
    { type: 'build.door', x: 4, y: 7 },
    { type: 'build.vault-door', x: 7, y: 4 },
    { type: 'build.door', x: 16, y: 5 },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east' },
    { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' },
    { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' },
    { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' },
    { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' },
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault' },
    { type: 'room.assign', x: 16, y: 3, roomType: 'office' },
    { type: 'staff.hire', role: 'teller' },
    { type: 'staff.hire', role: 'teller' },
    { type: 'service.set', service: 'current', enabled: true },
    // These tests pin refusal accounting, not cash management: a branch in
    // auto cash would simply reorder at 08:00 and never be unable to pay.
    { type: 'cash.set-policy', enabled: false, minVaultPence: 0, maxVaultPence: 0 },
    { type: 'cash.order', amount: 3_000_000 },
    { type: 'branch.open' },
  ] as Command[]) {
    send(world, command);
  }
}

function stepDays(world: World, days: number): void {
  const target = world.tick + days * 1440;
  while (world.tick < target) step(world);
}

describe('unstaffed counters are not refused withdrawals', () => {
  it('firing all tellers counts withdrawal failures as refused AND turned away', () => {
    // Pins the trap prevention: shut doors are refusing to pay. If unstaffed
    // failures counted only as turned away, a player could fire every teller
    // mid-run and trap deposits at no trust cost.
    const world = createWorld({ seed: 9 });
    buildBank(world);
    stepDays(world, 10);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);
    for (const staff of [...world.branches[0].staff]) {
      if (staff.role === 'teller') {
        send(world, { type: 'staff.fire', staffId: staff.id });
      }
    }
    stepDays(world, 5);
    const refusals =
      world.customerFiguresYesterday.withdrawalsRefused +
      world.customerFiguresToday.withdrawalsRefused;
    const turnedAway =
      world.customerFiguresYesterday.turnedAway + world.customerFiguresToday.turnedAway;
    expect(refusals).toBeGreaterThan(0);
    expect(turnedAway).toBeGreaterThan(0);
  });

  it('a staffed counter that cannot pay still counts as refused', () => {
    const world = createWorld({ seed: 9 });
    buildBank(world);
    stepDays(world, 10);
    // Drain the vault so staffed counters cannot pay.
    const branch = world.branches[0];
    const vaultCash = getVaultCashBalance(world, branch);
    if (vaultCash > 0) {
      send(world, { type: 'cash.collect', amount: vaultCash, branchId: branch.id });
    }
    let sawRefusal = false;
    const target = world.tick + 8 * 1440;
    while (world.tick < target && !sawRefusal) {
      step(world);
      if (world.customerFiguresToday.withdrawalsRefused > 0) sawRefusal = true;
    }
    expect(sawRefusal).toBe(true);
  });
});
