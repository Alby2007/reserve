import {
  getEnclosedAreas,
  isInBounds,
  tileIndex,
  type Command,
  type TilePosition,
} from '@reserve/sim';
import { Application, Container, Graphics } from 'pixi.js';
import { useEffect, useRef } from 'react';

import {
  clampCamera,
  fitCameraToPlot,
  screenToTile,
  TILE_SIZE_PX,
  zoomAtCursor,
  type CameraState,
} from './camera';
import type { BuildTool, GameController } from './gameController';

interface PixiStageProps {
  controller: GameController;
}

interface BuildDrag {
  start: TilePosition;
  current: TilePosition;
}

interface PanDrag {
  pointerId: number;
  x: number;
  y: number;
}

const COLOURS = {
  ground: 0x5f7f4c,
  indoor: 0x8f826d,
  wall: 0x3f4650,
  door: 0xa6632a,
  grid: 0x2f3d2d,
  enclosed: 0x4fc3f7,
  validGhost: 0x44d66d,
  invalidGhost: 0xef4444,
};

function normaliseRectangle(start: TilePosition, end: TilePosition) {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return {
    x,
    y,
    width: Math.abs(end.x - start.x) + 1,
    height: Math.abs(end.y - start.y) + 1,
  };
}

function commandForDrag(tool: BuildTool, start: TilePosition, end: TilePosition): Command {
  if (tool === 'foundation') {
    return { type: 'build.foundation', ...normaliseRectangle(start, end) };
  }

  if (tool === 'demolish') {
    return { type: 'build.demolish', ...normaliseRectangle(start, end) };
  }

  if (tool === 'door') {
    return { type: 'build.door', x: end.x, y: end.y };
  }

  const deltaX = Math.abs(end.x - start.x);
  const deltaY = Math.abs(end.y - start.y);
  return {
    type: 'build.wall',
    from: start,
    to: deltaX >= deltaY ? { x: end.x, y: start.y } : { x: start.x, y: end.y },
  };
}

function positionsForCommand(command: Command): TilePosition[] {
  if (command.type === 'build.door') {
    return [{ x: command.x, y: command.y }];
  }

  if (command.type === 'build.foundation' || command.type === 'build.demolish') {
    const positions: TilePosition[] = [];
    for (let y = command.y; y < command.y + command.height; y += 1) {
      for (let x = command.x; x < command.x + command.width; x += 1) {
        positions.push({ x, y });
      }
    }
    return positions;
  }

  if (command.type === 'build.wall') {
    const positions: TilePosition[] = [];
    if (command.from.y === command.to.y) {
      const start = Math.min(command.from.x, command.to.x);
      const end = Math.max(command.from.x, command.to.x);
      for (let x = start; x <= end; x += 1) {
        positions.push({ x, y: command.from.y });
      }
    } else if (command.from.x === command.to.x) {
      const start = Math.min(command.from.y, command.to.y);
      const end = Math.max(command.from.y, command.to.y);
      for (let y = start; y <= end; y += 1) {
        positions.push({ x: command.from.x, y });
      }
    }
    return positions;
  }

  return [];
}

export function PixiStage({ controller }: PixiStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }

    let destroyed = false;
    let initialised = false;
    let cameraFrame = 0;
    let cleanupStage: (() => void) | null = null;
    let camera: CameraState = { x: 0, y: 0, zoom: 1 };
    let buildDrag: BuildDrag | null = null;
    let panDrag: PanDrag | null = null;
    let suppressRightPan = false;
    const pressedKeys = new Set<string>();
    const app = new Application();

    const initialise = async (): Promise<void> => {
      try {
        await app.init({
          antialias: false,
          backgroundColor: 0x22311f,
          resizeTo: host,
        });
        initialised = true;

        if (destroyed) {
          app.destroy(true, true);
          return;
        }

        host.appendChild(app.canvas);

        const world = controller.getWorld();
        const plotWidthPx = world.grid.width * TILE_SIZE_PX;
        const plotHeightPx = world.grid.height * TILE_SIZE_PX;
        const worldContainer = new Container();
        const tileContainer = new Container();
        const gridGraphics = new Graphics();
        const highlightGraphics = new Graphics();
        const ghostGraphics = new Graphics();
        const tileGraphics: Graphics[] = [];

        worldContainer.addChild(tileContainer);
        worldContainer.addChild(gridGraphics);
        worldContainer.addChild(highlightGraphics);
        worldContainer.addChild(ghostGraphics);
        app.stage.addChild(worldContainer);

        function drawTile(index: number): void {
          const tile = world.grid.tiles[index];
          const graphics = tileGraphics[index];
          if (tile === undefined || graphics === undefined) {
            return;
          }

          let colour = tile.floor === 'indoor' ? COLOURS.indoor : COLOURS.ground;
          if (tile.structure === 'wall') {
            colour = COLOURS.wall;
          } else if (tile.structure === 'door') {
            colour = COLOURS.door;
          }

          graphics.clear();
          graphics.rect(0, 0, TILE_SIZE_PX, TILE_SIZE_PX).fill(colour);
        }

        for (let y = 0; y < world.grid.height; y += 1) {
          for (let x = 0; x < world.grid.width; x += 1) {
            const graphics = new Graphics();
            graphics.position.set(x * TILE_SIZE_PX, y * TILE_SIZE_PX);
            tileContainer.addChild(graphics);
            tileGraphics.push(graphics);
          }
        }

        for (let index = 0; index < tileGraphics.length; index += 1) {
          drawTile(index);
        }

        gridGraphics.clear();
        for (let x = 0; x <= world.grid.width; x += 1) {
          gridGraphics.moveTo(x * TILE_SIZE_PX, 0).lineTo(x * TILE_SIZE_PX, plotHeightPx);
        }
        for (let y = 0; y <= world.grid.height; y += 1) {
          gridGraphics.moveTo(0, y * TILE_SIZE_PX).lineTo(plotWidthPx, y * TILE_SIZE_PX);
        }
        gridGraphics.stroke({ color: COLOURS.grid, width: 1, alpha: 0.24 });

        function redrawHighlight(): void {
          highlightGraphics.clear();
          if (!controller.getSnapshot().highlightEnclosed) {
            return;
          }

          for (const area of getEnclosedAreas(world)) {
            for (const position of area.tiles) {
              highlightGraphics
                .rect(
                  position.x * TILE_SIZE_PX + 1,
                  position.y * TILE_SIZE_PX + 1,
                  TILE_SIZE_PX - 2,
                  TILE_SIZE_PX - 2,
                )
                .fill({ color: COLOURS.enclosed, alpha: area.allFloored ? 0.32 : 0.18 });
            }
          }
        }

        function applyCamera(): void {
          camera = clampCamera(
            camera,
            plotWidthPx,
            plotHeightPx,
            host?.clientWidth ?? 1,
            host?.clientHeight ?? 1,
          );
          worldContainer.position.set(-camera.x * camera.zoom, -camera.y * camera.zoom);
          worldContainer.scale.set(camera.zoom);
        }

        function canvasPoint(event: MouseEvent | PointerEvent | WheelEvent): {
          x: number;
          y: number;
        } {
          const rect = app.canvas.getBoundingClientRect();
          return { x: event.clientX - rect.left, y: event.clientY - rect.top };
        }

        function clampTile(position: TilePosition): TilePosition {
          return {
            x: Math.min(world.grid.width - 1, Math.max(0, position.x)),
            y: Math.min(world.grid.height - 1, Math.max(0, position.y)),
          };
        }

        function tileFromEvent(event: PointerEvent): TilePosition {
          return clampTile(screenToTile(canvasPoint(event), camera));
        }

        function drawGhost(positions: TilePosition[], ok: boolean): void {
          ghostGraphics.clear();
          const colour = ok ? COLOURS.validGhost : COLOURS.invalidGhost;
          for (const position of positions) {
            if (!isInBounds(world.grid, position.x, position.y)) {
              continue;
            }
            ghostGraphics
              .rect(
                position.x * TILE_SIZE_PX + 1,
                position.y * TILE_SIZE_PX + 1,
                TILE_SIZE_PX - 2,
                TILE_SIZE_PX - 2,
              )
              .fill({ color: colour, alpha: 0.36 });
          }
        }

        function updateBuildPreview(): void {
          if (buildDrag === null) {
            ghostGraphics.clear();
            controller.setPreview(null);
            return;
          }

          const command = commandForDrag(
            controller.getSnapshot().tool,
            buildDrag.start,
            buildDrag.current,
          );
          const quote = controller.quote(command);
          controller.setPreview(command);
          drawGhost(positionsForCommand(command), quote.ok);
        }

        function cancelBuildDrag(): void {
          buildDrag = null;
          ghostGraphics.clear();
          controller.setPreview(null);
        }

        function onPointerDown(event: PointerEvent): void {
          if (event.button === 0) {
            const tile = tileFromEvent(event);
            if (isInBounds(world.grid, tile.x, tile.y)) {
              buildDrag = { start: tile, current: tile };
              updateBuildPreview();
              app.canvas.setPointerCapture(event.pointerId);
            }
            return;
          }

          if (event.button === 2 && buildDrag !== null) {
            cancelBuildDrag();
            suppressRightPan = true;
            return;
          }

          if (
            (event.button === 1 || event.button === 2) &&
            !(event.button === 2 && suppressRightPan)
          ) {
            panDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
            app.canvas.setPointerCapture(event.pointerId);
          }
        }

        function onPointerMove(event: PointerEvent): void {
          if (panDrag !== null && panDrag.pointerId === event.pointerId) {
            camera.x -= (event.clientX - panDrag.x) / camera.zoom;
            camera.y -= (event.clientY - panDrag.y) / camera.zoom;
            panDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
            applyCamera();
          }

          if (buildDrag !== null) {
            buildDrag.current = tileFromEvent(event);
            updateBuildPreview();
          }
        }

        function onPointerUp(event: PointerEvent): void {
          if (event.button === 0 && buildDrag !== null) {
            const command = commandForDrag(
              controller.getSnapshot().tool,
              buildDrag.start,
              buildDrag.current,
            );
            controller.sendCommand(command);
            cancelBuildDrag();
          }

          if (event.button === 2) {
            suppressRightPan = false;
          }
          if (panDrag?.pointerId === event.pointerId) {
            panDrag = null;
          }
        }

        function onWheel(event: WheelEvent): void {
          event.preventDefault();
          const factor = event.deltaY < 0 ? 1.16 : 1 / 1.16;
          camera = zoomAtCursor(camera, canvasPoint(event), factor);
          applyCamera();
        }

        function panKey(key: string): { x: number; y: number } {
          if (key === 'w' || key === 'arrowup') {
            return { x: 0, y: -1 };
          }
          if (key === 's' || key === 'arrowdown') {
            return { x: 0, y: 1 };
          }
          if (key === 'a' || key === 'arrowleft') {
            return { x: -1, y: 0 };
          }
          if (key === 'd' || key === 'arrowright') {
            return { x: 1, y: 0 };
          }
          return { x: 0, y: 0 };
        }

        let lastCameraFrameTime: number | null = null;
        function updateCamera(timestamp: number): void {
          const elapsed =
            lastCameraFrameTime === null ? 0 : (timestamp - lastCameraFrameTime) / 1000;
          lastCameraFrameTime = timestamp;
          let directionX = 0;
          let directionY = 0;

          for (const key of pressedKeys) {
            const direction = panKey(key);
            directionX += direction.x;
            directionY += direction.y;
          }

          if (directionX !== 0 || directionY !== 0) {
            const length = Math.hypot(directionX, directionY);
            const speedPxPerSecond = 560 / camera.zoom;
            camera.x += (directionX / length) * speedPxPerSecond * elapsed;
            camera.y += (directionY / length) * speedPxPerSecond * elapsed;
            applyCamera();
          }

          cameraFrame = requestAnimationFrame(updateCamera);
        }

        function onKeyDown(event: KeyboardEvent): void {
          const key = event.key.toLowerCase();
          if (key === 'escape') {
            cancelBuildDrag();
            return;
          }

          if (
            ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)
          ) {
            pressedKeys.add(key);
            event.preventDefault();
          }
        }

        function onKeyUp(event: KeyboardEvent): void {
          pressedKeys.delete(event.key.toLowerCase());
        }

        function onContextMenu(event: MouseEvent): void {
          event.preventDefault();
        }

        function onResize(): void {
          applyCamera();
        }

        camera = fitCameraToPlot(plotWidthPx, plotHeightPx, host.clientWidth, host.clientHeight);
        applyCamera();
        redrawHighlight();

        const unsubscribeEvents = controller.subscribeEvents((events) => {
          let tilesChanged = false;
          for (const event of events) {
            if (event.type !== 'world.tiles-changed') {
              continue;
            }
            for (const position of event.tiles) {
              if (isInBounds(world.grid, position.x, position.y)) {
                drawTile(tileIndex(world.grid, position.x, position.y));
                tilesChanged = true;
              }
            }
          }
          if (tilesChanged) {
            redrawHighlight();
          }
        });

        let highlightEnabled = controller.getSnapshot().highlightEnclosed;
        const unsubscribeState = controller.subscribe(() => {
          const enabled = controller.getSnapshot().highlightEnclosed;
          if (enabled !== highlightEnabled) {
            highlightEnabled = enabled;
            redrawHighlight();
          }
        });

        app.canvas.addEventListener('pointerdown', onPointerDown);
        app.canvas.addEventListener('pointermove', onPointerMove);
        app.canvas.addEventListener('pointerup', onPointerUp);
        app.canvas.addEventListener('pointercancel', onPointerUp);
        app.canvas.addEventListener('wheel', onWheel, { passive: false });
        app.canvas.addEventListener('contextmenu', onContextMenu);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('resize', onResize);
        cameraFrame = requestAnimationFrame(updateCamera);

        const cleanup = (): void => {
          unsubscribeEvents();
          unsubscribeState();
          cancelAnimationFrame(cameraFrame);
          app.canvas.removeEventListener('pointerdown', onPointerDown);
          app.canvas.removeEventListener('pointermove', onPointerMove);
          app.canvas.removeEventListener('pointerup', onPointerUp);
          app.canvas.removeEventListener('pointercancel', onPointerUp);
          app.canvas.removeEventListener('wheel', onWheel);
          app.canvas.removeEventListener('contextmenu', onContextMenu);
          window.removeEventListener('keydown', onKeyDown);
          window.removeEventListener('keyup', onKeyUp);
          window.removeEventListener('resize', onResize);
        };

        cleanupStage = cleanup;
      } catch (error) {
        console.error('Failed to initialise PixiJS', error);
      }
    };

    void initialise();

    return () => {
      destroyed = true;
      cleanupStage?.();
      cleanupStage = null;
      if (initialised) {
        app.destroy(true, true);
      }
    };
  }, [controller]);

  return <div className="pixi-stage" ref={hostRef} aria-label="Bank building plot" />;
}
