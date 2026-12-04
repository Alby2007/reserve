import { describe, expect, it } from 'vitest';

import { createWorld, hashWorld, step } from '@reserve/sim';

// These pins lock the exact hash output for fixed worlds. The determinism
// infrastructure's value is cross-version comparability — before/after evidence
// in refactors depends on the same world always producing the same hash — so the
// algorithm's output is frozen here, not merely checked for internal consistency.
// If either pin fails, either world semantics or the hash function changed;
// neither may change silently.
// Pin history (why values legitimately change):
// - cash-collection milestone: the chart of accounts gained `transit-fees` at
//   creation (zero balance), so even a fresh world's serialization differs.
//   No behavior changed for worlds that never ship cash; the pins below are
//   the post-account-addition values, verified deterministic across runs.
describe('hashWorld pinned values', () => {
  it('hashes a fresh seed-1 world to the pinned value', () => {
    expect(hashWorld(createWorld({ seed: 1 }))).toBe('c25f4212313ac98c');
  });

  it('hashes a stepped seed-1 world to the pinned value', () => {
    const world = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(world);
    expect(hashWorld(world)).toBe('c66966b8da482b67');
  });
});
