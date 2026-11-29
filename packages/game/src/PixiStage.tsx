import {
  formatMoney,
  getRooms,
  isInBounds,
  requirementDefinitionsFor,
  type Command,
  type TilePosition,
} from '@reserve/sim';
import { useEffect, useRef } from 'react';

import { commandForDrag, commandForHover, positionsForCommand } from './buildCommands';
import {
  cancelBuildInput,
  handleBuildPointerDown,
  handleBuildPointerMove,
  handleBuildPointerUp,
  initialBuildInputState,
  pointInViewport,
  retargetBuildInput,
  type BuildDragState,
  type BuildInputState,
} from './buildInput';
import {
  clampCamera,
  fitCameraToPlot,
  screenToTile,
  zoomAtCursor,
  type CameraState,
  type ScreenPoint,
} from './camera';
import { CameraKeyInput } from './cameraInput';
import { clampCursorPreviewPosition } from './cursorPreview';
import type { GameController } from './gameController';
import { WorldRenderer } from './worldRenderer';

interface PixiStageProps {
  controller: GameController;
}

interface PanDrag {
  pointerId: number;
  x: number;
  y: number;
}

interface PointerSnapshot {
  point: ScreenPoint;
  tile: TilePosition;
}

export function PixiStage({ controller }: PixiStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    const stageHost = host;

    let destroyed = false;
    let cleanupStage: (() => void) | null = null;

    const initialise = async (): Promise<void> => {
      try {
        const world = controller.getWorld();
        const renderer = await WorldRenderer.create(host, world);
        if (destroyed) {
          renderer.destroy();
          return;
        }

        let camera: CameraState = { x: 0, y: 0, zoom: 1 };
        let cameraFrame = 0;
        let buildInputState: BuildInputState = initialBuildInputState;
        let activeDrag: BuildDragState | null = null;
        let panDrag: PanDrag | null = null;
        let lastPointer: PointerSnapshot | null = null;
        const cameraKeys = new CameraKeyInput();
        const cursorPreview = document.createElement('div');
        cursorPreview.className = 'cursor-preview hidden';
        stageHost.appendChild(cursorPreview);
        const roomPanel = document.createElement('div');
        roomPanel.className = 'room-panel hidden';
        stageHost.appendChild(roomPanel);

        function applyCamera(): void {
          camera = clampCamera(
            camera,
            renderer.plotWidthPx,
            renderer.plotHeightPx,
            stageHost.clientWidth,
            stageHost.clientHeight,
          );
          renderer.setCamera(camera);
        }

        function canvasPoint(event: MouseEvent | PointerEvent | WheelEvent): ScreenPoint {
          const rect = renderer.canvas.getBoundingClientRect();
          return { x: event.clientX - rect.left, y: event.clientY - rect.top };
        }

        function pointerSnapshot(event: PointerEvent): PointerSnapshot {
          const point = canvasPoint(event);
          return { point, tile: screenToTile(point, camera) };
        }

        function hideCursorPreview(): void {
          cursorPreview.className = 'cursor-preview hidden';
        }

        function showCommandPreview(command: Command, point: ScreenPoint): void {
          const quote = controller.quote(command);
          renderer.drawGhost(positionsForCommand(command), quote.ok);
          cursorPreview.textContent = quote.ok
            ? command.type === 'room.assign'
              ? 'Assign'
              : command.type === 'room.clear'
                ? 'Clear'
                : quote.cost > 0
                  ? `Cost ${formatMoney(quote.cost)}`
                  : `Refund ${formatMoney(quote.refund)}`
            : quote.reason;
          cursorPreview.className = quote.ok
            ? 'cursor-preview preview-valid'
            : 'cursor-preview preview-invalid';
          cursorPreview.style.transform = `translate(${Math.round(point.x + 14)}px, ${Math.round(point.y + 14)}px)`;
          const previewRect = cursorPreview.getBoundingClientRect();
          const position = clampCursorPreviewPosition(
            point,
            stageHost.clientWidth,
            stageHost.clientHeight,
            previewRect.width,
            previewRect.height,
          );
          cursorPreview.style.transform = `translate(${Math.round(position.x)}px, ${Math.round(position.y)}px)`;
        }

        function clearPreview(): void {
          renderer.clearGhost();
          hideCursorPreview();
          updateRoomPanel();
        }

        function refreshPointerFromCamera(): void {
          if (lastPointer === null) {
            return;
          }

          lastPointer = {
            point: lastPointer.point,
            tile: screenToTile(lastPointer.point, camera),
          };
          const result = retargetBuildInput(
            buildInputState,
            lastPointer.tile,
            world.grid.width,
            world.grid.height,
          );
          buildInputState = result.state;
          applyBuildAction(result.action);
          if (activeDrag === null) {
            refreshHoverPreview();
          }
        }

        function updateRoomPanel(): void {
          const tool = controller.getSnapshot().tool;
          roomPanel.replaceChildren();
          let title: string | null = null;
          let rows: Array<{ met: boolean | null; text: string }> = [];

          if (tool === 'room-banking-hall' || tool === 'room-vault' || tool === 'room-office') {
            const roomType = tool.replace('room-', '') as 'banking-hall' | 'vault' | 'office';
            title = `${roomType === 'banking-hall' ? 'Banking hall' : roomType === 'vault' ? 'Vault' : 'Office'} requirements`;
            rows = requirementDefinitionsFor(roomType).map((definition) => ({
              met: null,
              text: definition.text,
            }));
          } else if (
            lastPointer !== null &&
            isInBounds(world.grid, lastPointer.tile.x, lastPointer.tile.y)
          ) {
            const pointerTile = lastPointer.tile;
            const tile = world.grid.tiles[pointerTile.y * world.grid.width + pointerTile.x];
            if (tile?.zone !== null && tile?.zone !== undefined) {
              const room = getRooms(world).find((candidate) =>
                candidate.tiles.some(
                  (position) => position.x === pointerTile.x && position.y === pointerTile.y,
                ),
              );
              if (room !== undefined) {
                title = `${room.roomType === 'banking-hall' ? 'Banking hall' : room.roomType === 'vault' ? 'Vault' : 'Office'} ${room.valid ? 'valid' : 'invalid'}`;
                rows = room.requirements.map((requirement) => ({
                  met: requirement.met,
                  text: requirement.text,
                }));
              }
            }
          }

          if (title === null) {
            roomPanel.className = 'room-panel hidden';
            return;
          }

          const heading = document.createElement('strong');
          heading.textContent = title;
          roomPanel.appendChild(heading);
          const list = document.createElement('ul');
          for (const row of rows) {
            const item = document.createElement('li');
            item.className = row.met === null ? 'neutral' : row.met ? 'met' : 'unmet';
            item.textContent = `${row.met === null ? '•' : row.met ? '✓' : '×'} ${row.text}`;
            list.appendChild(item);
          }
          roomPanel.appendChild(list);
          const side =
            lastPointer !== null && lastPointer.point.x > stageHost.clientWidth / 2
              ? 'left'
              : 'right';
          roomPanel.className = `room-panel ${side}`;
        }

        function refreshHoverPreview(): void {
          if (activeDrag !== null || lastPointer === null) {
            return;
          }

          if (!isInBounds(world.grid, lastPointer.tile.x, lastPointer.tile.y)) {
            clearPreview();
            return;
          }

          showCommandPreview(
            commandForHover(
              controller.getSnapshot().tool,
              lastPointer.tile,
              controller.getSnapshot().itemFacing,
            ),
            lastPointer.point,
          );
          updateRoomPanel();
        }

        function showDragPreview(drag: BuildDragState): void {
          if (lastPointer === null) {
            return;
          }

          showCommandPreview(
            commandForDrag(
              controller.getSnapshot().tool,
              drag.start,
              drag.current,
              controller.getSnapshot().itemFacing,
            ),
            lastPointer.point,
          );
        }

        function applyBuildAction(
          action: ReturnType<typeof handleBuildPointerDown>['action'],
        ): void {
          if (action.type === 'start' || action.type === 'update') {
            activeDrag = action.drag;
            showDragPreview(action.drag);
            return;
          }

          if (action.type === 'commit') {
            const command = commandForDrag(
              controller.getSnapshot().tool,
              action.drag.start,
              action.drag.current,
              controller.getSnapshot().itemFacing,
            );
            activeDrag = null;
            clearPreview();
            controller.sendCommand(command);
            return;
          }

          if (action.type === 'cancel') {
            activeDrag = null;
            clearPreview();
          }
        }

        function cancelActiveBuild(): void {
          const result = cancelBuildInput(buildInputState);
          buildInputState = result.state;
          applyBuildAction(result.action);
          refreshHoverPreview();
        }

        function onPointerDown(event: PointerEvent): void {
          const snapshot = pointerSnapshot(event);
          lastPointer = snapshot;
          const result = handleBuildPointerDown(
            buildInputState,
            { button: event.button, buttons: event.buttons, tile: snapshot.tile },
            world.grid.width,
            world.grid.height,
          );
          buildInputState = result.state;
          applyBuildAction(result.action);

          if (result.action.type === 'start') {
            if (event.pointerType !== 'mouse') {
              renderer.canvas.setPointerCapture(event.pointerId);
            }
            return;
          }

          if (result.action.type === 'cancel' && result.action.suppressPan) {
            return;
          }

          if ((event.button === 1 || event.button === 2) && buildInputState.phase === 'idle') {
            panDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
            if (event.pointerType !== 'mouse') {
              renderer.canvas.setPointerCapture(event.pointerId);
            }
          }
        }

        function onPointerMove(event: PointerEvent): void {
          const snapshot = pointerSnapshot(event);
          lastPointer = snapshot;

          if (panDrag !== null && panDrag.pointerId === event.pointerId) {
            camera.x -= (event.clientX - panDrag.x) / camera.zoom;
            camera.y -= (event.clientY - panDrag.y) / camera.zoom;
            panDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
            applyCamera();
            refreshPointerFromCamera();
          }

          const result = handleBuildPointerMove(
            buildInputState,
            { button: event.button, buttons: event.buttons, tile: snapshot.tile },
            world.grid.width,
            world.grid.height,
          );
          buildInputState = result.state;
          applyBuildAction(result.action);
          refreshHoverPreview();
        }

        function onPointerUp(event: PointerEvent): void {
          const snapshot = pointerSnapshot(event);
          lastPointer = snapshot;

          if (!pointInViewport(snapshot.point, stageHost.clientWidth, stageHost.clientHeight)) {
            cancelActiveBuild();
            panDrag = null;
            refreshHoverPreview();
            return;
          }

          const result = handleBuildPointerUp(buildInputState, {
            button: event.button,
            buttons: event.buttons,
            tile: snapshot.tile,
          });
          buildInputState = result.state;
          applyBuildAction(result.action);

          if (panDrag?.pointerId === event.pointerId) {
            panDrag = null;
          }
          refreshHoverPreview();
        }

        function onPointerCancel(): void {
          cancelActiveBuild();
          panDrag = null;
        }

        function onLostPointerCapture(event: PointerEvent): void {
          if (buildInputState.phase === 'dragging' || panDrag?.pointerId === event.pointerId) {
            cancelActiveBuild();
            panDrag = null;
          }
        }

        function onPointerLeave(): void {
          lastPointer = null;
          if (activeDrag === null) {
            clearPreview();
          }
        }

        function onWheel(event: WheelEvent): void {
          event.preventDefault();
          const factor = event.deltaY < 0 ? 1.16 : 1 / 1.16;
          camera = zoomAtCursor(camera, canvasPoint(event), factor);
          applyCamera();
          refreshPointerFromCamera();
        }

        let lastCameraFrameTime: number | null = null;
        function updateCamera(timestamp: number): void {
          const elapsed =
            lastCameraFrameTime === null ? 0 : (timestamp - lastCameraFrameTime) / 1000;
          lastCameraFrameTime = timestamp;
          const direction = cameraKeys.direction();

          if (direction.x !== 0 || direction.y !== 0) {
            const length = Math.hypot(direction.x, direction.y);
            const speedPxPerSecond = 560 / camera.zoom;
            camera.x += (direction.x / length) * speedPxPerSecond * elapsed;
            camera.y += (direction.y / length) * speedPxPerSecond * elapsed;
            applyCamera();
            refreshPointerFromCamera();
          }

          cameraFrame = requestAnimationFrame(updateCamera);
        }

        function onKeyDown(event: KeyboardEvent): void {
          const key = event.key.toLowerCase();
          if (key === 'escape') {
            cancelActiveBuild();
            return;
          }

          if (key === 'r') {
            controller.rotateItemFacing();
            refreshHoverPreview();
            return;
          }

          if (cameraKeys.keyDown(key)) {
            event.preventDefault();
          }
        }

        function onKeyUp(event: KeyboardEvent): void {
          cameraKeys.keyUp(event.key);
        }

        function clearHeldKeys(): void {
          cameraKeys.blur();
        }

        function onVisibilityChange(): void {
          if (document.hidden) {
            clearHeldKeys();
          }
        }

        function onContextMenu(event: MouseEvent): void {
          event.preventDefault();
        }

        function onResize(): void {
          applyCamera();
        }

        camera = fitCameraToPlot(
          renderer.plotWidthPx,
          renderer.plotHeightPx,
          stageHost.clientWidth,
          stageHost.clientHeight,
        );
        applyCamera();
        renderer.setHighlightEnclosed(controller.getSnapshot().highlightEnclosed);
        renderer.redrawHighlight();

        const unsubscribeEvents = controller.subscribeEvents((events) => {
          let tilesChanged = false;
          for (const event of events) {
            if (event.type === 'world.tiles-changed') {
              renderer.redrawTiles(event.tiles);
              tilesChanged = true;
            } else if (event.type === 'world.items-changed') {
              renderer.redrawItems();
              tilesChanged = true;
            }
          }
          if (tilesChanged) {
            renderer.redrawHighlight();
            renderer.redrawRooms();
            updateRoomPanel();
          }
        });

        const unsubscribeState = controller.subscribe(() => {
          renderer.setHighlightEnclosed(controller.getSnapshot().highlightEnclosed);
          if (activeDrag !== null) {
            showDragPreview(activeDrag);
          } else {
            refreshHoverPreview();
          }
        });

        renderer.canvas.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerCancel);
        renderer.canvas.addEventListener('lostpointercapture', onLostPointerCapture);
        renderer.canvas.addEventListener('pointerleave', onPointerLeave);
        renderer.canvas.addEventListener('wheel', onWheel, { passive: false });
        renderer.canvas.addEventListener('contextmenu', onContextMenu);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', clearHeldKeys);
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('resize', onResize);
        cameraFrame = requestAnimationFrame(updateCamera);

        cleanupStage = () => {
          unsubscribeEvents();
          unsubscribeState();
          cancelAnimationFrame(cameraFrame);
          renderer.canvas.removeEventListener('pointerdown', onPointerDown);
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerCancel);
          renderer.canvas.removeEventListener('lostpointercapture', onLostPointerCapture);
          renderer.canvas.removeEventListener('pointerleave', onPointerLeave);
          renderer.canvas.removeEventListener('wheel', onWheel);
          renderer.canvas.removeEventListener('contextmenu', onContextMenu);
          window.removeEventListener('keydown', onKeyDown);
          window.removeEventListener('keyup', onKeyUp);
          window.removeEventListener('blur', clearHeldKeys);
          document.removeEventListener('visibilitychange', onVisibilityChange);
          window.removeEventListener('resize', onResize);
          cursorPreview.remove();
          roomPanel.remove();
          renderer.destroy();
        };
      } catch (error) {
        console.error('Failed to initialise PixiJS', error);
      }
    };

    void initialise();

    return () => {
      destroyed = true;
      cleanupStage?.();
      cleanupStage = null;
    };
  }, [controller]);

  return <div className="pixi-stage" ref={hostRef} aria-label="Bank building plot" />;
}
