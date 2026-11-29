import { describe, expect, it } from 'vitest';

import { roomPanelModel, roomPanelSide } from '../packages/game/src/roomPanelModel';
import type { RoomEvaluation } from '@reserve/sim';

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
