import { describe, expect, it } from 'vitest';

import {
  commandForCommit,
  commandForDrag,
  commandForHover,
  isMovedSellDrag,
} from '../packages/game/src/buildCommands';
import {
  activeToolSummary,
  categoryForTool,
  toggleToolSelection,
} from '../packages/game/src/buildMenu';
import {
  CLEAN_RIGHT_CLICK_THRESHOLD_PX,
  beginRightClick,
  isCleanRightClick,
  trackRightClickMove,
} from '../packages/game/src/cleanRightClick';
import { escapeLayerAction } from '../packages/game/src/escapeLayer';
import {
  handleBuildPointerDown,
  handleBuildPointerMove,
  handleBuildPointerUp,
  initialBuildInputState,
} from '../packages/game/src/buildInput';
import { isEditableKeyTarget } from '../packages/game/src/keyboardTargets';
import { roomPanelModel } from '../packages/game/src/roomPanelModel';

describe('neutral tool state produces no commands', () => {
  const tile = { x: 3, y: 4 };

  it('commandForDrag returns null for a null tool', () => {
    expect(commandForDrag(null, tile, { x: 6, y: 7 })).toBeNull();
  });

  it('commandForHover returns null for a null tool', () => {
    expect(commandForHover(null, tile)).toBeNull();
  });

  it('commandForCommit returns null for a null tool', () => {
    expect(commandForCommit(null, tile, tile)).toBeNull();
    expect(commandForCommit(null, tile, { x: 8, y: 8 })).toBeNull();
  });

  it('a null tool is never a moved sell drag', () => {
    expect(isMovedSellDrag(null, tile, { x: 9, y: 9 })).toBe(false);
  });
});

describe('rail summary and category in neutral', () => {
  it('the active-tool summary reads exactly Inspect', () => {
    expect(activeToolSummary(null, 'north')).toBe('Inspect');
  });

  it('no category is active for a null tool', () => {
    expect(categoryForTool(null)).toBeNull();
  });

  it('Inspect is not a menu entry, category or button', () => {
    expect(categoryForTool(null)).toBeNull();
    // neutral is the absence of a tool: there is no inspect tool id in the menu model
    expect(activeToolSummary(null, 'east')).toBe('Inspect');
  });
});

describe('toggle selection', () => {
  it('clicking the active tool deselects into neutral', () => {
    expect(toggleToolSelection('wall', 'wall')).toBeNull();
  });

  it('clicking another entry selects that tool', () => {
    expect(toggleToolSelection('wall', 'door')).toBe('door');
  });

  it('clicking an entry in neutral selects it', () => {
    expect(toggleToolSelection(null, 'wall')).toBe('wall');
  });

  it('reselection after deselection works', () => {
    const deselected = toggleToolSelection('wall', 'wall');
    expect(toggleToolSelection(deselected, 'wall')).toBe('wall');
  });
});

describe('layered Escape', () => {
  it('closes the flyout first when one is open, even with a tool active', () => {
    expect(escapeLayerAction(true, true)).toBe('close-flyout');
  });

  it('deselects the tool when no flyout is open', () => {
    expect(escapeLayerAction(false, true)).toBe('deselect-tool');
  });

  it('does nothing in neutral with no flyout open', () => {
    expect(escapeLayerAction(false, false)).toBe('none');
  });

  it('resolves exactly one layer per press: flyout open + tool active needs two presses', () => {
    const first = escapeLayerAction(true, true);
    expect(first).toBe('close-flyout');
    // after the flyout closes, the tool is still active: the second press deselects
    const second = escapeLayerAction(false, true);
    expect(second).toBe('deselect-tool');
  });

  it('editable targets suppress game shortcuts', () => {
    expect(isEditableKeyTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
    expect(isEditableKeyTarget(null)).toBe(false);
  });
});

describe('clean right-click tracking', () => {
  it('a press and release without movement is clean', () => {
    let tracker = beginRightClick(1, 100, 100, false);
    tracker = trackRightClickMove(tracker, 100, 100);
    expect(isCleanRightClick(tracker)).toBe(true);
  });

  it('movement beyond the threshold is not a clean click', () => {
    let tracker = beginRightClick(1, 100, 100, false);
    tracker = trackRightClickMove(tracker, 100 + CLEAN_RIGHT_CLICK_THRESHOLD_PX + 1, 100);
    expect(isCleanRightClick(tracker)).toBe(false);
  });

  it('movement within the threshold stays clean', () => {
    let tracker = beginRightClick(1, 100, 100, false);
    tracker = trackRightClickMove(tracker, 100 + CLEAN_RIGHT_CLICK_THRESHOLD_PX - 1, 100);
    expect(isCleanRightClick(tracker)).toBe(true);
  });

  it('a click that cancelled an in-progress drag never deselects', () => {
    const tracker = beginRightClick(1, 100, 100, true);
    expect(isCleanRightClick(tracker)).toBe(false);
  });

  it('diagonal movement is measured by distance, not per axis', () => {
    let tracker = beginRightClick(1, 100, 100, false);
    tracker = trackRightClickMove(tracker, 104, 104);
    expect(isCleanRightClick(tracker)).toBe(false);
  });
});

describe('hover inspection is tool-independent', () => {
  it('room popup model for a null tool with no hovered room is empty', () => {
    expect(roomPanelModel(null, null)).toBeNull();
  });

  it('room popup model still renders for a hovered room in neutral', () => {
    const hovered = {
      roomType: 'banking-hall' as const,
      valid: false,
      tiles: [],
      requirements: [
        { id: 'enclosed', text: 'The room is enclosed', met: false },
        { id: 'area', text: 'At least 20 interior tiles (currently 4)', met: false },
      ],
    };
    const model = roomPanelModel(null, hovered as never);
    expect(model).not.toBeNull();
    expect(model?.rows).toHaveLength(2);
  });
});

describe('mid-drag deselection (Escape is a universal back-out)', () => {
  const width = 24;
  const height = 18;

  function dragLifecycle(toolAtRelease: 'wall' | null): {
    commitAction: string;
    committed: unknown;
  } {
    // press with the tool armed: the drag begins
    let state = initialBuildInputState;
    const down = handleBuildPointerDown(
      state,
      { button: 0, buttons: 1, tile: { x: 4, y: 4 } },
      width,
      height,
    );
    state = down.state;
    expect(down.action.type).toBe('start');

    const move = handleBuildPointerMove(
      state,
      { button: -1, buttons: 1, tile: { x: 9, y: 4 } },
      width,
      height,
    );
    state = move.state;
    expect(move.action.type).toBe('update');

    // release: the input state machine still produces a commit action,
    // but the commit path reads the tool at event time
    const up = handleBuildPointerUp(state, { button: 0, buttons: 0, tile: { x: 9, y: 4 } });
    if (up.action.type !== 'commit') {
      return { commitAction: up.action.type, committed: null };
    }
    return {
      commitAction: up.action.type,
      committed: commandForCommit(toolAtRelease, up.action.drag.start, up.action.drag.current),
    };
  }

  it('a drag begun with a construction tool commits nothing when deselected before release', () => {
    const result = dragLifecycle(null);
    expect(result.commitAction).toBe('commit');
    expect(result.committed).toBeNull();
  });

  it('the same drag commits when the tool is still armed at release', () => {
    const result = dragLifecycle('wall');
    expect(result.commitAction).toBe('commit');
    expect(result.committed).toMatchObject({ type: 'build.wall' });
  });
});
