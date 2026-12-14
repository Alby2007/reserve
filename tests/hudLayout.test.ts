import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('HUD narrow-width layout', () => {
  it('keeps the header a fixed two-row shape that never wraps or resizes', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    const statusRule = /\.status-bar\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    // The fixed height is the whole point: no message, warning or lengthening
    // figure may move a button under the pointer, and the panels anchored to
    // the header's bottom edge never shift either.
    expect(statusRule).toContain('height: 4.5rem');
    expect(statusRule).toContain('flex-wrap: nowrap');
    expect(statusRule).toContain('flex-direction: column');
    expect(statusRule.match(/min-height/u)).toBeNull();
  });

  it('clips the figures row rather than wrapping it, and never clips the buttons row', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    const rowRule = /\.status-row\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    const buttonsRule =
      /\.status-row-buttons\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    // Row 1 hides whole figures by priority instead of wrapping or squeezing;
    // the clipping is what keeps an overflow invisible while the HUD measures it.
    expect(rowRule).toContain('white-space: nowrap');
    expect(rowRule).toContain('overflow: hidden');
    // Row 2 must not clip: the warning slot's hover list opens downward out of
    // it, and clipping here cuts the list off invisibly.
    expect(buttonsRule).toContain('overflow: visible');
  });

  it('never lets the warning slot clip its own hover list', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    const slotRule = /\.header-slot\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    const primaryRule =
      /\.header-slot-primary\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    // The ellipsis belongs to the primary line; the slot container itself must
    // not clip, or the absolutely positioned hover list is cut off invisibly.
    expect(slotRule).not.toContain('overflow: hidden');
    expect(slotRule).not.toContain('overflow: clip');
    expect(primaryRule).toContain('overflow: hidden');
    expect(primaryRule).toContain('text-overflow: ellipsis');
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

describe('menu flyout geometry stability', () => {
  it('pins the flyout height so hovering entries never resizes the menu', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    const flyoutRule = /\.menu-flyout\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    // A definite height: the flyout box never depends on which entry's detail
    // content is shown, so bottom-anchored geometry cannot feed back into hover.
    expect(flyoutRule).toContain('height: min(24rem, 70vh)');
    expect(flyoutRule).not.toContain('max-height');
    expect(flyoutRule).toContain('bottom: 100%');
  });

  it('fills the pinned height with the body and keeps detail content scrolling', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    const bodyRule = /\.menu-flyout-body\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    const detailRule = /\.menu-detail\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    const sectionsRule =
      /\.menu-flyout-sections\s*\{(?<body>[^}]*)\}/u.exec(css)?.groups?.['body'] ?? '';
    expect(bodyRule).toContain('flex: 1');
    expect(bodyRule).toContain('min-height: 0');
    expect(detailRule).toContain('overflow-y: auto');
    expect(sectionsRule).toContain('overflow-y: auto');
  });
});
