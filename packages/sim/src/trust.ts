/** Trust contribution to appeal, shared by the town appeal calculation and
 * borrower-pool growth. Lives in its own leaf module so borrowers.ts can use
 * it without importing town.ts (which would close a module cycle through
 * world.ts). */
export function trustAppealFactor(trust: number): number {
  return 0.5 + trust / 120;
}

/** Bad news costs trust at once, clamped at zero. News reaches the town the
 * moment it happens; the sizes are the BANK_RUN_RULES starting values. Lives
 * in this leaf module so the regulator, insolvency and lender can all use it
 * without closing a module cycle through town.ts. */
export function noteBadNews(world: { town: { trust: number } }, trustCost: number): void {
  if (trustCost <= 0) return;
  world.town.trust = Math.max(0, world.town.trust - trustCost);
}
