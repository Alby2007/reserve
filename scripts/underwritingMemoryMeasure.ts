/**
 * Parallel driver for the underwriting-memory measurement. leanBank runs one
 * seed range per process at roughly fifteen seconds a seed, so the fifty-seed
 * rows in docs/lean-bank-findings.md would take hours serially. This shards
 * the range across child processes — each running the same leanBank harness —
 * and merges the per-seed results into one output file carrying the raw runs
 * in seed order (the analysis recomputes summaries from the runs, so nothing
 * is averaged away).
 *
 * The sim is read from the repo the harness runs in: pass --repo to measure a
 * different checkout (the main worktree for "before" rows) without any code
 * switching. Whatever leanBank flags come after `--` pass through unchanged.
 *
 *   node scripts/underwritingMemoryMeasure.ts --repo .artifacts/cashrule-main \
 *     --seeds 1-50 --parallel 10 --out .artifacts/measure/before-50.json -- \
 *     --target-pence 3670000 --strictness normal --officer-accuracy 50 --label before
 */

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

function parseInteger(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${flag} must be a safe integer`);
  return parsed;
}

const args = process.argv.slice(2);
const passThroughIndex = args.indexOf('--');
if (passThroughIndex === -1) throw new Error('expected -- separating leanBank arguments');
const ownArgs = args.slice(0, passThroughIndex);
const leanBankArgs = args.slice(passThroughIndex + 1);

let repo = '.';
let seedsStart = 1;
let seedsEnd = 50;
let parallel = 8;
let out: string | null = null;
for (let index = 0; index < ownArgs.length; index += 1) {
  const arg = ownArgs[index];
  const value = ownArgs[index + 1];
  if (value === undefined) throw new Error(`missing value for ${String(arg)}`);
  index += 1;
  if (arg === '--repo') repo = value;
  else if (arg === '--seeds') {
    const match = /^(\d+)-(\d+)$/.exec(value);
    if (match === null) throw new Error('--seeds must use START-END');
    seedsStart = parseInteger(match[1] as string, arg);
    seedsEnd = parseInteger(match[2] as string, arg);
  } else if (arg === '--parallel') parallel = parseInteger(value, arg);
  else if (arg === '--out') out = value;
  else throw new Error(`unknown argument: ${String(arg)}`);
}
if (out === null) throw new Error('missing --out');
const outPath = out;

const total = seedsEnd - seedsStart + 1;
const shardCount = Math.min(parallel, total);
const shardSize = Math.ceil(total / shardCount);
interface Shard {
  start: number;
  end: number;
  file: string;
}
const shards: Shard[] = [];
for (
  let start = seedsStart, shardIndex = 0;
  start <= seedsEnd;
  start += shardSize, shardIndex += 1
) {
  const end = Math.min(start + shardSize - 1, seedsEnd);
  shards.push({ start, end, file: `${outPath}.shard${shardIndex}.json` });
}
mkdirSync(dirname(outPath), { recursive: true });

function runShard(shard: Shard): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'node',
      ['scripts/leanBank.ts', '--seeds', `${shard.start}-${shard.end}`, '--json', ...leanBankArgs],
      { cwd: repo },
    );
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
    child.on('close', (code) => {
      if (code !== 0) {
        reject(
          new Error(
            `shard ${shard.start}-${shard.end} exited ${code}: ${Buffer.concat(errChunks).toString('utf8').slice(-500)}`,
          ),
        );
        return;
      }
      writeFileSync(shard.file, Buffer.concat(chunks));
      resolve();
    });
  });
}

const queue = [...shards];
await Promise.all(
  Array.from({ length: parallel }, async () => {
    for (let shard = queue.shift(); shard !== undefined; shard = queue.shift()) {
      await runShard(shard);
    }
  }),
);

const mergedRuns: unknown[] = [];
let template: Record<string, unknown> | null = null;
for (const shard of shards) {
  const parsed = JSON.parse(readFileSync(shard.file, 'utf8')) as Record<string, unknown>;
  template ??= parsed;
  mergedRuns.push(...(parsed['runs'] as unknown[]));
}
if (template === null) throw new Error('no shards produced output');
writeFileSync(
  outPath,
  JSON.stringify({
    label: (template['config'] as Record<string, unknown>)['label'],
    config: template['config'],
    skipped: false,
    startingCashPence: template['startingCashPence'],
    buildCostPence: template['buildCostPence'],
    shards: shards.map((shard) => [shard.start, shard.end]),
    runs: mergedRuns,
  }),
);
console.log(`merged ${mergedRuns.length} seed runs into ${outPath}`);
