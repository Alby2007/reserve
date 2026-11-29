export interface PersonMotion {
  tick: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

/**
 * Starts a transition only for a position change observed in a newly simulated tick.
 * Stationary people therefore remain exactly on their tile instead of replaying their last step.
 */
export function advancePersonMotion(
  previous: PersonMotion | undefined,
  tick: number,
  x: number,
  y: number,
): PersonMotion {
  if (previous === undefined) return { tick, fromX: x, fromY: y, toX: x, toY: y };
  if (previous.tick === tick) return previous;
  const moved = previous.toX !== x || previous.toY !== y;
  return {
    tick,
    fromX: moved ? previous.toX : x,
    fromY: moved ? previous.toY : y,
    toX: x,
    toY: y,
  };
}
