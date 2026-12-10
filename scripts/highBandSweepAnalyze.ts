// Analyze the high-band rate sweep. Usage: node scripts/highBandSweepAnalyze.ts <dir>
import { readFileSync, readdirSync } from 'node:fs';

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

function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2
    ? s[Math.floor(s.length / 2)]!
    : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
}
function range(xs: number[]): string {
  if (xs.length === 0) return '—';
  const s = [...xs].sort((a, b) => a - b);
  return `${s[0]!.toFixed(2)}..${s[s.length - 1]!.toFixed(2)}`;
}

const dir = process.argv[2] ?? '.artifacts';
const rows: Row[] = [];
for (const f of readdirSync(dir)) {
  if (!f.startsWith('hb-') || !f.endsWith('.jsonl')) continue;
  for (const line of readFileSync(dir + '/' + f, 'utf-8').split(String.fromCharCode(10))) {
    if (line.trim()) rows.push(JSON.parse(line) as Row);
  }
}
console.log('loaded ' + rows.length + ' runs');

const net100 = (b: BandStats) => (b.amountLent > 0 ? (b.net / b.amountLent) * 10000 : NaN); // pence per £100... pounds: /100

for (const acc of [85, 100]) {
  for (const econ of ['steady', 'slump-window']) {
    console.log(`\n== accuracy ${acc}, ${econ} ==`);
    console.log(
      'rate | hiLoans med | hiDeclined med | hiDefRate med | hi net/£100 med (pounds) range | profit/day med | per-band net/£100 L/M/H med',
    );
    for (const rate of [1100, 1150, 1200, 1250, 1300, 1400]) {
      const cells = rows.filter(
        (r) => r.highRateBps === rate && r.accuracy === acc && r.economy === econ,
      );
      if (cells.length === 0) continue;
      const hiLoans = cells.map((r) => r.bands.high.loansMade);
      const hiDeclined = cells.map((r) => r.bands.high.declinedTerms);
      const hiDefRate = cells
        .map((r) =>
          r.bands.high.loansMade > 0 ? r.bands.high.defaulted / r.bands.high.loansMade : NaN,
        )
        .filter((x) => !Number.isNaN(x));
      const hiNet = cells.map((r) => net100(r.bands.high) / 100).filter((x) => !Number.isNaN(x));
      const profit = cells.map((r) => r.lendingProfitPerDay / 100);
      const lowNet = cells.map((r) => net100(r.bands.low) / 100).filter((x) => !Number.isNaN(x));
      const medNet = cells.map((r) => net100(r.bands.medium) / 100).filter((x) => !Number.isNaN(x));
      console.log(
        `${(rate / 100).toFixed(2)}% | ${median(hiLoans).toFixed(0)} | ${median(hiDeclined).toFixed(0)} | ${(median(hiDefRate) * 100).toFixed(1)}% | £${median(hiNet).toFixed(2)} (${range(hiNet)}) | £${median(profit).toFixed(0)} | ${median(lowNet).toFixed(2)}/${median(medNet).toFixed(2)}/${median(hiNet).toFixed(2)} | n=${cells.length}`,
      );
    }
  }
}
