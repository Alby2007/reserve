import type { World } from '@reserve/sim';

/**
 * Removes the insolvency state added after the regulator-choice milestone so a
 * world hashes exactly as it did before: the world's `insolvency` record and
 * each staff member's `unpaidDays`. A world that never became insolvent and
 * never missed a wage must reproduce the old pins once these are stripped.
 */
export function stripInsolvencyState(world: World): World {
  const clone = structuredClone(world);
  delete (clone as unknown as Record<string, unknown>)['insolvency'];
  for (const branch of clone.branches) {
    for (const staff of branch.staff) {
      delete (staff as unknown as Record<string, unknown>)['unpaidDays'];
    }
  }
  return clone;
}
