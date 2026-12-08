/**
 * Once-per-day detection for refused withdrawals, driven purely off the
 * customer figures: the sim exposes no per-refusal event, so the controller
 * watches the running count instead. Kept pure so the firing rules are
 * testable without a browser or a world.
 */
export interface RefusalWatch {
  /** In-game day the count belongs to; -1 before the first observation. */
  day: number;
  /** Highest refusal count seen on that day. */
  seen: number;
  /** Whether the alert has already fired on that day. */
  alerted: boolean;
}

export const initialRefusalWatch: RefusalWatch = { day: -1, seen: 0, alerted: false };

export const WITHDRAWAL_REFUSED_ALERT =
  'Withdrawal refused: the vault is out of cash. Each refusal costs trust. Order cash now.';

/**
 * Advance the watch with the latest figures. Fires when the count rises on a
 * day that has not been alerted yet. A day change re-arms the alert and treats
 * the count as unread, so refusals already on the board when a save loads (or
 * when several land inside one frame) still produce exactly one alert.
 */
export function noteWithdrawalRefusals(
  watch: RefusalWatch,
  day: number,
  refusalsToday: number,
): { watch: RefusalWatch; fire: boolean } {
  const current = day === watch.day ? watch : { day, seen: 0, alerted: false };
  const seen = Math.max(refusalsToday, current.seen);
  if (refusalsToday > current.seen && !current.alerted) {
    return { watch: { day, seen, alerted: true }, fire: true };
  }
  return { watch: { day, seen, alerted: current.alerted }, fire: false };
}
