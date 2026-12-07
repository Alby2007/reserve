import { DAYS_PER_YEAR, RESERVE_ANNUAL_RATE_BPS } from '@reserve/sim';

/**
 * What idle vault cash costs per day: vault cash earns no interest, so every
 * penny parked there forgoes the reserve rate. Shown read-only in the Bank
 * panel next to the standing cash rule so the player can price the band.
 */
export function idleVaultCashDailyCostPence(vaultCashPence: number): number {
  return Math.round((vaultCashPence * RESERVE_ANNUAL_RATE_BPS) / 10_000 / DAYS_PER_YEAR);
}

/**
 * Plain-language explanation of the standing cash rule, shown in the Bank
 * panel tooltip. Kept here so the key facts can be pinned by tests.
 */
export const STANDING_CASH_RULE_TOOLTIP = `Standing cash rule. Every morning at 08:00, after normal shipments, the bank checks your vault.
Above your maximum: the excess above the midpoint is collected to reserves, where it earns interest.
Below your minimum: cash is ordered from reserves up to the midpoint.
Each shipment costs £30. If you already booked a collection or order for that morning, yours goes first and the rule waits a day.
Orders can draw reserves below your lending minimum, which can stop new loans.`;

function groupThousands(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Whole-pounds formatting with thousands separators, for hint and status lines. */
export function formatWholePounds(pence: number): string {
  return `£${groupThousands(Math.floor(pence / 100))}`;
}

/** The vault level the rule steers towards after a shipment: the band midpoint. */
export function cashPolicyMidpointPence(minVaultPence: number, maxVaultPence: number): number {
  return Math.floor((minVaultPence + maxVaultPence) / 2);
}

/**
 * Hint line under the rule inputs. The first figure is the vault's physical
 * capacity; the second is the midpoint of the band currently in the inputs,
 * so it updates live as the player types.
 */
export function cashPolicyHintText(
  minVaultPence: number,
  maxVaultPence: number,
  vaultCapacityPence: number,
): string {
  const midpoint = cashPolicyMidpointPence(minVaultPence, maxVaultPence);
  return `Vault holds up to ${formatWholePounds(vaultCapacityPence)}. After a shipment the vault lands on ${formatWholePounds(midpoint)}.`;
}

/** Status line: always derived from the policy the sim holds, never the form. */
export function cashPolicyStatusText(
  enabled: boolean,
  minVaultPence: number,
  maxVaultPence: number,
): string {
  if (!enabled) return 'Rule is off.';
  return `On. Keeps the vault between ${formatWholePounds(minVaultPence)} and ${formatWholePounds(maxVaultPence)}.`;
}

/**
 * Client-side validation mirroring the cash.set-policy command checks, so the
 * player sees the problem before the command round-trip. Capacity only
 * constrains the band while the rule is on, exactly as in the sim.
 */
export function cashPolicyInputError(
  minimumPounds: string,
  maximumPounds: string,
  vaultCapacityPence: number,
  enabling: boolean,
): string | null {
  const parsed = parseCashPolicyInputs(minimumPounds, maximumPounds);
  if (parsed === null) return 'Enter whole numbers of pounds.';
  if (parsed.minVaultPence > parsed.maxVaultPence) {
    return 'Minimum must not be above the maximum.';
  }
  if (enabling && parsed.maxVaultPence > vaultCapacityPence) {
    return `Maximum is above the vault capacity of ${formatWholePounds(vaultCapacityPence)}.`;
  }
  return null;
}

/** Parse whole-pound inputs into pence; null when either is not a whole number. */
export function parseCashPolicyInputs(
  minimumPounds: string,
  maximumPounds: string,
): { minVaultPence: number; maxVaultPence: number } | null {
  const parse = (value: string): number | null => {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const pounds = Number(trimmed);
    if (!Number.isSafeInteger(pounds) || !Number.isSafeInteger(pounds * 100)) return null;
    return pounds * 100;
  };
  const minVaultPence = parse(minimumPounds);
  const maxVaultPence = parse(maximumPounds);
  if (minVaultPence === null || maxVaultPence === null) return null;
  return { minVaultPence, maxVaultPence };
}

/**
 * True when the inputs parse and differ from the stored policy band — the
 * only situation where the Update rule button is enabled.
 */
export function cashPolicyInputsDirty(
  minimumPounds: string,
  maximumPounds: string,
  storedMinVaultPence: number,
  storedMaxVaultPence: number,
): boolean {
  const parsed = parseCashPolicyInputs(minimumPounds, maximumPounds);
  if (parsed === null) return false;
  return (
    parsed.minVaultPence !== storedMinVaultPence || parsed.maxVaultPence !== storedMaxVaultPence
  );
}

/**
 * The toggle never holds local form state: it always reflects the policy the
 * sim holds in the snapshot. A failed command leaves the snapshot unchanged,
 * so the toggle stays where it was.
 */
export function cashPolicyToggleOn(snapshotEnabled: boolean): boolean {
  return snapshotEnabled;
}
