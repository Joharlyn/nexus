'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { PrismaClient } = require('@nexus/database');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Queue } = require('bullmq');
const { EXECUTION_QUEUE_NAME, EXECUTION_JOB_NAME } = require('@nexus/execution-engine');
const { PrismaExecutionStore } = require('../dist/prisma-execution-store.js');
const { inspectPending, reconcilePending, createQueueObserver, FAILURE } = require('../scripts/pending-reconciliation.cjs');

test('real PostgreSQL and isolated Redis: pending reconciliation, preserved job, claim race and rollback', { timeout: 60000 }, async () => {
  assert.equal(process.env.NEXUS_QUEUE_FAILURE_TEST, '1');
  const url = new URL(process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL || '');
  assert.equal(url.protocol, 'postgresql:'); assert.equal(url.hostname, '127.0.0.1'); assert.equal(url.port, '55432'); assert.equal(url.pathname, '/nexus_analytics_test'); assert.equal(url.username, 'nexus_test'); assert.deepEqual([...url.searchParams], [['schema','public']]);
  const info = JSON.parse(execFileSync('docker', ['inspect', 'nexus-reliability-redis-test'], {encoding:'utf8', timeout:10000}))[0];
  assert.equal(info.Name, '/nexus-reliability-redis-test'); assert.equal(info.Config.Labels?.['nexus.integration'], 'queue-failure'); assert.equal(info.State.Running, true); assert.deepEqual(info.HostConfig.PortBindings, {'6379/tcp':[{HostIp:'127.0.0.1',HostPort:'56379'}]});
  const db = new PrismaClient({adapter:new PrismaPg({connectionString:url.href, connectionTimeoutMillis:5000})});
  const connection = {host:'127.0.0.1',port:56379,enableOfflineQueue:false,maxRetriesPerRequest:0,commandTimeout:4000};
  const queue = new Queue(EXECUTION_QUEUE_NAME,{connection}); queue.on('error',()=>{});
  const observer = createQueueObserver(Queue,EXECUTION_QUEUE_NAME,connection.host,connection.port);
  const tag = `reconcile-qa-${randomUUID()}`;
  const old = new Date(Date.now()-20*60000);
  let created = false, job;
  const read = id => db.workflowExecution.findUniqueOrThrow({where:{id},include:{steps:{orderBy:{sequence:'asc'}}}});
  async function fixture(at=old) { return db.workflowExecution.create({data:{workspaceId:tag,status:'PENDING',createdAt:at,updatedAt:at,definition:{nodes:[],edges:[]},steps:{create:['start','httpRequest','end'].map((type,i)=>({nodeId:type,nodeType:type,sequence:i+1}))}}}); }
  try {
    await db.$connect();
    assert.deepEqual(await db.$queryRaw`SELECT current_database() AS name, current_user::text AS role`,[{name:'nexus_analytics_test',role:'nexus_test'}]);
    await queue.waitUntilReady();
    await db.workspace.create({data:{id:tag,slug:tag,name:'Reconciliation QA'}}); created=true;
    const missing = await fixture();
    const before = await read(missing.id);
    assert.equal((await inspectPending(db,observer.exists,missing.id)).decision,'CANDIDATE');
    assert.deepEqual(await read(missing.id),before);
    assert.equal(await reconcilePending(db,observer.exists,missing.id),'CLOSED');
    const closed=await read(missing.id); assert.equal(closed.status,'FAILED'); assert.equal(closed.error,FAILURE); assert.equal(closed.startedAt,null); assert.ok(closed.finishedAt); assert.equal(closed.durationMs,0); assert.ok(closed.steps.every(s=>s.status==='SKIPPED'&&s.startedAt===null&&s.finishedAt&&s.durationMs===0));
    assert.equal(await new PrismaExecutionStore(db).tryClaimExecution(missing.id,new Date()),false);
    assert.equal(await reconcilePending(db,observer.exists,missing.id),'TERMINAL'); assert.deepEqual(await read(missing.id),closed);
    console.log('Absent job: read-only unchanged, explicit reconciliation FAILED/3 SKIPPED, late claim denied, repeat unchanged.');
    const queued=await fixture(); job=await queue.add(EXECUTION_JOB_NAME,{executionId:queued.id},{jobId:queued.id,removeOnComplete:true});
    const queuedBefore=await read(queued.id); assert.equal(await reconcilePending(db,observer.exists,queued.id),'QUEUE_JOB_PRESENT'); assert.deepEqual(await read(queued.id),queuedBefore);
    assert.equal((await inspectPending(db,observer.exists,(await fixture(new Date())).id)).decision,'TOO_RECENT');
    console.log('Existing real queue job and recent pending record preserved.');
    const race=await fixture();
    const raceDb={workflowExecution:db.workflowExecution,$transaction:async cb=>{assert.equal(await new PrismaExecutionStore(db).tryClaimExecution(race.id,new Date()),true);return db.$transaction(cb);}};
    assert.equal(await reconcilePending(raceDb,observer.exists,race.id,{wait:async()=>{}}),'CHANGED');
    const running=await read(race.id); assert.equal(running.status,'RUNNING'); assert.ok(running.steps.every(s=>s.status==='PENDING')); assert.equal((await inspectPending(db,observer.exists,race.id)).decision,'RUNNING_REQUIRES_REVIEW');
    console.log('Real worker claim wins before compensation; RUNNING preserved.');
    const rollback=await fixture(); const rollbackBefore=await read(rollback.id);
    const rollbackDb={workflowExecution:db.workflowExecution,$transaction:cb=>db.$transaction(tx=>cb({workflowExecution:tx.workflowExecution,workflowExecutionStep:{updateMany:async args=>{const result=await tx.workflowExecutionStep.updateMany(args);assert.equal(result.count,3);return {count:2};}}}))};
    await assert.rejects(reconcilePending(rollbackDb,observer.exists,rollback.id,{wait:async()=>{}}),/step count changed/);
    assert.deepEqual(await read(rollback.id),rollbackBefore);
    console.log('Real PostgreSQL rollback verified after both writes.');
  } finally {
    try { if(job) await job.remove(); } finally { try { await queue.close(); } finally { try { await observer.close(); } finally { try { if(created) { assert.equal((await db.workspace.deleteMany({where:{id:tag,slug:tag}})).count,1); assert.equal(await db.workflowExecution.count({where:{workspaceId:tag}}),0); } } finally { await db.$disconnect(); } } } }
  }
});
