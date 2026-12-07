/** Trust contribution to appeal, shared by the town appeal calculation and
 * borrower-pool growth. Lives in its own leaf module so borrowers.ts can use
 * it without importing town.ts (which would close a module cycle through
 * world.ts). */
export function trustAppealFactor(trust: number): number {
  return 0.5 + trust / 120;
}
