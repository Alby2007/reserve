import { describe, expect, it } from 'vitest';

import { toMoney } from '@reserve/sim';
import { GameController } from '../packages/game/src/gameController';
import {
  LIVELIHOOD_DISPLAY_NAMES,
  LIVELIHOOD_STORY_LINES,
  livelihoodFalseAlarmText,
  livelihoodRumourCardModel,
  livelihoodShockCardModel,
  livelihoodTownStatusText,
  loanBookByGroup,
} from '../packages/game/src/livelihoodDisplay';

describe('livelihood card copy', () => {
  it('every group has two story lines, each with a rumour and a shock phrasing', () => {
    for (const group of [
      'trades-and-works',
      'shops-and-market',
      'public-jobs',
      'farming',
    ] as const) {
      const lines = LIVELIHOOD_STORY_LINES[group];
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(line.rumour.length).toBeGreaterThan(10);
        expect(line.shock.length).toBeGreaterThan(10);
        expect(line.rumour).not.toBe(line.shock);
      }
    }
  });

  it('the shock lines are the brief examples verbatim', () => {
    const shocks = Object.values(LIVELIHOOD_STORY_LINES)
      .flat()
      .map((line) => line.shock);
    expect(shocks).toContain('Ashcombe Works is cutting shifts.');
    expect(shocks).toContain('Building work in the area has dried up.');
    expect(shocks).toContain('A supermarket has opened on the bypass.');
    expect(shocks).toContain('Market trade has collapsed this season.');
    expect(shocks).toContain('The council has announced budget cuts.');
    expect(shocks).toContain("The surgery is merging with Kingsford's.");
    expect(shocks).toContain('A wet summer has ruined the harvest.');
    expect(shocks).toContain('Farm prices have crashed.');
  });

  it('the rumour card carries the rumour line and what it would mean if true', () => {
    const card = livelihoodRumourCardModel('trades-and-works', 0);
    expect(card.paragraphs[0]).toBe('Talk in the market that the works may be cutting shifts.');
    expect(card.paragraphs.join(' ')).toContain('may struggle');
    // Words only: never the numbers behind the machinery.
    expect(card.paragraphs.join(' ')).not.toMatch(/\d+%/);
  });

  it('the shock card names the news, the borrowers and the savers, in words', () => {
    const card = livelihoodShockCardModel('farming', 0);
    expect(card.title).toBe('A wet summer has ruined the harvest.');
    expect(card.paragraphs.join(' ')).toContain('likely to struggle');
    expect(card.paragraphs.join(' ')).toContain('draw on their savings');
    expect(card.paragraphs.join(' ')).not.toMatch(/\d+%/);
    expect(card.paragraphs.join(' ')).not.toMatch(/\d+ days/);
  });

  it('the false-alarm notice matches the brief shape for every group', () => {
    expect(livelihoodFalseAlarmText('trades-and-works')).toBe(
      'The talk about the works came to nothing.',
    );
    for (const group of ['shops-and-market', 'public-jobs', 'farming'] as const) {
      expect(livelihoodFalseAlarmText(group)).toMatch(/^The talk about .+ came to nothing\.$/);
    }
  });
});

describe('loan book split by livelihood', () => {
  const borrowers = [
    { id: 'b1', person: { livelihood: 'farming' as const } },
    { id: 'b2', person: { livelihood: 'farming' as const } },
    { id: 'b3', person: { livelihood: 'trades-and-works' as const } },
  ];
  const loans = [
    { borrowerId: 'b1', outstanding: toMoney(60000) },
    { borrowerId: 'b2', outstanding: toMoney(40000) },
    { borrowerId: 'b3', outstanding: toMoney(100000) },
    { borrowerId: null, outstanding: toMoney(50000) },
  ];

  it('splits amounts and shares by group, with walk-ins in an other row', () => {
    const rows = loanBookByGroup(loans, borrowers, null, null);
    const farming = rows.find((row) => row.group === 'farming');
    expect(farming?.count).toBe(2);
    expect(farming?.outstandingPence).toBe(100000);
    expect(farming?.share).toBeCloseTo(0.4, 5);
    const trades = rows.find((row) => row.group === 'trades-and-works');
    expect(trades?.share).toBeCloseTo(0.4, 5);
    const other = rows.find((row) => row.group === 'other');
    expect(other?.count).toBe(1);
    expect(other?.share).toBeCloseTo(0.2, 5);
    // Empty groups still show so the shape of the book is visible.
    expect(rows.find((row) => row.group === 'public-jobs')?.count).toBe(0);
  });

  it('marks the group under rumour or shock, shock winning over rumour', () => {
    const rumour = {
      group: 'farming' as const,
      startDay: 4,
      resolveDay: 9,
      falseAlarm: false,
      lineIndex: 0,
    };
    const shock = { group: 'trades-and-works' as const, startDay: 10, lineIndex: 1 };
    const rows = loanBookByGroup(loans, borrowers, rumour, shock);
    expect(rows.find((row) => row.group === 'farming')?.mark).toBe('rumour');
    expect(rows.find((row) => row.group === 'trades-and-works')?.mark).toBe('shock');
    expect(rows.find((row) => row.group === 'public-jobs')?.mark).toBeNull();
    expect(rows.find((row) => row.group === 'other')?.mark).toBeNull();
  });

  it('an empty book shows zero shares rather than dividing by zero', () => {
    const rows = loanBookByGroup([], borrowers, null, null);
    for (const row of rows) {
      expect(row.share).toBe(0);
    }
  });
});

describe('town panel livelihood status', () => {
  it('is null when nothing is afoot', () => {
    expect(livelihoodTownStatusText(null, null, 20)).toBeNull();
  });

  it('names the shock and its age', () => {
    const text = livelihoodTownStatusText(
      null,
      { group: 'farming', startDay: 10, lineIndex: 0 },
      15,
    );
    expect(text).toContain('A wet summer has ruined the harvest.');
    expect(text).toContain('5 days ago');
  });

  it('names the rumour and its age while the talk is live', () => {
    const text = livelihoodTownStatusText(
      { group: 'trades-and-works', startDay: 4, resolveDay: 9, falseAlarm: false, lineIndex: 0 },
      null,
      5,
    );
    expect(text).toContain('Talk in the market');
    expect(text).toContain('1 day ago');
  });

  it('says started today on the first day', () => {
    const text = livelihoodTownStatusText(
      null,
      { group: 'farming', startDay: 10, lineIndex: 0 },
      10,
    );
    expect(text).toContain('started today');
  });
});

describe('livelihood events in the game controller', () => {
  function freshController(): GameController {
    return new GameController(11, 'edge-of-town', true);
  }

  interface Internals {
    noteLivelihoodEvent: (
      events: readonly { type: string; group: 'farming'; lineIndex: number }[],
    ) => void;
    snapshot: unknown;
    createSnapshot: () => unknown;
    speed: number;
    lastMessage: { text: string; tone: string } | null;
  }

  function internalsOf(controller: GameController): Internals {
    return controller as unknown as Internals;
  }

  it('a rumour pauses the game and opens its card once', () => {
    const controller = freshController();
    const internals = internalsOf(controller);
    internals.speed = 1;
    internals.noteLivelihoodEvent([{ type: 'livelihood.rumour', group: 'farming', lineIndex: 0 }]);
    internals.snapshot = internals.createSnapshot();
    expect(internals.speed).toBe(0);
    expect(controller.getSnapshot().livelihoodRumourOpen).toBe(true);
    expect(controller.getSnapshot().livelihoodRumourCard).toEqual({
      group: 'farming',
      lineIndex: 0,
    });
    controller.dismissLivelihoodRumour();
    expect(controller.getSnapshot().livelihoodRumourOpen).toBe(false);
  });

  it('a shock pauses the game, opens its card and closes the rumour card', () => {
    const controller = freshController();
    const internals = internalsOf(controller);
    internals.speed = 1;
    internals.noteLivelihoodEvent([{ type: 'livelihood.rumour', group: 'farming', lineIndex: 0 }]);
    internals.noteLivelihoodEvent([{ type: 'livelihood.shock', group: 'farming', lineIndex: 0 }]);
    internals.snapshot = internals.createSnapshot();
    expect(internals.speed).toBe(0);
    expect(controller.getSnapshot().livelihoodShockOpen).toBe(true);
    expect(controller.getSnapshot().livelihoodRumourOpen).toBe(false);
    controller.dismissLivelihoodShock();
    expect(controller.getSnapshot().livelihoodShockOpen).toBe(false);
  });

  it('a faded rumour shows the short notice and never pauses', () => {
    const controller = freshController();
    const internals = internalsOf(controller);
    internals.speed = 1;
    internals.noteLivelihoodEvent([
      { type: 'livelihood.rumour-faded', group: 'farming', lineIndex: 0 },
    ]);
    expect(internals.speed).toBe(1);
    expect(internals.lastMessage?.text).toBe('The talk about the farms came to nothing.');
    expect(internals.lastMessage?.tone).toBe('info');
  });

  it('the snapshot carries the loan book split and the town mix', () => {
    const controller = freshController();
    const snapshot = controller.getSnapshot();
    expect(snapshot.loanBookByGroup.length).toBeGreaterThanOrEqual(4);
    expect(snapshot.livelihoodMix.length).toBe(4);
    const trades = snapshot.livelihoodMix.find((entry) => entry.group === 'trades-and-works');
    expect(trades?.share).toBe(45);
    // No cards open in a fresh world; the rumour/shock state is empty.
    expect(snapshot.livelihoodRumourOpen).toBe(false);
    expect(snapshot.livelihoodShockOpen).toBe(false);
    expect(snapshot.livelihoodRumour).toBeNull();
    expect(snapshot.livelihoodShock).toBeNull();
    expect(snapshot.livelihoodTownStatusText).toBeNull();
  });

  it('display names cover every group in the mix', () => {
    const controller = freshController();
    for (const entry of controller.getSnapshot().livelihoodMix) {
      expect(LIVELIHOOD_DISPLAY_NAMES[entry.group].length).toBeGreaterThan(3);
    }
  });
});
