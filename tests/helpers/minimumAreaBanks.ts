import { createWorld, type World } from '@reserve/sim';
import { send } from './m5Branches.js';

export type UndersizedRoomType = 'banking-hall' | 'vault' | 'office';

/**
 * Builds an otherwise complete opening bank. When roomType is supplied, that
 * room is enclosed and equipped but below its minimum interior-tile count.
 */
export function minimumAreaBankWorld(roomType?: UndersizedRoomType): World {
  const world = createWorld({ seed: 7, startingCash: 80_000_000 });

  if (roomType === 'banking-hall') {
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
    send(world, { type: 'build.foundation', x: 5, y: 2, width: 5, height: 4 });
    send(world, { type: 'build.door', x: 3, y: 5 });
    send(world, { type: 'build.vault-door', x: 5, y: 3 });
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 2, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 2, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 4, facing: 'north' });
    send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
    send(world, { type: 'room.assign', x: 7, y: 4, roomType: 'vault' });
  } else {
    const vaultWidth = roomType === 'vault' ? 4 : 5;
    const vaultHeight = roomType === 'vault' ? 3 : 4;
    const safeY = roomType === 'vault' ? 3 : 4;
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 6 });
    send(world, { type: 'build.foundation', x: 7, y: 2, width: vaultWidth, height: vaultHeight });
    send(world, { type: 'build.door', x: 4, y: 6 });
    send(world, { type: 'build.vault-door', x: 7, y: 3 });
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'safe', x: 9, y: safeY, facing: 'north' });
    send(world, { type: 'room.assign', x: 4, y: 3, roomType: 'banking-hall' });
    send(world, { type: 'room.assign', x: 9, y: safeY, roomType: 'vault' });
  }

  const officeWidth = roomType === 'office' ? 5 : 6;
  const officeHeight = roomType === 'office' ? 5 : 6;
  send(world, { type: 'build.foundation', x: 13, y: 1, width: officeWidth, height: officeHeight });
  send(world, { type: 'build.door', x: 15, y: officeHeight });
  send(world, { type: 'item.place', itemType: 'desk', x: 14, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 15, y: 3, roomType: 'office' });
  send(world, { type: 'staff.hire', role: 'teller' });
  return world;
}

/** Adds compliant replacement rooms in the lower half of the same plot. */
export function buildReplacementMinimumAreaRooms(world: World): void {
  send(world, { type: 'build.foundation', x: 1, y: 10, width: 7, height: 6 });
  send(world, { type: 'build.foundation', x: 7, y: 11, width: 5, height: 4 });
  send(world, { type: 'build.foundation', x: 13, y: 10, width: 6, height: 6 });
  send(world, { type: 'build.door', x: 4, y: 15 });
  send(world, { type: 'build.vault-door', x: 7, y: 12 });
  send(world, { type: 'build.door', x: 15, y: 15 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 12, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 12, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 13, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 14, y: 11, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 12, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 11, facing: 'north' });
  send(world, { type: 'room.assign', x: 4, y: 12, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 9, y: 13, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 15, y: 12, roomType: 'office' });
}
