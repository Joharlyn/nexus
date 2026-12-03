'use strict';
const assert = require('node:assert/strict');
const { PrismaClient } = require('@nexus/database');
const { PrismaPg } = require('@prisma/adapter-pg');
const { ExecutionEngine } = require('@nexus/execution-engine');
const { PrismaExecutionStore } = require('../../dist/prisma-execution-store.js');
(async () => {
  assert.equal(process.env.NEXUS_QUEUE_FAILURE_TEST, '1');
  const url = new URL(process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL || '');
  assert.equal(url.protocol, 'postgresql:'); assert.equal(url.hostname, '127.0.0.1'); assert.equal(url.port, '55432'); assert.equal(url.pathname, '/nexus_analytics_test'); assert.equal(url.username, 'nexus_test'); assert.deepEqual([...url.searchParams], [['schema','public']]);
  const [id, workspaceId, destination] = process.argv.slice(2);
  assert.match(workspaceId, /^crash-qa-[a-f0-9-]{36}$/);
  const target = new URL(destination); assert.equal(target.protocol, 'http:'); assert.equal(target.hostname, '127.0.0.1'); assert.equal(target.pathname, '/crash-test'); assert.ok(target.port);
  const db = new PrismaClient({adapter:new PrismaPg({connectionString:url.href,connectionTimeoutMillis:5000})});
  try {
    await db.$connect();
    assert.deepEqual(await db.$queryRaw`SELECT current_database() AS name, current_user::text AS role`, [{name:'nexus_analytics_test',role:'nexus_test'}]);
    const row = await db.workflowExecution.findUniqueOrThrow({where:{id},include:{steps:true}});
    assert.equal(row.workspaceId,workspaceId); assert.equal(row.status,'PENDING'); assert.equal(row.steps.length,3);
    const http=row.steps.filter(s=>s.method==='POST'); assert.equal(http.length,1); assert.equal(http[0].url,destination);
    await new ExecutionEngine(new PrismaExecutionStore(db), (url, init) => fetch(url, init)).run(id);
  } finally { await db.$disconnect(); }
})().catch(() => { console.error('Synthetic execution child failed.'); process.exitCode=1; });
