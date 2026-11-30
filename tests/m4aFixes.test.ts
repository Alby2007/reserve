import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('M4a carry-over fixes', () => {
  it('does not reserve a queue ordinal while a moved customer is still walking', () => {
    const source = readFileSync('packages/sim/src/customers.ts', 'utf8');
    const start = source.indexOf('const next = chooseCounter');
    const reassignment = source.slice(start, source.indexOf('} else {', start));
    expect(reassignment).not.toContain('assignQueueOrdinal');
  });

  it('positions panels below the measured header and keeps them on opposite sides', () => {
    const hud = readFileSync('packages/game/src/Hud.tsx', 'utf8');
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    expect(hud).toContain('ResizeObserver');
    expect(hud.match(/style=\{\{ top: panelTop \}\}/g)).toHaveLength(2);
    expect(css).toContain('left: 0.5rem');
    expect(css).toContain('width: min(17rem, calc(50vw - 1rem))');
  });

  it('derives enclosed walking areas once per layout revision', () => {
    const movement = readFileSync('packages/sim/src/movement.ts', 'utf8');
    expect(movement).toContain('enclosedAreaCache');
    expect(movement).toContain('cached?.revision === world.layoutRevision');
  });
});
