import { describe, expect, it } from 'vitest';

import { createWorld, hashWorld, step } from '@reserve/sim';

// These pins lock the exact hash output for fixed worlds. The determinism
// infrastructure's value is cross-version comparability — before/after evidence
// in refactors depends on the same world always producing the same hash — so the
// algorithm's output is frozen here, not merely checked for internal consistency.
// If either pin fails, either world semantics or the hash function changed;
// neither may change silently.
describe('hashWorld pinned values', () => {
  it('hashes a fresh seed-1 world to the pinned value', () => {
    expect(hashWorld(createWorld({ seed: 1 }))).toBe('1cf62b9ed7e5fa8a');
  });

  it('hashes a stepped seed-1 world to the pinned value', () => {
    const world = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(world);
    expect(hashWorld(world)).toBe('5bb59618a95d4791');
  });
});
