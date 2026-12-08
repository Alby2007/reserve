import { it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import {
  applyCommand,
  createWorld,
  getActiveBranch,
  step,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';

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
    { type: 'cash.order', amount: 3_000_000 },
    { type: 'branch.open' },
    { type: 'cash.set-notice-threshold', enabled: true, thresholdPence: 200_000 },
  ] as Command[]) {
    applyCommand(world, command);
  }
}

it('probe leaver arrival timing', () => {
  const world = createWorld({ seed: 9 });
  buildBank(world);
  const stepDays = (n: number) => {
    const target = world.tick + n * 1440;
    while (world.tick < target) step(world);
  };
  stepDays(8);
  const branch = getActiveBranch(world);
  const account = world.savingsAccounts[0]!;
  account.balance = 5_000_000 as never;
  account.leaving = true;
  const accountId = account.id;
  const lines: string[] = [];
  lines.push(`planted day ${worldTimeAtTick(world.tick).day}, account leaving=${account.leaving}`);
  // watch midnight scheduling
  let lastDay = worldTimeAtTick(world.tick).day;
  const end = world.tick + 12 * 1440;
  while (world.tick < end) {
    step(world);
    const day = worldTimeAtTick(world.tick).day;
    if (day !== lastDay) {
      const pv = world.town.pendingVisits.filter((v) => v.accountId === accountId);
      const bk = branch.withdrawalBookings.find((b) => b.accountId === accountId);
      const inBank = branch.customers.some((c) => c.accountId === accountId);
      lines.push(
        `day ${day}: pending ${pv.map((v) => `${v.kind}@${v.minute}`).join('/') || 'none'} booking ${bk ? 'yes' : 'no'} inBank ${inBank} leaving ${account.leaving}`,
      );
      lastDay = day;
      if (bk) break;
    }
  }
  writeFileSync('.artifacts/probe-b3.txt', lines.join('\n'));
  expect(true).toBe(true);
}, 240000);
