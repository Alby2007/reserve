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

/**
 * Wall-clock duration of the leaf's slide between fully closed and fully
 * open, milliseconds. Wall-clock cosmetic rather than game-speed-scaled:
 * people interpolation is already frame-based cosmetic, so either is
 * consistent with the codebase — reported in the PR as the brief asks.
 */
export const DOOR_SLIDE_DURATION_MS = 200;

/**
 * Pocket direction as a unit offset: east (+1, 0) for horizontal wall lines,
 * north (0, -1) for vertical — the user-reported correction. North-for-vertical
 * and east-for-horizontal share one rotational handedness, so the pair reads
 * as a single consistent rule rather than two arbitrary choices.
 */
export function doorSlideDirection(orientation: 'horizontal' | 'vertical'): {
  dx: number;
  dy: number;
} {
  return orientation === 'horizontal' ? { dx: 1, dy: 0 } : { dx: 0, dy: -1 };
}

/**
 * Leaf displacement in pixels for a slide progress (0 closed, 1 fully
 * pocketed) — linear travel; the motion reads smoothly precisely because it
 * is untweaked, and either end rests dead-on so there is no easing snap.
 */
export function doorSlideOffsetPx(
  orientation: 'horizontal' | 'vertical',
  progress: number,
  tileSizePx: number,
): { dx: number; dy: number } {
  const direction = doorSlideDirection(orientation);
  const clamped = Math.min(1, Math.max(0, progress));
  return { dx: direction.dx * clamped * tileSizePx, dy: direction.dy * clamped * tileSizePx };
}

/**
 * Vault door slide progress derived from authoritative sim state — the
 * functional door is no longer cosmetic: 0 closed, grinding open over the
 * sim's slow opening ticks, held at 1 while open, quick-closing back to 0.
 *
 * `tickAlpha` is the renderer's fractional position between the current sim
 * tick and the next (the same interpolation alpha people movement uses), 0 by
 * default so the raw sim-quantized value stays available. Because the slide
 * is linear within a phase, adding alpha to the elapsed ticks IS the exact
 * interpolation between this tick's quantized position and the next — and it
 * meets the phase boundary seamlessly: at alpha approaching 1 on the final
 * opening tick the value approaches exactly 1, which is where the flipped
 * 'open' phase rests. Continuity across the whole motion with zero new sim
 * state, exactly as the smoothness brief prescribes.
 */
export function vaultDoorSlideProgress(
  phase: 'closed' | 'opening' | 'open' | 'closing' | undefined,
  sinceTick: number,
  worldTick: number,
  openTicks: number,
  closeTicks: number,
  tickAlpha = 0,
): number {
  if (phase === undefined || phase === 'closed') return 0;
  if (phase === 'open') return 1;
  const elapsed = Math.max(0, worldTick - sinceTick) + tickAlpha;
  if (phase === 'opening') return Math.min(1, elapsed / openTicks);
  return Math.max(0, 1 - elapsed / closeTicks);
}
