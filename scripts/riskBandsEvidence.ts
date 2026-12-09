// Risk-band evidence: per-band lending economics BEFORE vs AFTER.
// Matrix: 3 band styles x 2 officer accuracies x 3 economy modes x 2 plots x 12 seeds.
// Run identically against main and the branch; output is JSONL per run.
// Usage: node scripts/riskBandsEvidence.ts <shardIndex> <shardCount> <outFile>
import { writeFileSync } from 'node:fs';

import { createWorld, step, worldTimeAtTick, type World } from '@reserve/sim';
import { paceBankCommands, send } from './paceBank.ts';

interface RunConfig {
  seed: number;
  plotId: 'edge-of-town' | 'high-street';
  band: 'low' | 'medium' | 'high';
  accuracy: number;
  economy: 'natural' | 'steady' | 'slump-window';
}

const BANDS: Record<string, { strictness: 'strict' | 'normal' | 'loose'; rates: Record<string, number> }> = {
  low: { strictness: 'strict', rates: { low: 575, medium: 950, high: 1400 } },
  medium: { strictness: 'normal', rates: { low: 575, medium: 950, high: 1400 } },
  high: { strictness: 'loose', rates: { low: 575, medium: 950, high: 1400 } },
};

const HORIZON_DAYS = 168;
const SLUMP_START = 60;
const SLUMP_END = 120;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function configs(): RunConfig[] {
  const out: RunConfig[] = [];
  for (const band of ['high', 'medium', 'low'] as const) {
    for (const accuracy of [85, 100]) {
      for (const economy of ['natural', 'steady', 'slump-window'] as const) {
        for (const plotId of ['edge-of-town', 'high-street'] as const) {
          for (const seed of SEEDS) {
            out.push({ seed, plotId, band, accuracy, economy });
          }
        }
      }
    }
  }
  return out;
}

function forceEconomy(world: World, day: number, mode: RunConfig['economy']): void {
  if (mode === 'steady') world.localEconomy.condition = 'steady';
  if (mode === 'slump-window') {
    world.localEconomy.condition = day >= SLUMP_START && day < SLUMP_END ? 'slump' : 'steady';
  }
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
  const style = BANDS[config.band]!;
  for (const band of ['high', 'medium', 'low'] as const) {
    send(world, { type: 'loans.set-band-rate', band, rateBps: style.rates[band]! } as never);
  }
  send(world, { type: 'loans.set-strictness', strictness: style.strictness });

  const truthByLoan = new Map<string, string>();
  const amountByLoan = new Map<string, number>();
  const seen = new Set<string>();
  let amountLentTotal = 0;
  let interestReceived = 0;
  let amountWrittenOff = 0;
  let recovered = 0;
  let approvals = 0;
  let defaultsCount = 0;
  // Slump-window tracking: defaults whose trouble day fell inside the window.
  let profitStartDay = -1;

  const totalTicks = HORIZON_DAYS * 1440;
  while (world.tick < totalTicks) {
    step(world);
    const time = worldTimeAtTick(world.tick);
    if (time.minuteOfDay === 0) {
      const day = time.day;
      forceEconomy(world, day, config.economy);
      const figures = world.lendingFiguresYesterday;
      approvals += figures.approved;
      amountLentTotal += figures.amountLent;
      interestReceived += figures.interestReceived;
      amountWrittenOff += figures.amountWrittenOff;
      recovered += figures.recovered;
      defaultsCount += figures.defaults;
      // Record truth for newly-seen loans.
      for (const loan of world.loans) {
        if (!seen.has(loan.id)) {
          seen.add(loan.id);
          const borrower = world.borrowers.find((b) => b.id === loan.borrowerId);
          truthByLoan.set(loan.id, borrower?.creditworthiness ?? 'walk-in');
          amountByLoan.set(loan.id, loan.amount);
        }
      }
    }
  }
  // Final-day figures plus truth mix of everything ever approved.
  const mix: Record<string, number> = { low: 0, medium: 0, high: 0, 'walk-in': 0 };
  for (const truth of truthByLoan.values()) mix[truth] = (mix[truth] ?? 0) + 1;
  // Loans still active or in recovery at the end count as not yet resolved;
  // write-offs already landed in the figures above.
  const yourMoneyStart = 0;
  void yourMoneyStart;
  const net = interestReceived - amountWrittenOff + recovered;
  return {
    ...config,
    approvals,
    mix,
    defaultsCount,
    amountLentTotal,
    interestReceived,
    amountWrittenOff,
    recovered,
    net,
    netPer100: amountLentTotal > 0 ? (net / amountLentTotal) * 100 * 100 : 0, // pence per 100 pounds... computed raw
    profitPerDay: net / HORIZON_DAYS,
    loansOnBooks: world.loans.length,
  };
}

const shardIndex = Number(process.argv[2] ?? 0);
const shardCount = Number(process.argv[3] ?? 1);
const outFile = process.argv[4] ?? 'riskbands-out.jsonl';
const all = configs();
const mine = all.filter((_, index) => index % shardCount === shardIndex);
const lines: string[] = [];
for (const config of mine) {
  const result = runOnce(config);
  lines.push(JSON.stringify(result));
}
writeFileSync(outFile, lines.join(String.fromCharCode(10)) + String.fromCharCode(10));
console.log(`shard ${shardIndex}: ${mine.length} runs done`);
