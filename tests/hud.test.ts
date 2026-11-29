import { describe, expect, it } from 'vitest';

import { TOOL_GROUPS } from '../packages/game/src/toolGroups';

describe('toolbar labels', () => {
  it('uses full construction tool labels', () => {
    const labels = TOOL_GROUPS.flatMap((group) => group.tools.map((tool) => tool.label));
    expect(labels).toContain('Foundation');
    expect(labels).toContain('Vault door');
    expect(labels).toContain('Demolish');
    expect(labels).not.toContain('Vault dr');
    expect(labels).not.toContain('Demol');
  });
});
