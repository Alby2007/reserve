import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { runCashBehaviorRecord } from '../tests/helpers/m5CashBehaviorRecord.ts';

const record = runCashBehaviorRecord();
writeFileSync('tests/fixtures/m5-cash-behavior-record.json.gz', gzipSync(JSON.stringify(record)));
for (const scenario of record.scenarios) {
  console.log(
    `${scenario.name}: ${scenario.ticks} ticks, ${scenario.snapshots.length} snapshots, ${scenario.commandResults.length} commands`,
  );
}
