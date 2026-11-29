export interface PrngState {
  state: number;
}

const NON_ZERO_SEED_SUBSTITUTE = 0x6d2b79f5;

export function createPrngState(seed: number): PrngState {
  if (!Number.isSafeInteger(seed)) {
    throw new Error('Seed must be a safe integer');
  }

  const state = seed >>> 0;
  return { state: state === 0 ? NON_ZERO_SEED_SUBSTITUTE : state };
}

/**
 * Advances the xorshift32 generator and returns a deterministic value in [0, 1).
 * The generator state is deliberate simulation data and is safe to serialise.
 */
export function nextPrng(state: PrngState): number {
  let value = state.state;

  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  value >>>= 0;

  state.state = value === 0 ? NON_ZERO_SEED_SUBSTITUTE : value;
  return state.state / 0x1_0000_0000;
}
