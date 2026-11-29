import type { TilePosition } from '@reserve/sim';

export const LEFT_BUTTON_MASK = 1;
export const RIGHT_BUTTON_MASK = 2;
export const MIDDLE_BUTTON_MASK = 4;

export interface BuildPointerInput {
  button: number;
  buttons: number;
  tile: TilePosition;
}

export interface BuildDragState {
  start: TilePosition;
  current: TilePosition;
}

export interface BuildInputState {
  phase: 'idle' | 'dragging' | 'cancelled';
  drag: BuildDragState | null;
}

export type BuildInputAction =
  | { type: 'none' }
  | { type: 'start'; drag: BuildDragState }
  | { type: 'update'; drag: BuildDragState }
  | { type: 'commit'; drag: BuildDragState }
  | { type: 'cancel'; suppressPan: boolean };

export const initialBuildInputState: BuildInputState = { phase: 'idle', drag: null };

function copyPosition(position: TilePosition): TilePosition {
  return { x: position.x, y: position.y };
}

function clampTile(position: TilePosition, width: number, height: number): TilePosition {
  return {
    x: Math.min(width - 1, Math.max(0, position.x)),
    y: Math.min(height - 1, Math.max(0, position.y)),
  };
}

function inBounds(position: TilePosition, width: number, height: number): boolean {
  return position.x >= 0 && position.y >= 0 && position.x < width && position.y < height;
}

function cancel(
  state: BuildInputState,
  suppressPan: boolean,
): {
  state: BuildInputState;
  action: BuildInputAction;
} {
  if (state.phase !== 'dragging') {
    return { state, action: { type: 'none' } };
  }

  return {
    state: { phase: 'cancelled', drag: null },
    action: { type: 'cancel', suppressPan },
  };
}

export function handleBuildPointerDown(
  state: BuildInputState,
  input: BuildPointerInput,
  width: number,
  height: number,
): { state: BuildInputState; action: BuildInputAction } {
  if ((input.button === 2 || input.button === 1) && state.phase === 'dragging') {
    return cancel(state, true);
  }

  if (
    input.button === 0 &&
    input.buttons === LEFT_BUTTON_MASK &&
    state.phase === 'idle' &&
    inBounds(input.tile, width, height)
  ) {
    const drag = { start: copyPosition(input.tile), current: copyPosition(input.tile) };
    return { state: { phase: 'dragging', drag }, action: { type: 'start', drag } };
  }

  return { state, action: { type: 'none' } };
}

export function handleBuildPointerMove(
  state: BuildInputState,
  input: BuildPointerInput,
  width: number,
  height: number,
): { state: BuildInputState; action: BuildInputAction } {
  if (state.phase === 'cancelled' && (input.buttons & LEFT_BUTTON_MASK) === 0) {
    return { state: initialBuildInputState, action: { type: 'none' } };
  }

  if (state.phase !== 'dragging' || state.drag === null) {
    return { state, action: { type: 'none' } };
  }

  if ((input.buttons & (RIGHT_BUTTON_MASK | MIDDLE_BUTTON_MASK)) !== 0) {
    return cancel(state, true);
  }

  if ((input.buttons & LEFT_BUTTON_MASK) === 0) {
    return {
      state: initialBuildInputState,
      action: { type: 'cancel', suppressPan: false },
    };
  }

  const drag = {
    start: state.drag.start,
    current: clampTile(input.tile, width, height),
  };
  return { state: { phase: 'dragging', drag }, action: { type: 'update', drag } };
}

export function handleBuildPointerUp(
  state: BuildInputState,
  input: BuildPointerInput,
): { state: BuildInputState; action: BuildInputAction } {
  if (state.phase === 'cancelled') {
    if (input.button === 0 || (input.buttons & LEFT_BUTTON_MASK) === 0) {
      return { state: initialBuildInputState, action: { type: 'none' } };
    }
    return { state, action: { type: 'none' } };
  }

  if (state.phase !== 'dragging' || state.drag === null) {
    return { state, action: { type: 'none' } };
  }

  if (input.button === 1 || input.button === 2) {
    return cancel(state, true);
  }

  if (input.button !== 0) {
    return { state, action: { type: 'none' } };
  }

  if ((input.buttons & (RIGHT_BUTTON_MASK | MIDDLE_BUTTON_MASK)) !== 0) {
    return {
      state: initialBuildInputState,
      action: { type: 'cancel', suppressPan: true },
    };
  }

  return {
    state: initialBuildInputState,
    action: { type: 'commit', drag: state.drag },
  };
}

export function retargetBuildInput(
  state: BuildInputState,
  tile: TilePosition,
  width: number,
  height: number,
): { state: BuildInputState; action: BuildInputAction } {
  if (state.phase !== 'dragging' || state.drag === null) {
    return { state, action: { type: 'none' } };
  }

  const drag = {
    start: state.drag.start,
    current: clampTile(tile, width, height),
  };
  if (drag.current.x === state.drag.current.x && drag.current.y === state.drag.current.y) {
    return { state, action: { type: 'none' } };
  }

  return { state: { phase: 'dragging', drag }, action: { type: 'update', drag } };
}

export function pointInViewport(
  point: { x: number; y: number },
  width: number,
  height: number,
): boolean {
  return point.x >= 0 && point.y >= 0 && point.x < width && point.y < height;
}

export function cancelBuildInput(state: BuildInputState): {
  state: BuildInputState;
  action: BuildInputAction;
} {
  if (state.phase !== 'dragging') {
    return { state: initialBuildInputState, action: { type: 'none' } };
  }

  return {
    state: initialBuildInputState,
    action: { type: 'cancel', suppressPan: false },
  };
}
