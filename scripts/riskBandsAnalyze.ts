// Analyze risk-band evidence: BEFORE vs AFTER paired per seed.
import { readFileSync, readdirSync } from 'node:fs';

interface Row {
  seed: number; plotId: string; band: string; accuracy: number; economy: string;
  approvals: number; mix: Record<string, number>; defaultsCount: number;
  amountLentTotal: number; interestReceived: number; amountWrittenOff: number;
  recovered: number; net: number; netPer100: number; profitPerDay: number;
}

function load(dir: string, prefix: string): Row[] {
  const rows: Row[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.startsWith(prefix)) continue;
    for (const line of readFileSync(`${dir}/${f}`, 'utf-8').split(String.fromCharCode(10))) {
      if (line.trim()) rows.push(JSON.parse(line));
    }
  }
  return rows;
}

const before = load(process.argv[2] ?? '.artifacts', 'rb-before-');
const after = load(process.argv[3] ?? '.artifacts', 'rb-after-');
const key = (r: Row) => `${r.band}|${r.accuracy}|${r.economy}|${r.plotId}|${r.seed}`;
const beforeMap = new Map(before.map((r) => [key(r), r]));

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[Math.floor(s.length / 2)]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
}

console.log('band|acc|economy | metric | BEFORE median | AFTER median | paired-delta median | seeds');
for (const r of after) {
  // placeholder — grouped below
  break;
}
const groups = new Map<string, Row[]>();
for (const r of after) {
  const g = `${r.band}|${r.accuracy}|${r.economy}`;
  if (!groups.has(g)) groups.set(g, []);
  groups.get(g)!.push(r);
}
for (const [g, rows] of [...groups.entries()].sort()) {
  const deltas: number[] = [];
  const afterNet: number[] = [];
  const beforeNet: number[] = [];
  const afterDefaults: number[] = [];
  const beforeDefaults: number[] = [];
  const afterApprovals: number[] = [];
  const beforeApprovals: number[] = [];
  const spreadsA: number[] = [];
  let paired = 0;
  for (const r of rows) {
    const b = beforeMap.get(key(r));
    afterNet.push(r.netPer100);
    afterDefaults.push(r.defaultsCount);
    afterApprovals.push(r.approvals);
    if (b) {
      paired++;
      beforeNet.push(b.netPer100);
      beforeDefaults.push(b.defaultsCount);
      beforeApprovals.push(b.approvals);
      deltas.push(r.netPer100 - b.netPer100);
    }
  }
  console.log(
    `${g} | net/£100 med B=${median(beforeNet).toFixed(1)} A=${median(afterNet).toFixed(1)}` +
      ` dMed=${median(deltas).toFixed(1)} | approvals B=${median(beforeApprovals).toFixed(0)} A=${median(afterApprovals).toFixed(0)}` +
      ` | defaults B=${median(beforeDefaults).toFixed(0)} A=${median(afterDefaults).toFixed(0)} | paired ${paired}/${rows.length}`,
  );
}
