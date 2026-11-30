import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getReservesBalance,
  step,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  applyCommand(world, command);
}

function fundedBank(seed: number): World {
  const world = createWorld({ seed, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 8, height: 7 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'build.foundation', x: 11, y: 1, width: 9, height: 7 });
  send(world, { type: 'build.door', x: 12, y: 7 });
  send(world, { type: 'build.foundation', x: 22, y: 1, width: 6, height: 6 });
  send(world, { type: 'build.vault-door', x: 24, y: 6 });
  for (let x = 2; x <= 8; x += 2) {
    send(world, { type: 'item.place', itemType: 'teller-counter', x, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x, y: 3, facing: 'south' });
  }
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 2, facing: 'north' });
  for (const dx of [13, 16]) {
    send(world, { type: 'item.place', itemType: 'desk', x: dx, y: 3, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: dx, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: dx, y: 2, facing: 'south' });
  }
  send(world, { type: 'item.place', itemType: 'safe', x: 24, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'safe', x: 25, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 4, y: 3, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 15, y: 4, roomType: 'office' });
  send(world, { type: 'room.assign', x: 24, y: 3, roomType: 'vault' });
  for (let index = 0; index < 2; index += 1) send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'staff.hire', role: 'loan-officer' });
  send(world, { type: 'staff.hire', role: 'loan-officer' });
  return world;
}

it('measures 56-day scenarios', () => {
  const lines: string[] = [];
  for (const strictness of ['strict', 'normal', 'loose'] as const) {
    const world = fundedBank(11);
    send(world, { type: 'loans.set-strictness', strictness });
    const totals = { approved: 0, lent: 0, principal: 0, interest: 0, writtenOff: 0, defaults: 0 };
    for (let tick = 0; tick < 1440 * 56; tick += 1) {
      step(world);
      if (worldTimeAtTick(world.tick).minuteOfDay === 0) {
        const yesterday = world.lendingFiguresYesterday;
        totals.approved += yesterday.approved;
        totals.lent += yesterday.amountLent;
        totals.principal += yesterday.principalRepaid;
        totals.interest += yesterday.interestReceived;
        totals.writtenOff += yesterday.amountWrittenOff;
        totals.defaults += yesterday.defaults;
      }
    }
    const interest = -(world.ledger.balances[ACCOUNT_IDS.loanInterestIncome] ?? 0);
    const writtenOff = world.ledger.balances[ACCOUNT_IDS.loanLosses] ?? 0;
    lines.push(
      `${strictness}: approved=${totals.approved} lent=£${(totals.lent / 100).toFixed(0)} interest=£${(interest / 100).toFixed(2)} writeoffs=£${(writtenOff / 100).toFixed(2)} net=£${((interest - writtenOff) / 100).toFixed(2)} reserves=£${(getReservesBalance(world) / 100).toFixed(2)} activeLoans=${world.loans.length} defaults=${totals.defaults}`,
    );
  }
  writeFileSync('scenario-out.txt', lines.join('
'));
}, 120000);
