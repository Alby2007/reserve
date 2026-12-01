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

  it('docks the single HUD panel on the right and constrains it inside the row', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    const rowRule = /\.panel-row\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    const panelRule = /\.hud-panel\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    expect(rowRule).toContain('display: flex');
    expect(rowRule).toContain('justify-content: flex-end');
    expect(rowRule).toContain('gap: 8px');
    expect(panelRule).toContain('box-sizing: border-box');
    expect(panelRule).toContain('width: 240px');
    expect(panelRule).toContain('max-height: 100%');
  });

  it('constrains the room requirements popup inside the flexible stage', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    const stageRule = /\.pixi-stage\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    const roomPanelRule = /\.room-panel\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    expect(stageRule).toContain('flex: 1 1 auto');
    expect(stageRule).toContain('min-height: 0');
    expect(stageRule).toContain('overflow: hidden');
    expect(roomPanelRule).toContain('width: min(20rem, 44%)');
    expect(roomPanelRule).toContain('max-height: calc(100% - 1.2rem)');
    expect(roomPanelRule).toContain('overflow: hidden');
  });
});
