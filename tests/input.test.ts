import { applyCommand, createWorld, hashWorld, replay, type Command } from '@reserve/sim';
import { describe, expect, it } from 'vitest';

import {
  cancelBuildInput,
  handleBuildPointerDown,
  handleBuildPointerMove,
  handleBuildPointerUp,
  initialBuildInputState,
  pointInViewport,
  retargetBuildInput,
  type BuildInputState,
} from '../packages/game/src/buildInput';
import { commandForHover, ghostFacingForCommand } from '../packages/game/src/buildCommands';
import { CameraKeyInput } from '../packages/game/src/cameraInput';
import { clampCursorPreviewPosition } from '../packages/game/src/cursorPreview';
import { GameController } from '../packages/game/src/gameController';

function down(x: number, y: number) {
  return { button: 0, buttons: 1, tile: { x, y } };
}

describe('build input state machine', () => {
  it('ignores a left press that starts outside the plot even when dragged inside', () => {
    let state: BuildInputState = initialBuildInputState;

    const started = handleBuildPointerDown(state, down(-1, 2), 40, 30);
    state = started.state;
    expect(started.action.type).toBe('none');

    const moved = handleBuildPointerMove(
      state,
      { button: -1, buttons: 1, tile: { x: 2, y: 2 } },
      40,
      30,
    );
    state = moved.state;
    expect(moved.action.type).toBe('none');

    const released = handleBuildPointerUp(state, { button: 0, buttons: 0, tile: { x: 2, y: 2 } });
    expect(released.action.type).toBe('none');
    expect(released.state.phase).toBe('idle');
  });

  it('does not start a new build drag while another mouse button is already held', () => {
    const result = handleBuildPointerDown(
      initialBuildInputState,
      { button: 0, buttons: 3, tile: { x: 2, y: 2 } },
      40,
      30,
    );

    expect(result.action.type).toBe('none');
    expect(result.state.phase).toBe('idle');
  });

  it('cancels when a right button chord arrives as pointermove and never commits', () => {
    let state: BuildInputState = initialBuildInputState;
    const start = handleBuildPointerDown(state, down(2, 2), 40, 30);
    state = start.state;
    expect(start.action.type).toBe('start');

    const chord = handleBuildPointerMove(
      state,
      { button: -1, buttons: 3, tile: { x: 5, y: 2 } },
      40,
      30,
    );
    state = chord.state;
    expect(chord.action).toEqual({ type: 'cancel', suppressPan: true });
    expect(state.phase).toBe('cancelled');

    const rightUp = handleBuildPointerUp(state, { button: 2, buttons: 1, tile: { x: 5, y: 2 } });
    state = rightUp.state;
    expect(rightUp.action.type).toBe('none');

    const leftUp = handleBuildPointerUp(state, { button: 0, buttons: 0, tile: { x: 5, y: 2 } });
    expect(leftUp.action.type).toBe('none');
    expect(leftUp.state.phase).toBe('idle');
  });

  it('does not commit when the left button is released before the right button after cancellation', () => {
    let state: BuildInputState = initialBuildInputState;
    state = handleBuildPointerDown(state, down(2, 2), 40, 30).state;
    state = handleBuildPointerMove(
      state,
      { button: -1, buttons: 3, tile: { x: 5, y: 2 } },
      40,
      30,
    ).state;

    const leftUpFirst = handleBuildPointerUp(state, {
      button: 0,
      buttons: 2,
      tile: { x: 5, y: 2 },
    });
    expect(leftUpFirst.action.type).toBe('none');
    expect(leftUpFirst.state.phase).toBe('idle');

    const rightUp = handleBuildPointerUp(leftUpFirst.state, {
      button: 2,
      buttons: 0,
      tile: { x: 5, y: 2 },
    });
    expect(rightUp.action.type).toBe('none');
    expect(rightUp.state.phase).toBe('idle');
  });

  it('cancels an active drag on pointer cancellation or lost capture', () => {
    let state: BuildInputState = initialBuildInputState;
    state = handleBuildPointerDown(state, down(2, 2), 40, 30).state;

    const cancelled = cancelBuildInput(state);
    expect(cancelled.action.type).toBe('cancel');
    expect(cancelled.state).toEqual(initialBuildInputState);

    const release = handleBuildPointerUp(cancelled.state, {
      button: 0,
      buttons: 0,
      tile: { x: 5, y: 2 },
    });
    expect(release.action.type).toBe('none');
  });

  it('retargets an active drag when the tile under a still cursor changes with the camera', () => {
    let state: BuildInputState = initialBuildInputState;
    state = handleBuildPointerDown(state, down(2, 2), 40, 30).state;
    state = handleBuildPointerMove(
      state,
      { button: -1, buttons: 1, tile: { x: 3, y: 2 } },
      40,
      30,
    ).state;

    const retargeted = retargetBuildInput(state, { x: 6, y: 4 }, 40, 30);
    expect(retargeted.action).toEqual({
      type: 'update',
      drag: { start: { x: 2, y: 2 }, current: { x: 6, y: 4 } },
    });
  });

  it('treats releases outside the canvas viewport as outside the build surface', () => {
    expect(pointInViewport({ x: 10, y: 10 }, 100, 80)).toBe(true);
    expect(pointInViewport({ x: 10, y: -1 }, 100, 80)).toBe(false);
    expect(pointInViewport({ x: 10, y: 80 }, 100, 80)).toBe(false);
    expect(pointInViewport({ x: 100, y: 10 }, 100, 80)).toBe(false);
  });

  it('clamps movement only after a drag has started inside the plot', () => {
    let state: BuildInputState = initialBuildInputState;
    state = handleBuildPointerDown(state, down(2, 2), 40, 30).state;
    const moved = handleBuildPointerMove(
      state,
      { button: -1, buttons: 1, tile: { x: -8, y: 99 } },
      40,
      30,
    );

    expect(moved.action).toEqual({
      type: 'update',
      drag: { start: { x: 2, y: 2 }, current: { x: 0, y: 29 } },
    });
  });
});

describe('cursor preview positioning', () => {
  it('keeps long preview tooltips inside the viewport for clamping and wrapping', () => {
    expect(clampCursorPreviewPosition({ x: 390, y: 270 }, 400, 300, 180, 60)).toEqual({
      x: 216,
      y: 236,
    });
    expect(clampCursorPreviewPosition({ x: -30, y: -30 }, 400, 300, 180, 60)).toEqual({
      x: 0,
      y: 0,
    });
  });
});

describe('camera key input', () => {
  it('clears held pan keys when window focus is lost', () => {
    const input = new CameraKeyInput();
    input.keyDown('d');
    input.keyDown('ArrowUp');
    expect(input.direction()).toEqual({ x: 1, y: -1 });

    input.blur();
    expect(input.direction()).toEqual({ x: 0, y: 0 });
    expect(input.isPressed('d')).toBe(false);
    expect(input.isPressed('arrowup')).toBe(false);
  });
});

describe('item facing preview input', () => {
  it('updates the item placement ghost facing when R rotates the controller facing', () => {
    const controller = new GameController(42);
    expect(controller.getSnapshot().itemFacing).toBe('north');

    controller.rotateItemFacing();
    const command = commandForHover(
      'item-safe',
      { x: 4, y: 4 },
      controller.getSnapshot().itemFacing,
    );
    expect(command).toMatchObject({ type: 'item.place', facing: 'east' });
    expect(ghostFacingForCommand(command!)).toBe('east');
    expect(ghostFacingForCommand({ type: 'room.clear', x: 4, y: 4 })).toBe(null);
  });
});

describe('pause speed memory', () => {
  it('space-style pause toggle resumes the previous non-zero speed', () => {
    const controller = new GameController(42);
    controller.setSpeed(4);
    controller.togglePause();
    expect(controller.getSnapshot().speed).toBe(0);

    controller.togglePause();
    expect(controller.getSnapshot().speed).toBe(4);
  });
});

describe('malformed replay commands', () => {
  it('returns rejections rather than throwing during replay', () => {
    const malformedLog = [
      { tick: 0, command: { type: 'build.wall' } as Command },
      { tick: 0, command: { type: 'build.floor' } as Command },
    ];
    const result = replay(
      { seed: 42, startingCash: 10_000_000, width: 40, height: 30 },
      malformedLog,
      0,
    );
    const untouched = createWorld({ seed: 42, startingCash: 10_000_000, width: 40, height: 30 });

    expect(result.hash).toBe(hashWorld(untouched));
    expect(applyCommand(untouched, { type: 'build.door' })).toHaveLength(1);
  });
});
