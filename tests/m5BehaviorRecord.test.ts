import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import {
  BEHAVIOR_SCENARIOS,
  runBehaviorRecord,
  type BehaviorRecordFile,
} from './helpers/m5BehaviorRecord.js';

function expectedRecord(): BehaviorRecordFile {
  return JSON.parse(
    gunzipSync(readFileSync('tests/fixtures/m5-behavior-record.json.gz')).toString('utf8'),
  ) as BehaviorRecordFile;
}

describe('M5 part 1 fixed behaviour record', () => {
  it('matches the pre-branch behaviour record exactly', { timeout: 60_000 }, () => {
    expect(runBehaviorRecord()).toEqual(expectedRecord());
  });

  it('scenario definitions cover the required behaviour', () => {
    expect(BEHAVIOR_SCENARIOS.map((scenario) => scenario.name)).toEqual([
      'savings-only',
      'lending-defaults-and-repayments',
      'building-and-staff-during-opening-hours',
    ]);
    expect(BEHAVIOR_SCENARIOS.every((scenario) => scenario.ticks >= 14 * 1_440)).toBe(true);
    expect(BEHAVIOR_SCENARIOS.every((scenario) => scenario.commandLog.length > 0)).toBe(true);

    const building = BEHAVIOR_SCENARIOS.find(
      (scenario) => scenario.name === 'building-and-staff-during-opening-hours',
    );
    expect(building).toBeDefined();
    const openingCommands = building?.commandLog.filter(
      (entry) => entry.tick > 0 && entry.tick % 1_440 < 540,
    );
    expect(openingCommands?.some((entry) => entry.command.type.startsWith('build.'))).toBe(true);
    expect(openingCommands?.some((entry) => entry.command.type === 'item.remove')).toBe(true);
    expect(openingCommands?.some((entry) => entry.command.type === 'staff.hire')).toBe(true);
    expect(openingCommands?.some((entry) => entry.command.type === 'staff.fire')).toBe(true);
  });

  it('baseline scenarios contain the behaviour they are meant to preserve', () => {
    const scenarios = expectedRecord().scenarios;
    const savings = scenarios.find((scenario) => scenario.name === 'savings-only');
    const lending = scenarios.find(
      (scenario) => scenario.name === 'lending-defaults-and-repayments',
    );
    const building = scenarios.find(
      (scenario) => scenario.name === 'building-and-staff-during-opening-hours',
    );
    expect(savings).toBeDefined();
    expect(lending).toBeDefined();
    expect(building).toBeDefined();

    const savingsFigures = savings?.snapshots.flatMap((snapshot) => [
      snapshot.customerFiguresToday,
      snapshot.customerFiguresYesterday,
    ]);
    expect(savingsFigures?.some((figures) => (figures['accountsOpened'] ?? 0) > 0)).toBe(true);
    expect(savingsFigures?.some((figures) => (figures['paidIn'] ?? 0) > 0)).toBe(true);
    expect(savingsFigures?.some((figures) => (figures['withdrawn'] ?? 0) > 0)).toBe(true);
    expect(savingsFigures?.some((figures) => (figures['accountsClosed'] ?? 0) > 0)).toBe(true);
    expect(lending?.snapshots.some((snapshot) => snapshot.loans.length > 0)).toBe(true);
    expect(
      lending?.snapshots.some(
        (snapshot) =>
          (snapshot.lendingFiguresToday['defaults'] ?? 0) +
            (snapshot.lendingFiguresYesterday['defaults'] ?? 0) >
          0,
      ),
    ).toBe(true);
    expect(
      lending?.snapshots.some(
        (snapshot) =>
          (snapshot.lendingFiguresToday['principalRepaid'] ?? 0) +
            (snapshot.lendingFiguresYesterday['principalRepaid'] ?? 0) >
          0,
      ),
    ).toBe(true);

    const acceptedOpeningCommands = building?.commandResults.filter(
      (result) => result.outcome === 'accepted' && result.tick > 0 && result.tick % 1_440 < 540,
    );
    const acceptedTypes = new Set(acceptedOpeningCommands?.map((result) => result.commandType));
    expect(acceptedTypes.has('build.foundation')).toBe(true);
    expect(acceptedTypes.has('build.demolish')).toBe(true);
    expect(acceptedTypes.has('item.remove')).toBe(true);
    expect(acceptedTypes.has('staff.hire')).toBe(true);
    expect(acceptedTypes.has('staff.fire')).toBe(true);
  });
});
