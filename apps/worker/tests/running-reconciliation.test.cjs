'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {inspectRunning,reconcileRunning,FAILURE,STEP_FAILURE}=require('../scripts/running-reconciliation.cjs');
const now=new Date('2026-12-03T18:49:00Z'),old=new Date(now.getTime()-20*60000);
const step=(id,status,startedAt,finishedAt)=>({id,status,startedAt,finishedAt,createdAt:old,updatedAt:old});
const row=(extra={})=>({id:'run',workspaceId:'ws',status:'RUNNING',createdAt:old,updatedAt:old,startedAt:old,finishedAt:null,steps:[step('a','SUCCESS',old,old),step('b','RUNNING',old,null),step('c','PENDING',null,null),step('d','SKIPPED',null,old),step('e','FAILED',old,old)],...extra});
const absent=async()=>false,opts={maintenanceConfirmed:true,wait:async()=>{},clock:()=>now};
function fake(rows,{parentCount=1,stepCount=1}={}) {
  let n=0; const writes=[];
  const findUnique=async()=>rows[Math.min(n++,rows.length-1)];
  return {writes,workflowExecution:{findUnique},$transaction:async(cb,options)=>{assert.equal(options.isolationLevel,'Serializable');return cb({workflowExecution:{findUnique,updateMany:async q=>{writes.push(q);return {count:parentCount};}},workflowExecutionStep:{updateMany:async q=>{writes.push(q);return {count:stepCount};}}});}};
}
test('read-only identifies old RUNNING with absent job without mutations',async()=>{const db=fake([row()]);assert.equal((await inspectRunning(db,absent,'run',now)).decision,'CANDIDATE');assert.equal(db.writes.length,0);});
test('explicit maintenance confirmation is required',async()=>{const db=fake([row()]);await assert.rejects(reconcileRunning(db,absent,'run'),/confirmed/);assert.equal(db.writes.length,0);});
test('recent parent or step activity blocks closure',async()=>{for(const r of [row({updatedAt:now}),row({steps:[{...step('b','RUNNING',old,null),updatedAt:now}]})]){const db=fake([r]);assert.equal(await reconcileRunning(db,absent,'run',opts),'TOO_RECENT');assert.equal(db.writes.length,0);}});
test('missing, pending, terminal and inconsistent records are preserved',async()=>{for(const [r,d] of [[null,'NOT_FOUND'],[row({status:'PENDING'}),'PENDING_REQUIRES_REVIEW'],[row({status:'FAILED'}),'TERMINAL'],[row({startedAt:null}),'INCONSISTENT_RUNNING_REQUIRES_REVIEW'],[row({steps:[]}),'INCONSISTENT_RUNNING_REQUIRES_REVIEW'],[row({steps:[step('b','RUNNING',null,null)]}),'INCONSISTENT_RUNNING_REQUIRES_REVIEW']]){const db=fake([r]);assert.equal(await reconcileRunning(db,absent,'run',opts),d);assert.equal(db.writes.length,0);}});
test('existing or unknown Redis job prevents closure',async()=>{for(const [obs,d] of [[async()=>true,'QUEUE_JOB_PRESENT'],[async()=>undefined,'QUEUE_UNKNOWN'],[async()=>{throw Error('private');},'QUEUE_UNKNOWN']]){const db=fake([row()]);assert.equal(await reconcileRunning(db,obs,'run',opts),d);assert.equal(db.writes.length,0);}});
test('late job arrival prevents closure',async()=>{let n=0;const db=fake([row()]);assert.equal(await reconcileRunning(db,async()=>++n===2,'run',opts),'QUEUE_JOB_PRESENT');assert.equal(db.writes.length,0);});
test('changed step snapshot between observations prevents closure',async()=>{const r=row(),s=row();s.steps[1].updatedAt=new Date(old.getTime()+1);const db=fake([r,s]);assert.equal(await reconcileRunning(db,absent,'run',opts),'CHANGED');assert.equal(db.writes.length,0);});
test('transaction rechecks snapshot and lost parent CAS leaves steps untouched',async()=>{const r=row(),s=row({status:'COMPLETED'});let db=fake([r,r,s]);assert.equal(await reconcileRunning(db,absent,'run',opts),'CHANGED');assert.equal(db.writes.length,0);db=fake([r],{parentCount:0});assert.equal(await reconcileRunning(db,absent,'run',opts),'CHANGED');assert.equal(db.writes.length,1);});
test('closure preserves terminal steps and payloads; unknown durations remain null',async()=>{const db=fake([row()]);assert.equal(await reconcileRunning(db,absent,'run',opts),'CLOSED');assert.equal(db.writes.length,3);assert.deepEqual(db.writes[0].data,{status:'FAILED',error:FAILURE,finishedAt:now,durationMs:null});assert.equal(db.writes[0].where.AND.length,5);assert.equal(db.writes[1].where.id,'b');assert.deepEqual(db.writes[1].data,{status:'FAILED',error:STEP_FAILURE,finishedAt:now,durationMs:null});assert.equal(db.writes[2].where.id,'c');assert.deepEqual(db.writes[2].data,{status:'SKIPPED',finishedAt:now,durationMs:0});});
test('step CAS mismatch rejects transaction',async()=>{await assert.rejects(reconcileRunning(fake([row()],{stepCount:0}),absent,'run',opts),/step count changed/);});
