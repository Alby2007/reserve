import { readFileSync, readdirSync } from 'node:fs';

import { createWorld, effectiveRateThresholdBps, toleranceDefaultFactorBps } from '@reserve/sim';

interface BandStats {
  loansMade: number;
  repaid: number;
  defaulted: number;
  declinedTerms: number;
  amountLent: number;
  interestReceived: number;
  amountWrittenOff: number;
  recovered: number;
  net: number;
}

interface Row {
  seed: number;
  plotId: string;
  highRateBps: number;
  accuracy: number;
  economy: string;
  bands: Record<'low' | 'medium' | 'high', BandStats>;
  totalNet: number;
  totalLent: number;
  lendingProfitPerDay: number;
}

type Pair = [before: Row, after: Row];

interface PairedMetric {
  before: number[];
  after: number[];
  delta: number[];
  medianBefore: number;
  medianAfter: number;
  medianDelta: number;
  rangeBefore: [number, number];
  rangeAfter: [number, number];
  n: number;
}

const [beforeDir, afterDir] = process.argv.slice(2);
if (!beforeDir || !afterDir) {
  console.error('usage: node scripts/highBandSweepPairedAnalyze.ts <before-dir> <after-dir>');
  process.exit(1);
}

function load(dir: string): Row[] {
  const rows: Row[] = [];
  for (const file of readdirSync(dir)) {
    if (!/^hb-\d+\.jsonl$/.test(file)) continue;
    for (const line of readFileSync(`${dir}/${file}`, 'utf8').split('\n')) {
      if (line.trim()) rows.push(JSON.parse(line) as Row);
    }
  }
  return rows;
}

const key = (row: Row): string =>
  [row.seed, row.plotId, row.highRateBps, row.accuracy, row.economy].join('|');
const net100 = (band: BandStats): number =>
  band.amountLent > 0 ? (band.net / band.amountLent) * 100 : Number.NaN;
const defaultRate = (band: BandStats): number =>
  band.loansMade > 0 ? band.defaulted / band.loansMade : Number.NaN;

function median(xs: number[]): number {
  if (xs.length === 0) return Number.NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
function minMax(xs: number[]): [number, number] {
  if (xs.length === 0) return [Number.NaN, Number.NaN];
  return [Math.min(...xs), Math.max(...xs)];
}
function pairedMetric(pairs: Pair[], select: (row: Row) => number): PairedMetric {
  const before: number[] = [];
  const after: number[] = [];
  const delta: number[] = [];
  for (const [b, a] of pairs) {
    const x = select(b);
    const y = select(a);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    before.push(x);
    after.push(y);
    delta.push(y - x);
  }
  return {
    before,
    after,
    delta,
    medianBefore: median(before),
    medianAfter: median(after),
    medianDelta: median(delta),
    rangeBefore: minMax(before),
    rangeAfter: minMax(after),
    n: delta.length,
  };
}
const signed = (x: number, digits = 0): string => `${x >= 0 ? '+' : ''}${x.toFixed(digits)}`;
const money = (x: number): string => `£${x.toFixed(2)}`;
const signedMoney = (x: number): string =>
  `${x >= 0 ? '+' : x < 0 ? '-' : ''}£${Math.abs(x).toFixed(2)}`;
const netCell = (m: PairedMetric): string =>
  `${money(m.medianBefore)} (${m.rangeBefore[0].toFixed(2)}..${m.rangeBefore[1].toFixed(2)})`;
const netAfterCell = (m: PairedMetric): string =>
  `${money(m.medianAfter)} (${m.rangeAfter[0].toFixed(2)}..${m.rangeAfter[1].toFixed(2)})`;

const beforeRows = load(beforeDir);
const afterRows = load(afterDir);
const beforeByKey = new Map(beforeRows.map((row) => [key(row), row]));
const pairs: Pair[] = [];
let missing = 0;
for (const after of afterRows) {
  const before = beforeByKey.get(key(after));
  if (before) pairs.push([before, after]);
  else missing += 1;
}
console.log(
  `paired ${pairs.length} runs (before ${beforeRows.length}, after ${afterRows.length}, missing ${missing})`,
);

for (const accuracy of [85, 100]) {
  for (const economy of ['steady', 'slump-window']) {
    console.log(
      `\n#### Officer accuracy ${accuracy}, ${economy === 'steady' ? 'forced steady' : 'slump window days 60-120'}\n`,
    );
    console.log(
      '| high rate | high loans made B→A (paired Δ) | high declined terms B→A (paired Δ) | high default rate B→A (paired Δ) | high net per £100 BEFORE median (range) | AFTER median (range) | paired Δ net median |',
    );
    console.log('| --- | --- | --- | --- | --- | --- | --- |');
    for (const rate of [1100, 1150, 1200, 1250, 1300, 1400]) {
      const cellPairs = pairs.filter(
        ([b]) => b.highRateBps === rate && b.accuracy === accuracy && b.economy === economy,
      );
      const loans = pairedMetric(cellPairs, (row) => row.bands.high.loansMade);
      const declined = pairedMetric(cellPairs, (row) => row.bands.high.declinedTerms);
      const defs = pairedMetric(cellPairs, (row) => defaultRate(row.bands.high));
      const net = pairedMetric(cellPairs, (row) => net100(row.bands.high));
      console.log(
        `| ${(rate / 100).toFixed(2)}% | ${loans.medianBefore.toFixed(0)}→${loans.medianAfter.toFixed(0)} (${signed(loans.medianDelta)}) | ${declined.medianBefore.toFixed(0)}→${declined.medianAfter.toFixed(0)} (${signed(declined.medianDelta)}) | ${(defs.medianBefore * 100).toFixed(1)}%→${(defs.medianAfter * 100).toFixed(1)}% (${signed(defs.medianDelta * 100, 1)}pt) | ${netCell(net)} | ${netAfterCell(net)} | ${signedMoney(net.medianDelta)} (n=${net.n}) |`,
      );
    }
  }
}

console.log('\n### Pooled high-band default-rate shape\n');
console.log(
  'Each cell pools every high-band loan across the 24 seed/plot runs, so rare-event noise is lower than in the per-run medians above. Format is BEFORE→AFTER.\n',
);
console.log('| officer | economy | 11.00% | 11.50% | 12.00% | 12.50% | 13.00% | 14.00% |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const accuracy of [85, 100]) {
  for (const economy of ['steady', 'slump-window']) {
    const cells = [1100, 1150, 1200, 1250, 1300, 1400].map((rate) => {
      const cellPairs = pairs.filter(
        ([b]) => b.highRateBps === rate && b.accuracy === accuracy && b.economy === economy,
      );
      const pooled = (index: 0 | 1): string => {
        const loans = cellPairs.reduce((sum, pair) => sum + pair[index].bands.high.loansMade, 0);
        const defaults = cellPairs.reduce((sum, pair) => sum + pair[index].bands.high.defaulted, 0);
        return loans > 0 ? `${((defaults / loans) * 100).toFixed(1)}%` : 'n/a';
      };
      return `${pooled(0)}→${pooled(1)}`;
    });
    console.log(`| ${accuracy} | ${economy} | ${cells.join(' | ')} |`);
  }
}

console.log('\n### Static acceptor factor means\n');
console.log(
  'Mean hidden adverse-selection factor among initial-pool borrowers from seeds 1-12 who would accept each offer, by true creditworthiness. This diagnostic uses the unchanged borrower-generation code and explains the selection pressure behind the sweep outcomes.\n',
);
console.log('| offer | low truth | medium truth | high truth |');
console.log('| --- | --- | --- | --- |');
const initialPoolBorrowers = Array.from({ length: 12 }, (_, index) => index + 1).flatMap((seed) =>
  createWorld({ seed }).town.residents.filter((resident) => resident.wouldEverBorrow),
);
const acceptorCell = (rateBps: number, truth: 'low' | 'medium' | 'high'): string => {
  const factors = initialPoolBorrowers
    .filter(
      (borrower) =>
        borrower.creditworthiness === truth &&
        rateBps <= effectiveRateThresholdBps(truth, borrower.rateThresholdBps),
    )
    .map((borrower) => toleranceDefaultFactorBps(borrower.rateThresholdBps) / 10_000);
  if (factors.length === 0) return '—';
  const mean = factors.reduce((sum, factor) => sum + factor, 0) / factors.length;
  return `${mean.toFixed(3)} (n=${factors.length})`;
};
for (const [label, rateBps] of [
  ['high 11.00%', 1100],
  ['high 11.50%', 1150],
  ['high 12.00%', 1200],
  ['high 12.50%', 1250],
  ['high 13.00%', 1300],
  ['high 14.00%', 1400],
  ['fixed low 5.75%', 575],
  ['fixed medium 9.50%', 950],
] as const) {
  console.log(
    `| ${label} | ${acceptorCell(rateBps, 'low')} | ${acceptorCell(rateBps, 'medium')} | ${acceptorCell(rateBps, 'high')} |`,
  );
}

console.log('\n### Fixed-rate low and medium bands, pooled across the six high-rate rows\n');
console.log(
  'Each row pools the 144 paired runs for that officer/economy (6 high-rate rows x 12 seeds x 2 plots).\n',
);
console.log(
  '| band | officer | economy | default rate B→A (paired Δ) | net per £100 BEFORE median (range) | AFTER median (range) | paired Δ net median |',
);
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const band of ['low', 'medium'] as const) {
  for (const accuracy of [85, 100]) {
    for (const economy of ['steady', 'slump-window']) {
      const cellPairs = pairs.filter(([b]) => b.accuracy === accuracy && b.economy === economy);
      const defs = pairedMetric(cellPairs, (row) => defaultRate(row.bands[band]));
      const net = pairedMetric(cellPairs, (row) => net100(row.bands[band]));
      console.log(
        `| ${band} | ${accuracy} | ${economy} | ${(defs.medianBefore * 100).toFixed(1)}%→${(defs.medianAfter * 100).toFixed(1)}% (${signed(defs.medianDelta * 100, 1)}pt) | ${netCell(net)} | ${netAfterCell(net)} | ${signedMoney(net.medianDelta)} (n=${net.n}) |`,
      );
    }
  }
}
