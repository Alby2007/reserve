import { DAYS_PER_YEAR, RESERVE_ANNUAL_RATE_BPS } from '@reserve/sim';

/**
 * What idle vault cash costs per day: vault cash earns no interest, so every
 * penny parked there forgoes the reserve rate. Shown read-only in the Bank
 * panel next to the standing cash rule so the player can price the band.
 */
export function idleVaultCashDailyCostPence(vaultCashPence: number): number {
  return Math.round((vaultCashPence * RESERVE_ANNUAL_RATE_BPS) / 10_000 / DAYS_PER_YEAR);
}
