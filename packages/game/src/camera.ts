export const TILE_SIZE_PX = 32;
export const MIN_CAMERA_ZOOM = 0.4;
export const MAX_CAMERA_ZOOM = 3;

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface TileFloat {
  x: number;
  y: number;
}

export function screenToWorld(point: ScreenPoint, camera: CameraState): TileFloat {
  return {
    x: camera.x + point.x / camera.zoom,
    y: camera.y + point.y / camera.zoom,
  };
}

/** Converts a canvas pixel position to a tile coordinate under pan and zoom. */
export function screenToTile(point: ScreenPoint, camera: CameraState): { x: number; y: number } {
  const world = screenToWorld(point, camera);
  return {
    x: Math.floor(world.x / TILE_SIZE_PX),
    y: Math.floor(world.y / TILE_SIZE_PX),
  };
}

export function zoomAtCursor(
  camera: CameraState,
  cursor: ScreenPoint,
  zoomFactor: number,
): CameraState {
  const zoom = Math.min(MAX_CAMERA_ZOOM, Math.max(MIN_CAMERA_ZOOM, camera.zoom * zoomFactor));
  const worldBefore = screenToWorld(cursor, camera);

  return {
    x: worldBefore.x - cursor.x / zoom,
    y: worldBefore.y - cursor.y / zoom,
    zoom,
  };
}

export function clampCamera(
  camera: CameraState,
  plotWidthPx: number,
  plotHeightPx: number,
  viewportWidth: number,
  viewportHeight: number,
): CameraState {
  const visibleWidth = viewportWidth / camera.zoom;
  const visibleHeight = viewportHeight / camera.zoom;
  const marginX = Math.max(TILE_SIZE_PX * 4, visibleWidth / 2);
  const marginY = Math.max(TILE_SIZE_PX * 4, visibleHeight / 2);
  const minX = -marginX;
  const minY = -marginY;
  const maxX = plotWidthPx + marginX - visibleWidth;
  const maxY = plotHeightPx + marginY - visibleHeight;

  return {
    x: maxX < minX ? (plotWidthPx - visibleWidth) / 2 : Math.min(maxX, Math.max(minX, camera.x)),
    y: maxY < minY ? (plotHeightPx - visibleHeight) / 2 : Math.min(maxY, Math.max(minY, camera.y)),
    zoom: camera.zoom,
  };
}

export function fitCameraToPlot(
  plotWidthPx: number,
  plotHeightPx: number,
  viewportWidth: number,
  viewportHeight: number,
): CameraState {
  const zoom = Math.min(
    MAX_CAMERA_ZOOM,
    Math.max(
      MIN_CAMERA_ZOOM,
      Math.min(viewportWidth / plotWidthPx, viewportHeight / plotHeightPx) * 0.92,
    ),
  );

  return {
    x: plotWidthPx / 2 - viewportWidth / (2 * zoom),
    y: plotHeightPx / 2 - viewportHeight / (2 * zoom),
    zoom,
  };
}
