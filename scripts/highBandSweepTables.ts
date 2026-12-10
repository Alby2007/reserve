// Emit per-assessed-band markdown tables for the sweep doc.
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
const dir = process.argv[2] ?? '.artifacts';
const rows: Row[] = [];
for (const f of readdirSync(dir)) {
  if (!f.startsWith('hb-') || !f.endsWith('.jsonl')) continue;
  for (const line of readFileSync(dir + '/' + f, 'utf-8').split(String.fromCharCode(10))) {
    if (line.trim()) rows.push(JSON.parse(line) as Row);
  }
}
const pounds = (pence: number) => '£' + Math.round(pence / 100).toLocaleString('en-GB');
for (const acc of [85, 100]) {
  for (const econ of ['steady', 'slump-window']) {
    console.log(
      `\n#### Officer accuracy ${acc}, ${econ === 'steady' ? 'forced steady' : 'slump window days 60-120'}\n`,
    );
    console.log(
      '| high rate | band | loans made | amount lent | defaults | interest | write-offs | recoveries | net per £100 |',
    );
    console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const rate of [1100, 1150, 1200, 1250, 1300, 1400]) {
      for (const band of ['low', 'medium', 'high'] as const) {
        const cells = rows.filter(
          (r) => r.highRateBps === rate && r.accuracy === acc && r.economy === econ,
        );
        const b = (r: Row) => r.bands[band];
        const loans = median(cells.map((r) => b(r).loansMade));
        const lent = median(cells.map((r) => b(r).amountLent));
        const defs = median(cells.map((r) => b(r).defaulted));
        const intr = median(cells.map((r) => b(r).interestReceived));
        const wo = median(cells.map((r) => b(r).amountWrittenOff));
        const rec = median(cells.map((r) => b(r).recovered));
        const n100vals = cells
          .map((r) => (b(r).amountLent > 0 ? (b(r).net / b(r).amountLent) * 100 : NaN))
          .filter((x) => !Number.isNaN(x));
        const n100 = median(n100vals);
        console.log(
          `| ${(rate / 100).toFixed(2)}% | ${band} | ${loans.toFixed(0)} | ${pounds(lent)} | ${defs.toFixed(0)} | ${pounds(intr)} | ${pounds(wo)} | ${pounds(rec)} | £${n100.toFixed(2)} |`,
        );
      }
    }
  }
}
