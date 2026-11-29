import { describe, expect, it } from 'vitest';

import {
  clampCamera,
  fitCameraToPlot,
  screenToTile,
  screenToWorld,
  TILE_SIZE_PX,
  zoomAtCursor,
} from '../packages/game/src/camera';

describe('camera tile conversion', () => {
  it('converts screen positions to tiles under pan', () => {
    const camera = { x: 100, y: 50, zoom: 1 };

    expect(screenToWorld({ x: 32, y: 32 }, camera)).toEqual({ x: 132, y: 82 });
    expect(screenToTile({ x: 32, y: 32 }, camera)).toEqual({ x: 4, y: 2 });
  });

  it('converts screen positions to tiles under zoom', () => {
    const camera = { x: 100, y: 50, zoom: 2 };

    expect(screenToWorld({ x: 64, y: 32 }, camera)).toEqual({ x: 132, y: 66 });
    expect(screenToTile({ x: 64, y: 32 }, camera)).toEqual({ x: 4, y: 2 });
  });

  it('keeps the world point under the cursor fixed while zooming', () => {
    const camera = { x: 100, y: 50, zoom: 1 };
    const cursor = { x: 200, y: 150 };
    const before = screenToWorld(cursor, camera);
    const zoomed = zoomAtCursor(camera, cursor, 1.5);
    const after = screenToWorld(cursor, zoomed);

    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(zoomed.zoom).toBeCloseTo(1.5);
  });

  it('fits the plot inside the initial viewport', () => {
    const camera = fitCameraToPlot(40 * TILE_SIZE_PX, 30 * TILE_SIZE_PX, 1280, 720);

    expect(camera.zoom).toBeGreaterThan(0);
    expect(camera.x).toBeLessThan(0);
    expect(camera.y).toBeLessThan(0);
    expect(screenToTile({ x: 640, y: 360 }, camera)).toEqual({ x: 20, y: 15 });
  });

  it('does not lock horizontal or vertical panning at the fitted zoom', () => {
    const fitted = fitCameraToPlot(40 * TILE_SIZE_PX, 30 * TILE_SIZE_PX, 1280, 620);
    const moved = clampCamera(
      { x: fitted.x + 120, y: fitted.y + 80, zoom: fitted.zoom },
      40 * TILE_SIZE_PX,
      30 * TILE_SIZE_PX,
      1280,
      620,
    );

    expect(moved.x).toBeCloseTo(fitted.x + 120);
    expect(moved.y).toBeCloseTo(fitted.y + 80);
  });
});
