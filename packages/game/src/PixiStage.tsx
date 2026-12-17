import {
  deriveDoorOrientation,
  isInBounds,
  itemTiles,
  type Command,
  type RoomEvaluation,
  type TilePosition,
  getActiveBranch,
} from '@reserve/sim';
import { useEffect, useLayoutEffect, useRef } from 'react';

import {
  commandForCommit,
  commandForDrag,
  isMovedSellDrag,
  MOVED_SELL_DRAG_TEXT,
  commandForHover,
  ghostPositionsForHover,
  ghostPositionsForPreview,
} from './buildCommands';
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
import { dimensionLabelsForCommand, type DimensionLabel } from './dimensionLabels';
import {
  ART_CHANGED_EVENT,
  loadArtCatalog,
  loadGameArt,
  markCatalogLoaded,
  readArtChoices,
  readArtEnabled,
} from './artState';
import {
  COUNTER_CASH_CAPACITY_STEP_PENCE,
  COUNTER_CASH_FLOAT_STEP_PENCE,
  MAX_COUNTER_CASH_CAPACITY_PENCE,
  MIN_COUNTER_CASH_CAPACITY_PENCE,
  counterCashCapacity,
  counterCashFloat,
  counterCashMidBand,
  formatMoney,
  getDeskCashBalance,
  loanDeskPlaceCount,
  loanDeskStatus,
  moodBand,
  tellerCounterStatus,
  toMoney,
  workstationBreakageAfter,
  type World as SimWorld,
} from '@reserve/sim';

import { CameraKeyInput } from './cameraInput';
import { isEditableKeyTarget } from './keyboardTargets';
import { clampCursorPreviewPosition } from './cursorPreview';
import { pointerReleaseTargetsCanvas } from './pointerTarget';
import { beginRightClick, isCleanRightClick, trackRightClickMove } from './cleanRightClick';
import type { RightClickTracker } from './cleanRightClick';
import { formatQuotePreviewText } from './quotePreviewText';
import {
  breakageWarningText,
  combinePersonAndCommandPreview,
  counterHoverText,
  customerHoverText,
} from './previewText';
import { roomOverlayVisible } from './buildMenu';
import { roomPanelLeftTop, roomPanelModel, roomPanelSide } from './roomPanelModel';
import { formatStaffRole, formatStaffStatus } from './staffText';
import { watchStageResize } from './stageResize';
import type { BuildTool, GameController } from './gameController';
import { WorldRenderer } from './worldRenderer';

interface PixiStageProps {
  controller: GameController;
  inputEnabled?: boolean;
}

interface PointerSnapshot {
  point: ScreenPoint;
  tile: TilePosition;
}

export function PixiStage({ controller, inputEnabled = true }: PixiStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const inputEnabledRef = useRef(inputEnabled);
  const clearInputRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    inputEnabledRef.current = inputEnabled;
    if (!inputEnabled) clearInputRef.current?.();
  }, [inputEnabled]);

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

        const applyArt = async (notify: boolean): Promise<void> => {
          if (!readArtEnabled()) {
            renderer.setArt(null);
          } else {
            const catalog = await loadArtCatalog();
            markCatalogLoaded(catalog);
            if (destroyed) return;
            renderer.setArt(loadGameArt(catalog, readArtChoices()));
          }
          if (notify) window.dispatchEvent(new Event(ART_CHANGED_EVENT));
        };
        void applyArt(true);
        const onArtChanged = (): void => {
          void applyArt(false);
        };
        window.addEventListener(ART_CHANGED_EVENT, onArtChanged);

        let camera: CameraState = { x: 0, y: 0, zoom: 1 };
        let cameraFrame = 0;
        let buildInputState: BuildInputState = initialBuildInputState;
        let activeDrag: BuildDragState | null = null;
        // Player's explicit door orientation once R is pressed with a door tool
        // armed — sticky like item facing. Null means derive from neighbours.
        let doorOrientationOverride: 'horizontal' | 'vertical' | null = null;
        let rightClickTracker: RightClickTracker | null = null;
        let lastPointer: PointerSnapshot | null = null;
        const cameraKeys = new CameraKeyInput();
        const cursorPreview = document.createElement('div');
        cursorPreview.className = 'cursor-preview hidden';
        stageHost.appendChild(cursorPreview);
        const roomPanel = document.createElement('div');
        roomPanel.className = 'room-panel hidden';
        stageHost.appendChild(roomPanel);
        const counterPanel = document.createElement('div');
        counterPanel.className = 'room-panel hidden';
        stageHost.appendChild(counterPanel);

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

        function showCommandPreview(
          command: Command | null,
          point: ScreenPoint,
          personText?: string,
          hoverTool?: BuildTool | null,
          dimensionLabels: readonly DimensionLabel[] = [],
        ): void {
          renderer.drawDimensionLabels(dimensionLabels);
          if (command === null) {
            renderer.drawGhost([], true, null);
            if (personText === undefined) {
              hideCursorPreview();
            } else {
              cursorPreview.textContent = personText;
              cursorPreview.className = 'cursor-preview preview-valid';
              placeCursorPreview(point);
            }
            return;
          }
          const quote = controller.quote(command);
          const breakages = quote.ok ? workstationBreakageAfter(world as SimWorld, command) : [];
          const ghostPositions =
            hoverTool === undefined
              ? ghostPositionsForPreview(command, quote)
              : ghostPositionsForHover(hoverTool, command, quote);
          renderer.drawGhost(
            ghostPositions,
            quote.ok,
            command,
            breakages.map((breakage) => itemTiles(breakage.item)),
          );
          let commandText = quote.ok ? formatQuotePreviewText(command, quote) : quote.reason;
          if (quote.ok && breakages.length > 0) {
            commandText = `${commandText}
${breakageWarningText(breakages)}`;
          }
          cursorPreview.textContent = combinePersonAndCommandPreview(personText, commandText);
          cursorPreview.className = quote.ok
            ? 'cursor-preview preview-valid'
            : 'cursor-preview preview-invalid';
          placeCursorPreview(point);
        }

        function placeCursorPreview(point: ScreenPoint): void {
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

        /** A moved sell drag commits nothing: highlight the pressed tile red with the no-sale text. */
        function showMovedSellDragPreview(pressed: TilePosition, point: ScreenPoint): void {
          renderer.drawGhost([pressed], false, null);
          cursorPreview.textContent = MOVED_SELL_DRAG_TEXT;
          cursorPreview.className = 'cursor-preview preview-invalid';
          placeCursorPreview(point);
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
            getActiveBranch(world).grid.width,
            getActiveBranch(world).grid.height,
          );
          buildInputState = result.state;
          applyBuildAction(result.action);
          if (activeDrag === null) {
            refreshHoverPreview();
          }
        }

        function personPreviewText(): string | undefined {
          if (lastPointer === null) return undefined;
          const staff = getActiveBranch(world).staff.find(
            (person) => person.x === lastPointer?.tile.x && person.y === lastPointer.tile.y,
          );
          if (staff !== undefined) {
            return `${staff.name} — ${formatStaffRole(staff.role)} — ${formatStaffStatus(staff.status, staff.role)}`;
          }
          const customer = getActiveBranch(world).customers.find(
            (person) => person.x === lastPointer?.tile.x && person.y === lastPointer.tile.y,
          );
          if (customer !== undefined) {
            const account =
              customer.accountId === null
                ? undefined
                : world.savingsAccounts.find((candidate) => candidate.id === customer.accountId);
            const booking =
              customer.visitType === 'collection'
                ? getActiveBranch(world).withdrawalBookings.find(
                    (candidate) => candidate.accountId === customer.accountId,
                  )
                : undefined;
            return customerHoverText(
              { ...customer, bookedDay: booking?.bookedDay ?? null },
              account === undefined ? undefined : moodBand(account.mood),
              customer.routeFailedLayoutRevision === getActiveBranch(world).layoutRevision,
            );
          }
          const simWorld = world as unknown as SimWorld;
          const desk = getActiveBranch(world).items.find(
            (item) =>
              item.type === 'desk' &&
              itemTiles(item).some(
                (tile) => tile.x === lastPointer?.tile.x && tile.y === lastPointer.tile.y,
              ),
          );
          if (desk !== undefined) {
            const status = loanDeskStatus(getActiveBranch(simWorld), desk);
            if (!status.usable) return `Desk — not a loan desk: ${status.reasons.join('; ')}`;
            const places = loanDeskPlaceCount(getActiveBranch(simWorld), desk);
            return `Desk — works as a loan desk (${places} ${places === 1 ? 'place' : 'places'})`;
          }
          const counter = getActiveBranch(world).items.find(
            (item) =>
              item.type === 'teller-counter' &&
              itemTiles(item).some(
                (tile) => tile.x === lastPointer?.tile.x && tile.y === lastPointer.tile.y,
              ),
          );
          if (counter === undefined) return undefined;
          const counterStatus = tellerCounterStatus(getActiveBranch(simWorld), counter);
          return counterHoverText(
            counterStatus,
            getDeskCashBalance(simWorld, counter.id),
            toMoney(counterCashCapacity(getActiveBranch(simWorld), counter.id)),
          );
        }

        function updateRoomPanel(): void {
          const tool = controller.getSnapshot().tool;
          roomPanel.replaceChildren();
          let hoveredRoom: RoomEvaluation | null = null;

          // A pinned counter panel is the inspect surface while open; the
          // transient room hover feedback would overlap it illegibly.
          if (inspectedCounterId !== null) {
            roomPanel.className = 'room-panel hidden';
            return;
          }

          if (
            lastPointer !== null &&
            isInBounds(getActiveBranch(world).grid, lastPointer.tile.x, lastPointer.tile.y)
          ) {
            const pointerTile = lastPointer.tile;
            const tile =
              getActiveBranch(world).grid.tiles[
                pointerTile.y * getActiveBranch(world).grid.width + pointerTile.x
              ];
            if (tile?.zone !== null && tile?.zone !== undefined) {
              hoveredRoom =
                controller
                  .getRoomEvaluations()
                  .find(
                    (candidate) =>
                      candidate.roomType === tile.zone &&
                      candidate.tiles.some(
                        (position) => position.x === pointerTile.x && position.y === pointerTile.y,
                      ),
                  ) ?? null;
            }
          }

          const model = roomPanelModel(tool, hoveredRoom);
          if (model === null) {
            roomPanel.className = 'room-panel hidden';
            return;
          }

          const heading = document.createElement('strong');
          heading.textContent = model.title;
          roomPanel.appendChild(heading);
          const list = document.createElement('ul');
          for (const row of model.rows) {
            const item = document.createElement('li');
            item.className = row.met === null ? 'neutral' : row.met ? 'met' : 'unmet';
            item.textContent = `${row.met === null ? '•' : row.met ? '✓' : '×'} ${row.text}`;
            list.appendChild(item);
          }
          roomPanel.appendChild(list);
          roomPanel.className = 'room-panel right';
          const panelOpen = controller.getSnapshot().openPanel !== null;
          const side = panelOpen
            ? 'left'
            : lastPointer === null
              ? 'right'
              : roomPanelSide(lastPointer.point.x, stageHost.clientWidth, roomPanel.offsetWidth);
          roomPanel.className = `room-panel ${side}`;
          if (side === 'left') {
            const card = stageHost.ownerDocument.querySelector('.opening-card');
            const hostRect = stageHost.getBoundingClientRect();
            const cardBottom =
              card === null ? null : card.getBoundingClientRect().bottom - hostRect.top;
            roomPanel.style.top = roomPanelLeftTop(cardBottom);
          } else {
            roomPanel.style.top = '';
          }
        }

        /**
         * The pinned counter-inspect panel: opened by clicking a teller counter with
         * no build tool armed, closed by clicking elsewhere, Escape, or its own ×.
         * Re-renders only when its content actually changes so stepper clicks are
         * never detached mid-click by the frame loop.
         */
        let inspectedCounterId: string | null = null;
        let counterPanelRenderedKey = '';

        function closeCounterPanel(): void {
          inspectedCounterId = null;
          counterPanelRenderedKey = '';
          counterPanel.className = 'room-panel hidden';
          counterPanel.replaceChildren();
        }

        function updateCounterPanel(): void {
          if (inspectedCounterId === null) {
            if (counterPanelRenderedKey !== '') closeCounterPanel();
            return;
          }
          const simWorld = world as unknown as SimWorld;
          const counter = getActiveBranch(simWorld).items.find(
            (item) => item.id === inspectedCounterId && item.type === 'teller-counter',
          );
          if (counter === undefined) {
            closeCounterPanel();
            return;
          }
          const branch = getActiveBranch(simWorld);
          const capacity = counterCashCapacity(branch, counter.id);
          const float = counterCashFloat(branch, counter.id);
          const cash = getDeskCashBalance(simWorld, counter.id);
          const midBand = counterCashMidBand(branch, counter.id);
          const key = [counter.id, capacity, float, cash, midBand].join('|');
          if (key === counterPanelRenderedKey) return;
          counterPanelRenderedKey = key;

          counterPanel.replaceChildren();
          const head = document.createElement('div');
          head.className = 'menu-flyout-head';
          const title = document.createElement('strong');
          title.textContent = 'Teller counter';
          const closeButton = document.createElement('button');
          closeButton.type = 'button';
          closeButton.className = 'menu-close';
          closeButton.setAttribute('aria-label', 'Close counter panel');
          closeButton.textContent = '×';
          closeButton.addEventListener('click', () => closeCounterPanel());
          head.appendChild(title);
          head.appendChild(closeButton);
          counterPanel.appendChild(head);

          const cashRow = document.createElement('p');
          cashRow.textContent = `Cash ${formatMoney(toMoney(cash))} / ${formatMoney(toMoney(capacity))} — trips restore to ${formatMoney(toMoney(midBand))}`;
          counterPanel.appendChild(cashRow);

          const stepperRow = (
            label: string,
            value: number,
            step: number,
            minimum: number,
            maximum: number,
            send: (next: number) => void,
          ): void => {
            const row = document.createElement('div');
            row.className = 'counter-stepper';
            const name = document.createElement('span');
            name.textContent = `${label}: ${formatMoney(toMoney(value))}`;
            const down = document.createElement('button');
            down.type = 'button';
            down.textContent = '−';
            down.disabled = value - step < minimum;
            down.addEventListener('click', () => send(value - step));
            const up = document.createElement('button');
            up.type = 'button';
            up.textContent = '+';
            up.disabled = value + step > maximum;
            up.addEventListener('click', () => send(value + step));
            row.appendChild(name);
            row.appendChild(down);
            row.appendChild(up);
            counterPanel.appendChild(row);
          };

          stepperRow(
            'Capacity',
            capacity,
            COUNTER_CASH_CAPACITY_STEP_PENCE,
            MIN_COUNTER_CASH_CAPACITY_PENCE,
            MAX_COUNTER_CASH_CAPACITY_PENCE,
            (next) => {
              controller.sendCommand({
                type: 'counter.set-cash-band',
                counterId: counter.id,
                capacityPence: next,
                floatPence: float,
                branchId: branch.id,
              });
            },
          );
          stepperRow(
            'Float',
            float,
            COUNTER_CASH_FLOAT_STEP_PENCE,
            0,
            capacity - COUNTER_CASH_FLOAT_STEP_PENCE,
            (next) => {
              controller.sendCommand({
                type: 'counter.set-cash-band',
                counterId: counter.id,
                capacityPence: capacity,
                floatPence: next,
                branchId: branch.id,
              });
            },
          );

          counterPanel.className = 'room-panel right';
        }

        /** Orientation a door placed on this tile would get right now: the R override when set, else neighbour derivation. */
        function effectiveDoorOrientation(tile: TilePosition): 'horizontal' | 'vertical' {
          return (
            doorOrientationOverride ??
            deriveDoorOrientation(getActiveBranch(world).grid, tile.x, tile.y)
          );
        }

        function doorToolArmed(): boolean {
          const tool = controller.getSnapshot().tool;
          return tool === 'door' || tool === 'vault-door';
        }

        function refreshHoverPreview(): void {
          if (activeDrag !== null || lastPointer === null) {
            return;
          }

          if (!isInBounds(getActiveBranch(world).grid, lastPointer.tile.x, lastPointer.tile.y)) {
            clearPreview();
            return;
          }

          const personText = personPreviewText();
          showCommandPreview(
            commandForHover(
              controller.getSnapshot().tool,
              lastPointer.tile,
              controller.getSnapshot().itemFacing,
              doorToolArmed() ? effectiveDoorOrientation(lastPointer.tile) : null,
            ),
            lastPointer.point,
            personText,
            controller.getSnapshot().tool,
          );
          updateRoomPanel();
        }

        function showDragPreview(drag: BuildDragState): void {
          if (lastPointer === null) {
            return;
          }

          if (isMovedSellDrag(controller.getSnapshot().tool, drag.start, drag.current)) {
            showMovedSellDragPreview(drag.start, lastPointer.point);
            updateRoomPanel();
            return;
          }

          const command = commandForDrag(
            controller.getSnapshot().tool,
            drag.start,
            drag.current,
            controller.getSnapshot().itemFacing,
            doorToolArmed() ? effectiveDoorOrientation(drag.current) : null,
          );
          showCommandPreview(
            command,
            lastPointer.point,
            personPreviewText(),
            undefined,
            dimensionLabelsForCommand(command),
          );
          updateRoomPanel();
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
            const command = commandForCommit(
              controller.getSnapshot().tool,
              action.drag.start,
              action.drag.current,
              controller.getSnapshot().itemFacing,
              doorToolArmed() ? effectiveDoorOrientation(action.drag.current) : null,
            );
            activeDrag = null;
            clearPreview();
            if (command !== null) {
              controller.sendCommand(command);
            }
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
          if (!inputEnabledRef.current) return;
          const snapshot = pointerSnapshot(event);
          lastPointer = snapshot;
          if (event.button === 2) {
            rightClickTracker = beginRightClick(
              event.pointerId,
              event.clientX,
              event.clientY,
              buildInputState.phase === 'dragging',
            );
          }
          const result = handleBuildPointerDown(
            buildInputState,
            { button: event.button, buttons: event.buttons, tile: snapshot.tile },
            getActiveBranch(world).grid.width,
            getActiveBranch(world).grid.height,
          );
          buildInputState = result.state;
          applyBuildAction(result.action);

          if (result.action.type === 'start') {
            if (event.pointerType !== 'mouse') {
              renderer.canvas.setPointerCapture(event.pointerId);
            }
            return;
          }
        }

        function onPointerMove(event: PointerEvent): void {
          if (!inputEnabledRef.current) return;
          const snapshot = pointerSnapshot(event);
          lastPointer = snapshot;

          if (rightClickTracker !== null && rightClickTracker.pointerId === event.pointerId) {
            rightClickTracker = trackRightClickMove(
              rightClickTracker,
              event.clientX,
              event.clientY,
            );
          }

          const result = handleBuildPointerMove(
            buildInputState,
            { button: event.button, buttons: event.buttons, tile: snapshot.tile },
            getActiveBranch(world).grid.width,
            getActiveBranch(world).grid.height,
          );
          buildInputState = result.state;
          applyBuildAction(result.action);
          refreshHoverPreview();
        }

        function onPointerUp(event: PointerEvent): void {
          if (!inputEnabledRef.current) return;
          const snapshot = pointerSnapshot(event);
          lastPointer = snapshot;

          if (
            !pointerReleaseTargetsCanvas(event.clientX, event.clientY, renderer.canvas, (x, y) =>
              document.elementFromPoint(x, y),
            ) ||
            !pointInViewport(snapshot.point, stageHost.clientWidth, stageHost.clientHeight)
          ) {
            cancelActiveBuild();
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

          // Counter inspect: a single-tile left click with no build tool armed
          // is not a build commit at all — it pins the counter panel open (or
          // closes it when the click lands anywhere else).
          if (event.button === 0 && result.action.type === 'commit') {
            const drag = result.action.drag;
            const singleTileClick =
              drag.start.x === drag.current.x && drag.start.y === drag.current.y;
            if (singleTileClick && controller.getSnapshot().tool === null) {
              const simWorld = world as unknown as SimWorld;
              const hit = getActiveBranch(simWorld).items.find(
                (item) =>
                  item.type === 'teller-counter' &&
                  item.x === drag.start.x &&
                  item.y === drag.start.y,
              );
              if (hit !== undefined) {
                inspectedCounterId = hit.id;
                counterPanelRenderedKey = '';
              } else {
                closeCounterPanel();
              }
              updateCounterPanel();
            }
          }

          if (
            event.button === 2 &&
            rightClickTracker !== null &&
            rightClickTracker.pointerId === event.pointerId &&
            isCleanRightClick(rightClickTracker)
          ) {
            controller.setTool(null);
          }
          if (event.button === 2) {
            rightClickTracker = null;
          }
          refreshHoverPreview();
        }

        function onPointerCancel(): void {
          if (!inputEnabledRef.current) return;
          rightClickTracker = null;
          cancelActiveBuild();
        }

        function onLostPointerCapture(): void {
          if (!inputEnabledRef.current) return;
          if (buildInputState.phase === 'dragging') {
            cancelActiveBuild();
          }
        }

        function onPointerLeave(): void {
          if (!inputEnabledRef.current) return;
          lastPointer = null;
          if (activeDrag === null) {
            clearPreview();
          }
        }

        function onWheel(event: WheelEvent): void {
          if (!inputEnabledRef.current) return;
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

          renderer.redrawPeople(controller.getTickProgress());
          cameraFrame = requestAnimationFrame(updateCamera);
        }

        function onKeyDown(event: KeyboardEvent): void {
          if (!inputEnabledRef.current) return;
          if (isEditableKeyTarget(event.target)) {
            return;
          }

          const key = event.key.toLowerCase();
          if (key === 'escape') {
            cancelActiveBuild();
            closeCounterPanel();
            return;
          }

          if (key === 'r') {
            if (controller.getSnapshot().tool !== null) {
              if (doorToolArmed() && lastPointer !== null) {
                doorOrientationOverride =
                  effectiveDoorOrientation(lastPointer.tile) === 'horizontal'
                    ? 'vertical'
                    : 'horizontal';
              } else {
                controller.rotateItemFacing();
              }
              refreshHoverPreview();
            }
            return;
          }

          if (cameraKeys.keyDown(key)) {
            event.preventDefault();
          }
        }

        function onKeyUp(event: KeyboardEvent): void {
          if (!inputEnabledRef.current) return;
          cameraKeys.keyUp(event.key);
        }

        function clearHeldKeys(): void {
          cameraKeys.blur();
        }
        clearInputRef.current = clearHeldKeys;

        function onVisibilityChange(): void {
          if (document.hidden) {
            clearHeldKeys();
          }
        }

        function onContextMenu(event: MouseEvent): void {
          if (!inputEnabledRef.current) return;
          event.preventDefault();
        }

        function onResize(): void {
          renderer.resize();
          applyCamera();
          refreshPointerFromCamera();
        }

        const stopWatchingResize = watchStageResize(stageHost, onResize);

        camera = fitCameraToPlot(
          renderer.plotWidthPx,
          renderer.plotHeightPx,
          stageHost.clientWidth,
          stageHost.clientHeight,
        );
        applyCamera();
        renderer.redrawPeople(1);
        renderer.redrawBrokenMarkers();
        renderer.setHighlightEnclosed(controller.getSnapshot().highlightEnclosed);
        renderer.redrawHighlight();
        renderer.setRoomOverlayVisible(
          roomOverlayVisible(
            controller.getSnapshot().openBuildCategory,
            controller.getSnapshot().tool,
          ),
        );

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
            renderer.redrawRooms(controller.getRoomEvaluations());
            renderer.redrawBrokenMarkers();
            updateRoomPanel();
          }
          updateCounterPanel();
        });

        const unsubscribeState = controller.subscribe(() => {
          const snapshot = controller.getSnapshot();
          renderer.setHighlightEnclosed(snapshot.highlightEnclosed);
          renderer.setRoomOverlayVisible(
            roomOverlayVisible(snapshot.openBuildCategory, snapshot.tool),
          );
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
          window.removeEventListener(ART_CHANGED_EVENT, onArtChanged);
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
          stopWatchingResize();
          window.removeEventListener('resize', onResize);
          clearInputRef.current = null;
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
