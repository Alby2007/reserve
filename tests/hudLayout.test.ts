import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('HUD narrow-width layout', () => {
  it('lets the header wrap at all widths instead of cutting off controls', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    const statusRule = /\.status-bar\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    expect(statusRule).toContain('flex-wrap: wrap');
    expect(statusRule).toContain('min-height: 2.65rem');
    expect(statusRule.match(/(?<!min-)height: 2\.65rem/u)).toBeNull();
  });

  it('positions the Staff and Today panels on opposite sides', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    expect(css).toContain('.today-panel');
    expect(css).toContain('left: 0.5rem');
    expect(css).toContain('width: min(17rem, calc(50vw - 1rem))');
  });
});
