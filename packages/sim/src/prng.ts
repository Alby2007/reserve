export interface PrngState {
  state: number;
}

const NON_ZERO_SEED_SUBSTITUTE = 0x6d2b79f5;

function mixSeed(seed: number): number {
  let value = seed >>> 0;

  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;

  return value >>> 0;
}

export function createPrngState(seed: number): PrngState {
  if (!Number.isSafeInteger(seed)) {
    throw new Error('Seed must be a safe integer');
  }

  const state = mixSeed(seed);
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
