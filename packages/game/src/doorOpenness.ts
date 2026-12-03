/**
 * Cosmetic door openness, derived per frame from person positions the
 * renderer already has — the sim stays untouched because doors are always
 * passable. A door reads open while any person stands within
 * DOOR_OPEN_RADIUS_TILES of the door tile's centre: that covers the door tile
 * itself and the four orthogonally adjacent approach tiles (distance 1.0)
 * while excluding diagonal loiterers (distance ~1.41). Wall-line neighbours
 * sit inside solid wall and can never be occupied, so the radius needs no
 * orientation awareness. Person positions are continuous tile coordinates
 * (top-left anchored), so both person and door centres offset by 0.5.
 */

/** Centre-to-centre distance within which a person holds a door open. */
export const DOOR_OPEN_RADIUS_TILES = 1.2;

export interface DoorOpennessPerson {
  readonly x: number;
  readonly y: number;
}

/** True while any person stands close enough to the door tile to be passing through it. */
export function doorIsOpen(
  people: readonly DoorOpennessPerson[],
  doorX: number,
  doorY: number,
): boolean {
  const centreX = doorX + 0.5;
  const centreY = doorY + 0.5;
  for (const person of people) {
    const dx = person.x + 0.5 - centreX;
    const dy = person.y + 0.5 - centreY;
    if (Math.sqrt(dx * dx + dy * dy) < DOOR_OPEN_RADIUS_TILES) {
      return true;
    }
  }
  return false;
}
