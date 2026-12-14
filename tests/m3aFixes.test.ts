import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { effectiveGameSpeed } from '../packages/game/src/fixedTimestep';
import { advancePersonMotion } from '../packages/game/src/peopleMotion';
import { pointerReleaseTargetsCanvas } from '../packages/game/src/pointerTarget';
import { combinePersonAndCommandPreview } from '../packages/game/src/previewText';
import { formatStaffStatus } from '../packages/game/src/staffText';

describe('person motion interpolation', () => {
  it('keeps stationary people exactly on their tile and animates only new movement', () => {
    let motion = advancePersonMotion(undefined, 10, 4, 5);
    motion = advancePersonMotion(motion, 11, 4, 5);
    expect(motion).toMatchObject({ fromX: 4, fromY: 5, toX: 4, toY: 5 });
    motion = advancePersonMotion(motion, 12, 5, 5);
    expect(motion).toMatchObject({ fromX: 4, fromY: 5, toX: 5, toY: 5 });
    motion = advancePersonMotion(motion, 13, 5, 5);
    expect(motion).toMatchObject({ fromX: 5, fromY: 5, toX: 5, toY: 5 });
  });
});

describe('overlay pointer releases', () => {
  it('accepts releases on the canvas and rejects releases on overlays', () => {
    const canvas = { tagName: 'CANVAS' } as Element;
    const panel = { tagName: 'ASIDE' } as Element;
    expect(pointerReleaseTargetsCanvas(10, 10, canvas, () => canvas)).toBe(true);
    expect(pointerReleaseTargetsCanvas(10, 10, canvas, () => panel)).toBe(false);
    expect(pointerReleaseTargetsCanvas(10, 10, canvas, () => null)).toBe(false);
  });
});

describe('combined person and command previews', () => {
  it('keeps the command preview visible when hovering a person', () => {
    expect(combinePersonAndCommandPreview('Grace — At counter', 'Cost £500.00')).toBe(
      'Grace — At counter\nCost £500.00',
    );
    expect(combinePersonAndCommandPreview(undefined, 'Cost £500.00')).toBe('Cost £500.00');
  });
});

describe('staff display text', () => {
  it('uses readable statuses', () => {
    expect(formatStaffStatus('walking-in')).toBe('Walking in');
    expect(formatStaffStatus('at-counter')).toBe('At counter');
    expect(formatStaffStatus('no-counter')).toBe('No counter');
    expect(formatStaffStatus('leaving')).toBe('Leaving');
    expect(formatStaffStatus('off-shift')).toBe('Off shift');
    expect(formatStaffStatus('unpaid')).toBe('Not paid');
  });
});

describe('source encoding', () => {
  it('contains no replacement characters in source files', () => {
    const roots = ['packages', 'scripts', 'tests', 'docs'];
    const files: string[] = [];
    const walk = (directory: string): void => {
      for (const entry of readdirSync(directory)) {
        if (entry === 'node_modules' || entry === 'dist') continue;
        const path = join(directory, entry);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx|css|json|md)$/.test(path)) files.push(path);
      }
    };
    for (const root of roots) walk(root);
    const corrupted = files.filter((file) => readFileSync(file, 'utf8').includes('\ufffd'));
    expect(corrupted).toEqual([]);
  });
});

describe('responsive status header', () => {
  it('keeps the status bar fixed-height at narrow widths too, never wrapping', () => {
    const css = readFileSync('packages/game/src/styles.css', 'utf8');
    expect(css).toContain('@media (max-width: 900px)');
    // Below 900px the header may use a different fixed height, but fixed it
    // stays: no status-bar rule anywhere may reintroduce wrapping.
    expect(css).toMatch(/\.status-bar \{[^}]*height: 4\.1rem/s);
    const allStatusRules = css.match(/\.status-bar \{[^}]*\}/gs) ?? [];
    expect(allStatusRules.length).toBeGreaterThan(0);
    for (const rule of allStatusRules) {
      expect(rule).not.toContain('flex-wrap: wrap');
    }
  });
});

describe('overnight acceleration', () => {
  it('does not accelerate before the first shift on day one', () => {
    expect(effectiveGameSpeed(1, 8 * 60, 4, false)).toBe(4);
    expect(effectiveGameSpeed(1, 8 * 60 + 29, 4, false)).toBe(4);
    expect(effectiveGameSpeed(1, 17 * 60, 4, false)).toBe(32);
    expect(effectiveGameSpeed(2, 8 * 60 + 29, 4, false)).toBe(32);
    expect(effectiveGameSpeed(2, 8 * 60 + 29, 4, true)).toBe(4);
    expect(effectiveGameSpeed(2, 8 * 60 + 29, 0, false)).toBe(0);
  });
});
