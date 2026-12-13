import { driverMentionPhrase, RIVAL_RULES, type LogDriver, type TownLogEntry } from '@reserve/sim';

/**
 * Display logic for the town log and its season summary line. The log itself
 * is written by the sim; what the panel adds is the count line above it —
 * "This season: 14 joined, 9 left, 3 moved money. Most who left mentioned
 * Castlegate's better rate." — worked out from the structured fields the log
 * lines carry.
 */

/** The day the current season started, aligned to the review boundaries:
 * reviews judge the season at the midnight of days divisible by the review
 * period, so day 1–7 are the first season, 8–14 the second and so on. */
export function seasonStartDay(today: number): number {
  return today - ((today - 1) % RIVAL_RULES.reviewPeriodDays);
}

/** The driver the season summary may name: the one more people gave than
 * gave no reason. No-reason entries count as their own vote, so one saver
 * blaming the service against five giving no reason names nothing — most
 * people did not mention the service, whatever the one said. */
function dominantDriver(entries: TownLogEntry[]): LogDriver | null {
  const counts = new Map<LogDriver, number>();
  let noReason = 0;
  for (const entry of entries) {
    if (entry.driver === null) {
      noReason += 1;
      continue;
    }
    counts.set(entry.driver, (counts.get(entry.driver) ?? 0) + 1);
  }
  let best: LogDriver | null = null;
  let bestCount = 0;
  for (const [driver, count] of counts) {
    if (count > bestCount) {
      best = driver;
      bestCount = count;
    }
  }
  if (bestCount <= noReason) return null;
  return best;
}

/** The season summary line, or null before anything has happened this
 * season. Leavers get the mention when there are any — what drives people
 * away is what the player needs most — joiners otherwise. */
export function seasonSummaryText(log: readonly TownLogEntry[], today: number): string | null {
  const start = seasonStartDay(today);
  const season = log.filter((entry) => entry.day >= start && entry.kind !== 'castlegate');
  if (season.length === 0) return null;
  const joined = season.filter((entry) => entry.kind === 'joined').length;
  const left = season.filter((entry) => entry.kind === 'left').length;
  const moved = season.filter((entry) => entry.kind === 'moved').length;
  const parts: string[] = [];
  if (joined > 0) parts.push(`${joined} joined`);
  if (left > 0) parts.push(`${left} left`);
  if (moved > 0) parts.push(`${moved} moved money`);
  if (parts.length === 0) return null;
  let text = `This season: ${parts.join(', ')}.`;
  const leavers = season.filter((entry) => entry.kind === 'left');
  const joiners = season.filter((entry) => entry.kind === 'joined');
  const leaverDriver = dominantDriver(leavers);
  const joinerDriver = dominantDriver(joiners);
  // Leavers own the sentence when there are any — what drives people away is
  // what the player needs most — and it is absent rather than switching to
  // joiners when leavers gave no nameable reason.
  if (leavers.length > 0) {
    if (leaverDriver !== null) {
      text += ` Most who left mentioned ${driverMentionPhrase(leaverDriver, 'left')}.`;
    }
  } else if (joinerDriver !== null) {
    text += ` Most who joined mentioned ${driverMentionPhrase(joinerDriver, 'joined')}.`;
  }
  return text;
}
