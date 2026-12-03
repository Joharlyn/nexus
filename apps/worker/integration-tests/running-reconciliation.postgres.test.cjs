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
const { createQueueObserver } = require('../scripts/pending-reconciliation.cjs');
const { inspectRunning, reconcileRunning, FAILURE, STEP_FAILURE } = require('../scripts/running-reconciliation.cjs');

test('real PostgreSQL and isolated Redis: interrupted RUNNING maintenance, evidence preservation and rollback', { timeout: 60000 }, async () => {
  assert.equal(process.env.NEXUS_QUEUE_FAILURE_TEST, '1');
  const url = new URL(process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL || '');
  assert.equal(url.protocol, 'postgresql:'); assert.equal(url.hostname, '127.0.0.1'); assert.equal(url.port, '55432'); assert.equal(url.pathname, '/nexus_analytics_test'); assert.equal(url.username, 'nexus_test'); assert.deepEqual([...url.searchParams], [['schema','public']]);
  const info = JSON.parse(execFileSync('docker', ['inspect', 'nexus-reliability-redis-test'], {encoding:'utf8', timeout:10000}))[0];
  assert.equal(info.Name, '/nexus-reliability-redis-test'); assert.equal(info.Config.Labels?.['nexus.integration'], 'queue-failure'); assert.equal(info.State.Running, true); assert.deepEqual(info.HostConfig.PortBindings, {'6379/tcp':[{HostIp:'127.0.0.1',HostPort:'56379'}]});
  const db = new PrismaClient({adapter:new PrismaPg({connectionString:url.href, connectionTimeoutMillis:5000})});
  const connection = {host:'127.0.0.1',port:56379,enableOfflineQueue:false,maxRetriesPerRequest:0,commandTimeout:4000};
  const queue = new Queue(EXECUTION_QUEUE_NAME,{connection}); queue.on('error',()=>{});
  const observer = createQueueObserver(Queue,EXECUTION_QUEUE_NAME,connection.host,connection.port);
  const tag = `running-qa-${randomUUID()}`;
  const old = new Date(Date.now()-20*60000);
  let created = false, job;
  const read = id => db.workflowExecution.findUniqueOrThrow({where:{id},include:{steps:{orderBy:{sequence:'asc'}}}});
  const opts={maintenanceConfirmed:true,wait:async()=>{}};
  async function fixture(at=old) {
    return db.workflowExecution.create({data:{workspaceId:tag,status:'RUNNING',startedAt:at,createdAt:at,updatedAt:at,definition:{nodes:[],edges:[]},steps:{create:[
      {nodeId:'start',nodeType:'start',sequence:1,status:'SUCCESS',startedAt:at,finishedAt:at,durationMs:1,output:{sentinel:'preserve'}},
      {nodeId:'http',nodeType:'httpRequest',sequence:2,status:'RUNNING',startedAt:at,input:{sentinel:'request'},retryAttempts:[{sentinel:'historical evidence'}]},
      {nodeId:'end',nodeType:'end',sequence:3,status:'PENDING'},
      {nodeId:'branch',nodeType:'end',sequence:4,status:'SKIPPED',finishedAt:at,durationMs:0,output:{reason:'CONDITION_BRANCH_NOT_SELECTED'}},
    ].map(s=>({...s,createdAt:at,updatedAt:at}))}}});
  }
  try {
    await db.$connect();
    assert.deepEqual(await db.$queryRaw`SELECT current_database() AS name, current_user::text AS role`,[{name:'nexus_analytics_test',role:'nexus_test'}]);
    await queue.waitUntilReady();
    await db.workspace.create({data:{id:tag,slug:tag,name:'Running Reconciliation QA'}}); created=true;
    const missing=await fixture(); const before=await read(missing.id);
    assert.equal((await inspectRunning(db,observer.exists,missing.id)).decision,'CANDIDATE');
    assert.deepEqual(await read(missing.id),before);
    assert.equal(await reconcileRunning(db,observer.exists,missing.id,opts),'CLOSED');
    const closed=await read(missing.id);
    assert.equal(closed.status,'FAILED');assert.equal(closed.error,FAILURE);assert.equal(closed.durationMs,null);assert.deepEqual(closed.startedAt,before.startedAt);assert.ok(closed.finishedAt);
    assert.deepEqual(closed.steps[0],before.steps[0]);assert.deepEqual(closed.steps[3],before.steps[3]);
    assert.equal(closed.steps[1].status,'FAILED');assert.equal(closed.steps[1].error,STEP_FAILURE);assert.equal(closed.steps[1].durationMs,null);assert.deepEqual(closed.steps[1].input,before.steps[1].input);assert.deepEqual(closed.steps[1].retryAttempts,before.steps[1].retryAttempts);
    assert.equal(closed.steps[2].status,'SKIPPED');assert.equal(closed.steps[2].durationMs,0);assert.equal(closed.steps[2].startedAt,null);
    assert.equal(await new PrismaExecutionStore(db).tryClaimExecution(missing.id,new Date()),false);
    assert.equal(await reconcileRunning(db,observer.exists,missing.id,opts),'TERMINAL');assert.deepEqual(await read(missing.id),closed);
    console.log('Interrupted execution closed; terminal steps, input and retry history preserved; unknown durations null; late claim denied.');
    const queued=await fixture();job=await queue.add(EXECUTION_JOB_NAME,{executionId:queued.id},{jobId:queued.id,removeOnComplete:true});
    const queuedBefore=await read(queued.id);assert.equal(await reconcileRunning(db,observer.exists,queued.id,opts),'QUEUE_JOB_PRESENT');assert.deepEqual(await read(queued.id),queuedBefore);
    assert.equal((await inspectRunning(db,observer.exists,(await fixture(new Date())).id)).decision,'TOO_RECENT');
    console.log('Existing job and recent running record preserved.');
    const rollback=await fixture();const rollbackBefore=await read(rollback.id);let writes=0;
    const rollbackDb={workflowExecution:db.workflowExecution,$transaction:(cb,options)=>db.$transaction(tx=>cb({workflowExecution:tx.workflowExecution,workflowExecutionStep:{updateMany:async args=>{const result=await tx.workflowExecutionStep.updateMany(args);assert.equal(result.count,1);return ++writes===2?{count:0}:result;}}}),options)};
    await assert.rejects(reconcileRunning(rollbackDb,observer.exists,rollback.id,opts),/step count changed/);
    assert.equal(writes,2);assert.deepEqual(await read(rollback.id),rollbackBefore);
    console.log('Real transaction rolled back execution and both step writes.');
  } finally {
    try { if(job) await job.remove(); } finally { try { await queue.close(); } finally { try { await observer.close(); } finally { try { if(created) { assert.equal((await db.workspace.deleteMany({where:{id:tag,slug:tag}})).count,1); assert.equal(await db.workflowExecution.count({where:{workspaceId:tag}}),0); } } finally { await db.$disconnect(); } } } }
  }
});
