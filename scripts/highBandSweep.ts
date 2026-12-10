// High-band rate sweep evidence: loose strictness, low 5.75%, medium 9.50%,
// high band swept over 11.00-14.00%. Reads world.loanBandStats at the end —
// per-assessed-band loans made, amount lent, defaults, interest, write-offs,
// recoveries — plus declinedTerms. No sim code changes.
// Usage: node scripts/highBandSweep.ts <shardIndex> <shardCount> <outFile>
import { writeFileSync } from 'node:fs';

import { createWorld, step, worldTimeAtTick } from '@reserve/sim';
import { paceBankCommands, send } from './paceBank.ts';

interface RunConfig {
  seed: number;
  plotId: 'edge-of-town' | 'high-street';
  highRateBps: number;
  accuracy: number;
  economy: 'steady' | 'slump-window';
}

const HIGH_RATES = [1100, 1150, 1200, 1250, 1300, 1400];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const HORIZON_DAYS = 168;
const SLUMP_START = 60;
const SLUMP_END = 120;

function configs(): RunConfig[] {
  const out: RunConfig[] = [];
  for (const highRateBps of HIGH_RATES) {
    for (const accuracy of [85, 100]) {
      for (const economy of ['steady', 'slump-window'] as const) {
        for (const plotId of ['edge-of-town', 'high-street'] as const) {
          for (const seed of SEEDS) {
            out.push({ seed, plotId, highRateBps, accuracy, economy });
          }
        }
      }
    }
  }
  return out;
}

function runOnce(config: RunConfig): Record<string, unknown> {
  const world = createWorld({ seed: config.seed, plotId: config.plotId });
  for (const command of paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true })) {
    send(world, command);
  }
  send(world, {
    type: 'staff.hire',
    role: 'loan-officer',
    branchId: 'branch-1',
    profile: { rarity: 'common', ratings: { accuracy: config.accuracy, speed: 50 } },
  } as never);
  send(world, { type: 'service.set', service: 'current', enabled: true });
  send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
  // Rates must stay ordered low <= medium <= high; set high first.
  send(world, { type: 'loans.set-band-rate', band: 'high', rateBps: config.highRateBps } as never);
  send(world, { type: 'loans.set-band-rate', band: 'medium', rateBps: 950 } as never);
  send(world, { type: 'loans.set-band-rate', band: 'low', rateBps: 575 } as never);
  send(world, { type: 'loans.set-strictness', strictness: 'loose' });

  const totalTicks = HORIZON_DAYS * 1440;
  while (world.tick < totalTicks) {
    step(world);
    const time = worldTimeAtTick(world.tick);
    if (time.minuteOfDay === 0) {
      const day = time.day;
      world.localEconomy.condition =
        config.economy === 'slump-window' && day >= SLUMP_START && day < SLUMP_END
          ? 'slump'
          : 'steady';
    }
  }
  const bands: Record<string, unknown> = {};
  let totalNet = 0;
  let totalLent = 0;
  for (const band of ['low', 'medium', 'high'] as const) {
    const stats = world.loanBandStats[band];
    const net = stats.interestReceived - stats.amountWrittenOff + stats.recovered;
    totalNet += net;
    totalLent += stats.amountLent;
    bands[band] = {
      loansMade: stats.loansMade,
      repaid: stats.repaid,
      defaulted: stats.defaulted,
      declinedTerms: stats.declinedTerms,
      amountLent: stats.amountLent,
      interestReceived: stats.interestReceived,
      amountWrittenOff: stats.amountWrittenOff,
      recovered: stats.recovered,
      net,
    };
  }
  return {
    ...config,
    bands,
    totalNet,
    totalLent,
    lendingProfitPerDay: totalNet / HORIZON_DAYS,
  };
}

const shardIndex = Number(process.argv[2] ?? 0);
const shardCount = Number(process.argv[3] ?? 1);
const outFile = process.argv[4] ?? 'hbsweep-out.jsonl';
const all = configs();
const mine = all.filter((_, index) => index % shardCount === shardIndex);
const lines: string[] = [];
for (const config of mine) {
  lines.push(JSON.stringify(runOnce(config)));
}
writeFileSync(outFile, lines.join(String.fromCharCode(10)) + String.fromCharCode(10));
console.log('shard ' + shardIndex + ': ' + mine.length + ' runs done');
