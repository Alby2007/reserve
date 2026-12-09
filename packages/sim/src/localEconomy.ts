import { createPrngState, nextPrng, type PrngState } from './prng.js';

export type LocalEconomyCondition = 'strong' | 'steady' | 'soft' | 'slump';

/**
 * Persistent town-cycle state. The transition generator is deliberately
 * separate from the legacy world generator: adding the cycle must not reshuffle
 * customer, staffing or weather randomness in runs that never use recoveries.
 * Its own draw order is fixed — exactly one transition draw every midnight.
 */
export interface LocalEconomyState {
  condition: LocalEconomyCondition;
  prng: PrngState;
}

const LOCAL_ECONOMY_SEED_XOR = 0x9e3779b9;

export function createLocalEconomyState(seed: number): LocalEconomyState {
  return {
    condition: 'steady',
    prng: createPrngState(seed ^ LOCAL_ECONOMY_SEED_XOR),
  };
}

/**
 * Nightly Markov transition. Self-persistence is strong (strong 93%, steady
 * 95%, soft 92%, slump 88%), giving mean spells of roughly two to three weeks
 * outside slumps and more than a week even in slumps. Steady is the stationary
 * majority; slump exits always go back towards soft rather than deeper or
 * straight to strength. Exactly one seeded draw is consumed every midnight.
 */
export function processLocalEconomyMidnight(world: { localEconomy: LocalEconomyState }): void {
  const draw = nextPrng(world.localEconomy.prng);
  const condition = world.localEconomy.condition;
  if (condition === 'strong') {
    world.localEconomy.condition = draw < 0.93 ? 'strong' : 'steady';
  } else if (condition === 'steady') {
    if (draw < 0.015) world.localEconomy.condition = 'strong';
    else if (draw < 0.965) world.localEconomy.condition = 'steady';
    else world.localEconomy.condition = 'soft';
  } else if (condition === 'soft') {
    if (draw < 0.055) world.localEconomy.condition = 'steady';
    else if (draw < 0.975) world.localEconomy.condition = 'soft';
    else world.localEconomy.condition = 'slump';
  } else {
    world.localEconomy.condition = draw < 0.88 ? 'slump' : 'soft';
  }
}

/** Recovery multiplier for the condition in force on the recovery's due day. */
export function localEconomyRecoveryFactor(condition: LocalEconomyCondition): number {
  if (condition === 'strong') return 1.15;
  if (condition === 'steady') return 1;
  if (condition === 'soft') return 0.75;
  return 0.5;
}

/** Default-pressure multiplier for the condition in force on a loan's
 * trouble day: the same underlying stress is far more likely to tip a
 * borrower into default when the town is hurting. Applied to the band's base
 * chance at the moment the trouble day arrives, never at approval. */
export function localEconomyDefaultFactor(condition: LocalEconomyCondition): number {
  if (condition === 'strong') return 0.75;
  if (condition === 'steady') return 1;
  if (condition === 'soft') return 1.3;
  return 1.8;
}

/** Borrower-pool growth multiplier for the condition in force on the day just
 * ended: a strong economy brings more of the town into the market for loans,
 * a slump shuts the tap half-way. */
export function localEconomyBorrowerGrowthFactor(condition: LocalEconomyCondition): number {
  if (condition === 'strong') return 1.25;
  if (condition === 'steady') return 1;
  if (condition === 'soft') return 0.75;
  return 0.5;
}

/** Repayment cooling-off multiplier for the condition in force on the day a
 * loan repays, in integer percent: borrowers return sooner in a strong
 * economy and stay away longer in a slump. Integer percent rather than a
 * float so the cooling-off arithmetic rounds exactly once at the end. */
export function localEconomyReturnFactor(condition: LocalEconomyCondition): number {
  if (condition === 'strong') return 85;
  if (condition === 'steady') return 100;
  if (condition === 'soft') return 115;
  return 140;
}

/** Trust cost of the first emergency-borrowing draw of an episode, by the
 * condition in force at that moment: needing the central bank is read as
 * weakness exactly when the town is already nervous. Integer trust points. */
export function localEconomyEmergencyStigmaTrustCost(condition: LocalEconomyCondition): number {
  if (condition === 'strong') return 0;
  if (condition === 'steady') return 0;
  if (condition === 'soft') return 5;
  return 15;
}

/** Ask-size multiplier for the condition in force on the application day:
 * borrowers ask for more in a strong economy and less in a slump. */
export function localEconomyLoanAskFactor(condition: LocalEconomyCondition): number {
  if (condition === 'strong') return 1.15;
  if (condition === 'steady') return 1;
  if (condition === 'soft') return 0.85;
  return 0.7;
}

/** Trust cost of turning the daily cash limit ON, by local economy condition:
 * rationing cash in public tells the town something is wrong, and the worse
 * things already look the worse it reads. Integer trust points. */
export function dailyLimitTrustCost(condition: LocalEconomyCondition): number {
  switch (condition) {
    case 'strong':
      return 5;
    case 'steady':
      return 10;
    case 'soft':
      return 15;
    case 'slump':
      return 20;
  }
}
