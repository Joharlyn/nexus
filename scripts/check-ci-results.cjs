// CI evidence guard: verify exit status alone is insufficient when suites can skip.
'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const filename = process.argv[2];
assert(filename, 'Expected path to verify log');
const log = fs.readFileSync(filename, 'utf8').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
const groups = [['packages/execution-engine',422], ['packages/database',9], ['apps/worker',58], ['apps/web',128]];
let total = 0;
for (let i=0;i<groups.length;i++) {
  const [name, floor] = groups[i];
  const marker = `===== TEST: ${name} =====`;
  const start = log.indexOf(marker);
  assert(start >= 0 && start === log.lastIndexOf(marker), `Missing/duplicate group: ${name}`);
  const next = i+1 < groups.length ? log.indexOf(`===== TEST: ${groups[i+1][0]} =====`, start+marker.length) : log.indexOf('Isolated PostgreSQL target verified;',start+marker.length);
  assert(next > start, `Missing group boundary: ${name}`);
  const section = log.slice(start+marker.length,next);
  const metric = key => {
    const found = [...section.matchAll(new RegExp(`^(?:ℹ|#)\\s+${key}\\s+(\\d+)\\s*$`,'gm'))];
    assert.equal(found.length,1,`Missing/duplicate ${key}: ${name}`);
    return Number(found[0][1]);
  };
  const count=metric('tests'), passed=metric('pass');
  assert(count >= floor && passed === count, `Regression count or pass mismatch: ${name}`);
  for (const key of ['fail','cancelled','skipped','todo']) assert.equal(metric(key),0,`${name}: ${key}`);
  total += passed;
}
const parseJest = (label, floor) => {
  const found=[...log.matchAll(new RegExp(`^${label}:\\s+(\\d+) passed,\\s+(\\d+) total\\s*$`,'gm'))];
  assert.equal(found.length,1,`Missing or nonpassing Jest ${label} summary`);
  const passed=Number(found[0][1]), count=Number(found[0][2]);
  assert(passed>=floor && passed===count, `Jest ${label} count mismatch`);
  return passed;
};
parseJest('Test Suites',35);
total+=parseJest('Tests',334);
console.log(`CI REGRESSION EVIDENCE PASSED: ${total} tests, no skipped/failing cases.`);
