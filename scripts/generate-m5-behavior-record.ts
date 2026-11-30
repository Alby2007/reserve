import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

import { runBehaviorRecord } from '../tests/helpers/m5BehaviorRecord.js';

const record = runBehaviorRecord();
writeFileSync('tests/fixtures/m5-behavior-record.json.gz', gzipSync(JSON.stringify(record)));

for (const scenario of record.scenarios) {
  console.log(`${scenario.name}: ${scenario.ticks} ticks, ${scenario.snapshots.length} snapshots`);
}
