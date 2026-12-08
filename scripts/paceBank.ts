import { applyCommand, type Command, type StaffProfile, type World } from '@reserve/sim';

export function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`${command.type} ${JSON.stringify(command)}: ${rejection.reason}`);
  }
}

export interface PaceBankOptions {
  /** Defaults to the pace harness staffing: two tellers, or three with current accounts. */
  tellerCount?: number;
  /** Add the rear applicant chair required by the current loan-desk seating rules. */
  completeLoanDesk?: boolean;
  /** Measurement-only profile applied to every hired teller. */
  tellerProfile?: StaffProfile | undefined;
}

/** The full command list for a working pace bank, in application order.
 *  Extracted so replay tests can record exactly what the harness applies. */
export function paceBankCommands(withCurrent: boolean, options: PaceBankOptions = {}): Command[] {
  const branchId = 'branch-1';
  const commands: Command[] = [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 9, branchId },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5, branchId },
    {
      type: 'build.foundation',
      x: 14,
      y: 1,
      width: withCurrent ? 10 : 8,
      height: withCurrent ? 7 : 5,
      branchId,
    },
    { type: 'build.door', x: 5, y: 9, branchId },
    { type: 'build.vault-door', x: 7, y: 4, branchId },
    { type: 'build.door', x: 16, y: withCurrent ? 7 : 5, branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east', branchId },
  ];
  if (options.completeLoanDesk === true) {
    commands.push({
      type: 'item.place',
      itemType: 'chair',
      x: 15,
      y: 4,
      facing: 'north',
      branchId,
    });
  }
  commands.push(
    { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall', branchId },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'north', branchId },
  );
  if (withCurrent) {
    commands.push(
      { type: 'item.place', itemType: 'teller-counter', x: 4, y: 6, facing: 'east', branchId },
      { type: 'item.place', itemType: 'chair', x: 5, y: 6, facing: 'east', branchId },
    );
    for (let y = 2; y <= 6; y += 1) {
      for (let x = 18; x <= 22; x += 1) {
        commands.push({
          type: 'item.place',
          itemType: 'filing-cabinet',
          x,
          y,
          facing: 'north',
          branchId,
        });
      }
    }
  } else {
    commands.push(
      { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 3, facing: 'north', branchId },
      { type: 'item.place', itemType: 'filing-cabinet', x: 18, y: 3, facing: 'north', branchId },
      { type: 'item.place', itemType: 'filing-cabinet', x: 20, y: 2, facing: 'north', branchId },
      { type: 'item.place', itemType: 'filing-cabinet', x: 20, y: 3, facing: 'north', branchId },
      { type: 'item.place', itemType: 'filing-cabinet', x: 20, y: 4, facing: 'north', branchId },
    );
  }
  commands.push(
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault', branchId },
    { type: 'room.assign', x: 16, y: 3, roomType: 'office', branchId },
  );
  const tellerCount = options.tellerCount ?? (withCurrent ? 3 : 2);
  for (let index = 0; index < tellerCount; index += 1) {
    commands.push(
      options.tellerProfile === undefined
        ? { type: 'staff.hire', role: 'teller', branchId }
        : { type: 'staff.hire', role: 'teller', branchId, profile: options.tellerProfile },
    );
  }
  commands.push({ type: 'branch.open', branchId });
  return commands;
}

export function buildPaceBank(
  world: World,
  withCurrent: boolean,
  options: PaceBankOptions = {},
): void {
  for (const command of paceBankCommands(withCurrent, options)) send(world, command);
}
