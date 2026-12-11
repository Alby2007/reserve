import { requirementDefinitionsFor, type RoomEvaluation, type RoomType } from '@reserve/sim';

import type { BuildTool } from './gameController';

export interface RoomPanelRow {
  met: boolean | null;
  text: string;
}

export interface RoomPanelModel {
  title: string;
  rows: RoomPanelRow[];
}

function roomTypeLabel(roomType: RoomType): string {
  return roomType === 'banking-hall' ? 'Banking hall' : roomType === 'vault' ? 'Vault' : 'Office';
}

function roomTypeForTool(tool: BuildTool): RoomType | null {
  if (tool === 'room-banking-hall' || tool === 'room-vault' || tool === 'room-office') {
    return tool.replace('room-', '') as RoomType;
  }

  return null;
}

/** A live hovered-room checklist takes precedence over the selected tool's static requirements. */
export function roomPanelModel(
  tool: BuildTool | null,
  hoveredRoom: RoomEvaluation | null,
): RoomPanelModel | null {
  if (tool === null) return null;
  if (hoveredRoom !== null) {
    return {
      title: `${roomTypeLabel(hoveredRoom.roomType)} ${hoveredRoom.valid ? 'valid' : 'invalid'}`,
      rows: hoveredRoom.requirements.map((requirement) => ({
        met: requirement.met,
        text: requirement.text,
      })),
    };
  }

  const selectedRoomType = tool === null ? null : roomTypeForTool(tool);
  if (selectedRoomType === null) {
    return null;
  }

  return {
    title: `${roomTypeLabel(selectedRoomType)} requirements`,
    rows: requirementDefinitionsFor(selectedRoomType).map((definition) => ({
      met: null,
      text: definition.text,
    })),
  };
}

/** Chooses a side whose fixed panel does not horizontally cover the cursor at normal widths. */
export function roomPanelSide(
  pointerX: number,
  viewportWidth: number,
  panelWidth: number,
  forceLeft = false,
): 'left' | 'right' {
  if (forceLeft) {
    return 'left';
  }

  const margin = 64;
  const fitsLeft = pointerX - panelWidth - margin >= 0;
  const fitsRight = viewportWidth - pointerX - panelWidth - margin >= 0;

  if (fitsLeft && (!fitsRight || pointerX > viewportWidth / 2)) {
    return 'left';
  }
  if (fitsRight) {
    return 'right';
  }
  if (fitsLeft) {
    return 'left';
  }

  return pointerX > viewportWidth / 2 ? 'left' : 'right';
}

/**
 * The popup's top offset when it renders on the left while the opening checklist card
 * occupies the top-left corner. `cardBottom` is the card's bottom edge in stage pixels,
 * or null when the card is absent (after opening). Returns a CSS length.
 */
export function roomPanelLeftTop(cardBottom: number | null): string {
  const fallbackPx = 9.6;
  if (cardBottom === null) {
    return `${fallbackPx}px`;
  }
  return `${Math.max(fallbackPx, cardBottom + 8)}px`;
}
