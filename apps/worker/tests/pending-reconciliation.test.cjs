'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inspectPending, reconcilePending, FAILURE, bounded, createQueueObserver } = require('../scripts/pending-reconciliation.cjs');
const now = new Date('2026-12-03T18:30:00Z');
const old = new Date(now.getTime() - 11 * 60000);
const row = (extra = {}) => ({ id: 'run', workspaceId: 'ws', status: 'PENDING', createdAt: old, updatedAt: old, startedAt: null, finishedAt: null, steps: [{ id: 'step', status: 'PENDING', startedAt: null, finishedAt: null }], ...extra });
function fake(rows, count = 1, stepCount = 1) {
  const writes = []; let reads = 0;
  return { writes, workflowExecution: { findUnique: async () => rows[Math.min(reads++, rows.length - 1)] }, $transaction: async cb => cb({ workflowExecution: { updateMany: async q => { writes.push(q); return { count }; } }, workflowExecutionStep: { updateMany: async q => { writes.push(q); return { count: stepCount }; } } }) };
}
const absent = async () => false;
const opts = { wait: async () => {}, clock: () => now };
test('read-only inspection identifies old untouched PENDING with absent job', async () => { const db = fake([row()]); assert.equal((await inspectPending(db, absent, 'run', now)).decision, 'CANDIDATE'); assert.equal(db.writes.length, 0); });
test('present job is preserved, regardless of its state', async () => { const db = fake([row()]); assert.equal(await reconcilePending(db, async () => true, 'run', opts), 'QUEUE_JOB_PRESENT'); assert.equal(db.writes.length, 0); });
test('queue error and invalid observation never imply absence', async () => { for (const obs of [async () => { throw Error('private'); }, async () => undefined]) { const db = fake([row()]); assert.equal(await reconcilePending(db, obs, 'run', opts), 'QUEUE_UNKNOWN'); assert.equal(db.writes.length, 0); } });
test('recent records and recently updated records cannot be closed', async () => { for (const r of [row({ createdAt: now }), row({ updatedAt: now })]) assert.equal(await reconcilePending(fake([r]), absent, 'run', opts), 'TOO_RECENT'); });
test('RUNNING, terminal, missing and inconsistent records never mutate', async () => { for (const [r, d] of [[row({status:'RUNNING'}),'RUNNING_REQUIRES_REVIEW'],[row({status:'COMPLETED'}),'TERMINAL'],[null,'NOT_FOUND'],[row({steps:[]}),'INCONSISTENT_PENDING_REQUIRES_REVIEW'],[row({steps:[{id:'step',status:'SUCCESS',startedAt:old,finishedAt:old}]}),'INCONSISTENT_PENDING_REQUIRES_REVIEW']]) { const db = fake([r]); assert.equal(await reconcilePending(db, absent, 'run', opts), d); assert.equal(db.writes.length, 0); } });
test('second queue observation detects late job arrival', async () => { let n=0; const db=fake([row()]); assert.equal(await reconcilePending(db, async()=>++n===2, 'run', opts),'QUEUE_JOB_PRESENT'); assert.equal(db.writes.length,0); });
test('successful closure uses exact snapshot CAS and skips only original pending steps', async () => { const db=fake([row()]); assert.equal(await reconcilePending(db,absent,'run',opts),'CLOSED'); assert.equal(db.writes.length,2); assert.deepEqual(db.writes[0].where,{id:'run',workspaceId:'ws',status:'PENDING',startedAt:null,finishedAt:null,createdAt:old,updatedAt:old,steps:{every:{status:'PENDING',startedAt:null,finishedAt:null}}}); assert.equal(db.writes[0].data.error,FAILURE); assert.deepEqual(db.writes[1].data,{status:'SKIPPED',finishedAt:now,durationMs:0}); assert.deepEqual(db.writes[1].where.id,{in:['step']}); });
test('lost database race leaves steps untouched', async () => { const db=fake([row()],0); assert.equal(await reconcilePending(db,absent,'run',opts),'CHANGED'); assert.equal(db.writes.length,1); });
test('step count mismatch rejects transaction', async () => { const db=fake([row()],1,0); await assert.rejects(reconcilePending(db,absent,'run',opts),/step count changed/); });
test('bounded read rejects hung command', async () => { await assert.rejects(bounded(()=>new Promise(()=>{}),10),/timed out/); });

// Model the v6 contract: there is intentionally no Queue.client accessor.
function observerFixture(exists) {
  const calls = [];
  class QueueV6 {
    constructor(name, options) { calls.push(['construct',name,options]); this.name = name; this.options = options; }
    on(event, handler) { assert.equal(event,'error'); assert.equal(typeof handler,'function'); }
    getBackend() { calls.push(['backend']); return {client:Promise.resolve({exists:async key=>{calls.push(['exists',key]);return exists(key);}})}; }
    toKey(id) { return `${this.options.prefix}:${this.name}:${id}`; }
    async close() { calls.push(['close']); }
  }
  return {calls, observer:createQueueObserver(QueueV6,'nexus-workflow-executions','127.0.0.1',56379)};
}
test('BullMQ v6 observer accesses backend client and reads exact job key', async () => {
  let count=0;
  const {calls,observer}=observerFixture(async()=>count);
  try {
    assert.equal(await observer.exists('run'),false);
    count=1;
    assert.equal(await observer.exists('run'),true);
    assert.equal(calls[0][2].skipMetasUpdate,true);
    assert.equal(calls[0][2].connection.enableOfflineQueue,false);
    assert.deepEqual(calls.slice(1),[['backend'],['exists','bull:nexus-workflow-executions:run'],['backend'],['exists','bull:nexus-workflow-executions:run']]);
  } finally { await observer.close(); }
  assert.deepEqual(calls.at(-1),['close']);
});
test('BullMQ v6 observer does not interpret a Redis error as absence', async () => {
  const {observer}=observerFixture(async()=>{throw Error('connection lost');});
  try {
    const db=fake([row()]);
    assert.equal(await reconcilePending(db,observer.exists,'run',opts),'QUEUE_UNKNOWN');
    assert.equal(db.writes.length,0);
  } finally { await observer.close(); }
});
test('BullMQ v6 observer rejects nonnumeric and out of range EXISTS responses', async () => {
  for (const value of [undefined,null,false,'0',2]) {
    const {observer}=observerFixture(async()=>value);
    try {
      const db=fake([row()]);
      assert.equal(await reconcilePending(db,observer.exists,'run',opts),'QUEUE_UNKNOWN');
      assert.equal(db.writes.length,0);
    } finally { await observer.close(); }
  }
});
