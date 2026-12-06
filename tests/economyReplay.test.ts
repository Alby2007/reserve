import { describe, expect, it } from 'vitest';

import { replay, SAVE_VERSION, type Command } from '@reserve/sim';

import { replayExported } from '../scripts/economyReplay.ts';
import { parseExportedReplay, replayWindows } from '../scripts/economyReplayShared.ts';

describe('replay windows', () => {
  it('uses the requested windows for a 74-day run', () => {
    expect(replayWindows(74).map((window) => window.label)).toEqual([
      '1–7',
      '8–14',
      '15–28',
      '29–42',
      '43–56',
      '57–74',
    ]);
  });

  it('truncates windows to shorter runs and extends the final window for longer runs', () => {
    expect(replayWindows(3).map((window) => window.label)).toEqual(['1–3']);
    expect(replayWindows(56).map((window) => window.label)).toEqual([
      '1–7',
      '8–14',
      '15–28',
      '29–42',
      '43–56',
    ]);
    expect(replayWindows(112).map((window) => window.label)).toEqual([
      '1–7',
      '8–14',
      '15–28',
      '29–42',
      '43–56',
      '57–112',
    ]);
  });
});

describe('exported replay parsing and verification', () => {
  it('replays a generated fixture, verifies its hash and reports rejected commands', () => {
    const config = { seed: 42 };
    const commandLog = [
      { tick: 0, command: { type: 'debug.spend', amount: 100 } as Command },
      { tick: 5, command: { type: 'debug.spend', amount: 0 } as Command },
      { tick: 20, command: { type: 'debug.spend', amount: 200 } as Command },
    ];
    const finalTick = 40;
    const verified = replay(config, commandLog, finalTick);
    const exported = parseExportedReplay(
      JSON.stringify({
        saveVersion: SAVE_VERSION,
        config,
        commandLog,
        finalTick,
        finalHash: verified.hash,
      }),
    );

    const result = replayExported(exported);
    expect(result.hash).toBe(verified.hash);
    expect(result.hashMatches).toBe(true);
    expect(result.rejectedCommands).toEqual([
      {
        tick: 5,
        commandType: 'debug.spend',
        reason: 'spend amount must be a positive integer number of pence',
      },
    ]);
  });

  it('rejects unsupported save versions', () => {
    for (const saveVersion of [SAVE_VERSION - 1, SAVE_VERSION + 1]) {
      expect(() =>
        parseExportedReplay(
          JSON.stringify({
            saveVersion,
            config: { seed: 1 },
            commandLog: [],
            finalTick: 0,
            finalHash: 'x',
          }),
        ),
      ).toThrow('unsupported replay save version');
    }
  });

  it('rejects non-decreasing command ordering violations', () => {
    expect(() =>
      parseExportedReplay(
        JSON.stringify({
          saveVersion: SAVE_VERSION,
          config: { seed: 1 },
          commandLog: [
            { tick: 5, command: { type: 'debug.spend', amount: 1 } },
            { tick: 4, command: { type: 'debug.spend', amount: 1 } },
          ],
          finalTick: 5,
          finalHash: 'x',
        }),
      ),
    ).toThrow('non-decreasing');
  });
});
