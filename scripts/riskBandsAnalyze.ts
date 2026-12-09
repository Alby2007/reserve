// Analyze risk-band evidence: BEFORE vs AFTER, paired per seed.
// Usage: node scripts/riskBandsAnalyze.ts <beforeDir> <afterDir>
import { readFileSync, readdirSync } from 'node:fs';

interface Row {
  seed: number;
  plotId: string;
  band: string;
  accuracy: number;
  economy: string;
  approvals: number;
  mix: Record<string, number>;
  defaultsCount: number;
  amountLentTotal: number;
  interestReceived: number;
  amountWrittenOff: number;
  recovered: number;
  net: number;
  netPer100: number;
  profitPerDay: number;
}

function load(dir: string, prefix: string): Row[] {
  const rows: Row[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.startsWith(prefix)) continue;
    for (const line of readFileSync(dir + '/' + f, 'utf-8').split(String.fromCharCode(10))) {
      if (line.trim()) rows.push(JSON.parse(line) as Row);
    }
  }
  return rows;
}

function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2
    ? s[Math.floor(s.length / 2)]!
    : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
}
function spread(xs: number[]): string {
  if (xs.length === 0) return '—';
  const s = [...xs].sort((a, b) => a - b);
  return `${s[0]!.toFixed(1)}..${s[s.length - 1]!.toFixed(1)}`;
}
const pounds = (pencePer100: number) => (pencePer100 / 100).toFixed(2);

const before = load(process.argv[2] ?? '.artifacts', 'rb-before-');
const after = load(process.argv[3] ?? '.artifacts', 'rb-after-');
console.log(`loaded before=${before.length} after=${after.length}`);
const key = (r: Row) => [r.band, r.accuracy, r.economy, r.plotId, r.seed].join('|');
const beforeMap = new Map(before.map((r) => [key(r), r]));

for (const band of ['low', 'medium', 'high']) {
  for (const acc of [85, 100]) {
    for (const econ of ['natural', 'steady', 'slump-window']) {
      const rows = after.filter((r) => r.band === band && r.accuracy === acc && r.economy === econ);
      if (rows.length === 0) continue;
      const netA: number[] = [],
        netB: number[] = [],
        deltas: number[] = [];
      const defRateA: number[] = [],
        defRateB: number[] = [];
      const apprA: number[] = [],
        apprB: number[] = [];
      const profitA: number[] = [],
        profitB: number[] = [];
      let paired = 0;
      const mixTotals: Record<string, number> = { low: 0, medium: 0, high: 0 };
      for (const r of rows) {
        netA.push(r.netPer100);
        profitA.push(r.profitPerDay);
        apprA.push(r.approvals);
        defRateA.push(r.approvals > 0 ? r.defaultsCount / r.approvals : 0);
        for (const k of ['low', 'medium', 'high'])
          mixTotals[k] = (mixTotals[k] ?? 0) + (r.mix[k] ?? 0);
        const b = beforeMap.get(key(r));
        if (b) {
          paired++;
          netB.push(b.netPer100);
          profitB.push(b.profitPerDay);
          apprB.push(b.approvals);
          defRateB.push(b.approvals > 0 ? b.defaultsCount / b.approvals : 0);
          deltas.push(r.netPer100 - b.netPer100);
        }
      }
      const mixTotal = mixTotals['low']! + mixTotals['medium']! + mixTotals['high']!;
      const mixPct = (k: string) =>
        (mixTotal > 0 ? ((mixTotals[k] ?? 0) / mixTotal) * 100 : 0).toFixed(0);
      console.log(
        `${band}/acc${acc}/${econ}: net/£100 med B=£${pounds(median(netB))} A=£${pounds(median(netA))}` +
          ` paired-delta med £${pounds(median(deltas))} (n=${paired}/${rows.length})` +
          ` | spread A ${spread(netA.map((x) => x / 100))}` +
          ` | defRate med B=${(median(defRateB) * 100).toFixed(1)}% A=${(median(defRateA) * 100).toFixed(1)}%` +
          ` | approvals med B=${median(apprB).toFixed(0)} A=${median(apprA).toFixed(0)}` +
          ` | profit/day med B=£${(median(profitB) / 100).toFixed(0)} A=£${(median(profitA) / 100).toFixed(0)}` +
          ` | mix L${mixPct('low')}/M${mixPct('medium')}/H${mixPct('high')}`,
      );
    }
  }
}
