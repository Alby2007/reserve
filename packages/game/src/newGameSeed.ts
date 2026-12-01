let seedOffset = 0;

/** Chooses a fresh package-side seed for each new game; the sim remains seeded-only. */
export function newGameSeed(): number {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  const seed = (random[0]! + seedOffset) >>> 0;
  seedOffset = (seedOffset + 1) >>> 0;
  return seed;
}
