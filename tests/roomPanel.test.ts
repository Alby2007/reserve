import { describe, expect, it } from 'vitest';

import {
  roomPanelLeftTop,
  roomPanelModel,
  roomPanelSide,
} from '../packages/game/src/roomPanelModel';
import {
  applyCommand,
  createWorld,
  getRooms,
  type Command,
  type RoomEvaluation,
  type World,
} from '@reserve/sim';

function hoveredOffice(): RoomEvaluation {
  return {
    roomType: 'office',
    tiles: [{ x: 2, y: 2 }],
    valid: false,
    requirements: [
      { code: 'desk-present', text: 'The room contains a desk.', met: false },
      { code: 'chair-present', text: 'The room contains a chair.', met: true },
    ],
    unmetRequirements: [{ code: 'desk-present', text: 'The room contains a desk.' }],
  };
}

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function undersizedOfficeEvaluation(): RoomEvaluation {
  const world = createWorld({ seed: 5, width: 10, height: 10 });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 3, y: 5 });
  send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'office' });
  const office = getRooms(world.branches[0]).find((room) => room.roomType === 'office');
  if (office === undefined) throw new Error('missing office evaluation');
  return office;
}

describe('room panel model', () => {
  it('shows the live hovered-room checklist even when another room tool is selected', () => {
    const model = roomPanelModel('room-vault', hoveredOffice());
    expect(model?.title).toBe('Office invalid');
    expect(model?.rows).toEqual([
      { met: false, text: 'The room contains a desk.' },
      { met: true, text: 'The room contains a chair.' },
    ]);
  });

  it('shows neutral selected-room requirements away from assigned rooms', () => {
    const model = roomPanelModel('room-office', null);
    expect(model?.title).toBe('Office requirements');
    expect(model?.rows.every((row) => row.met === null)).toBe(true);
    expect(
      model?.rows.some((row) => row.text.includes('orthogonally next to a reachable desk')),
    ).toBe(true);
  });

  it.each([
    ['room-banking-hall', 'The room has an area of at least 20 interior tiles.'],
    ['room-vault', 'The room has an area of at least 6 interior tiles.'],
    ['room-office', 'The room has an area of at least 16 interior tiles.'],
  ] as const)('shows the static minimum-area line for %s', (tool, text) => {
    const model = roomPanelModel(tool, null);
    expect(model?.rows).toContainEqual({ met: null, text });
    expect(model?.rows.findIndex((row) => row.text === text)).toBeGreaterThan(
      model?.rows.findIndex((row) => row.text === 'Every room tile is fully floored.') ?? -1,
    );
    expect(model?.rows.findIndex((row) => row.text === text)).toBeLessThan(
      model?.rows.findIndex(
        (row) => row.text === 'At least one of each required item is reachable from outside.',
      ) ?? Number.MAX_SAFE_INTEGER,
    );
  });

  it('shows the sim-generated live count for a hovered undersized room', () => {
    const model = roomPanelModel('room-vault', undersizedOfficeEvaluation());
    expect(model?.title).toBe('Office invalid');
    expect(model?.rows).toContainEqual({
      met: false,
      text: 'The room has an area of at least 16 interior tiles (currently 9).',
    });
  });

  it('keeps the panel horizontally clear of the cursor at 800 px wide', () => {
    const panelWidth = 320;
    for (let pointerX = 0; pointerX <= 800; pointerX += 1) {
      const side = roomPanelSide(pointerX, 800, panelWidth);
      const panelLeft = side === 'left' ? 9.6 : 800 - panelWidth - 9.6;
      const panelRight = panelLeft + panelWidth;
      expect(pointerX < panelLeft || pointerX > panelRight).toBe(true);
    }
  });
});

describe('inside-foundation popup rows', () => {
  it.each(['room-banking-hall', 'room-vault', 'room-office'] as const)(
    'shows the static foundation line for %s between floored and minimum-area rows',
    (tool) => {
      const model = roomPanelModel(tool, null);
      const text = 'The room is within a building foundation.';
      expect(model?.rows).toContainEqual({ met: null, text });
      const index = model?.rows.findIndex((row) => row.text === text) ?? -1;
      const flooredIndex =
        model?.rows.findIndex((row) => row.text === 'Every room tile is fully floored.') ?? -1;
      expect(index).toBeGreaterThan(flooredIndex);
      expect(index).toBeLessThan(
        model?.rows.findIndex((row) => row.text.includes('an area of at least')) ?? 999,
      );
    },
  );

  it('shows the live count text for a hovered mixed-foundation room', () => {
    const world = createWorld({ seed: 5, width: 12, height: 10 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 9, height: 7 });
    send(world, { type: 'build.bulldoze', x: 2, y: 2, width: 3, height: 1 });
    send(world, { type: 'build.floor', x: 2, y: 2, width: 3, height: 1 });
    send(world, { type: 'room.assign', x: 5, y: 4, roomType: 'office' });
    const office = getRooms(world.branches[0]).find((room) => room.roomType === 'office');
    if (office === undefined) throw new Error('missing office evaluation');
    const model = roomPanelModel('room-office', office);
    expect(model?.rows).toContainEqual({
      met: false,
      text: 'The room is within a building foundation (currently 32 of 35 tiles).',
    });
  });
});

describe('room popup yielding to the opening checklist card', () => {
  it('uses the default top offset when the card is absent after opening', () => {
    expect(roomPanelLeftTop(null)).toBe('9.6px');
  });

  it('positions the popup below the expanded card bottom edge with a margin', () => {
    expect(roomPanelLeftTop(180)).toBe('188px');
    expect(roomPanelLeftTop(120)).toBe('128px');
  });

  it('never positions the popup above the default offset', () => {
    expect(roomPanelLeftTop(0)).toBe('9.6px');
    expect(roomPanelLeftTop(-50)).toBe('9.6px');
  });

  it('yields less for a minimised card because its measured bottom is smaller', () => {
    const expanded = parseFloat(roomPanelLeftTop(180));
    const minimised = parseFloat(roomPanelLeftTop(40));
    expect(minimised).toBeLessThan(expanded);
  });
});
