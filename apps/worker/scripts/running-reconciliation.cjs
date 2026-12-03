'use strict';
const { setTimeout: sleep } = require('node:timers/promises');
const { MIN_AGE_MS } = require('./pending-reconciliation.cjs');
const FAILURE = 'Execution was closed during maintenance after an interruption. External outcomes may be unknown. No automatic replay was performed.';
const STEP_FAILURE = 'Step interrupted during execution. External outcome may be unknown; verify before retrying.';
const SELECT = { id: true, workspaceId: true, status: true, createdAt: true, updatedAt: true, startedAt: true, finishedAt: true,
  steps: { orderBy: { id: 'asc' }, select: { id: true, status: true, createdAt: true, updatedAt: true, startedAt: true, finishedAt: true } } };
const validDate = d => d instanceof Date && Number.isFinite(d.getTime());
const terminal = new Set(['SUCCESS','FAILED','SKIPPED']);
const read = (db,id) => db.workflowExecution.findUnique({where:{id},select:SELECT});
const snapshot = row => JSON.stringify(row);
function eligible(row,now) {
  if (!row) return 'NOT_FOUND';
  if (row.status === 'PENDING') return 'PENDING_REQUIRES_REVIEW';
  if (row.status !== 'RUNNING') return 'TERMINAL';
  if (!validDate(row.startedAt) || row.finishedAt !== null || !row.steps.length || new Set(row.steps.map(s=>s.id)).size !== row.steps.length) return 'INCONSISTENT_RUNNING_REQUIRES_REVIEW';
  const times=[row.createdAt,row.updatedAt,row.startedAt];
  for (const s of row.steps) {
    times.push(s.createdAt,s.updatedAt);
    if (s.status==='PENDING') { if (s.startedAt!==null || s.finishedAt!==null) return 'INCONSISTENT_RUNNING_REQUIRES_REVIEW'; }
    else if (s.status==='RUNNING') { if (!validDate(s.startedAt) || s.finishedAt!==null) return 'INCONSISTENT_RUNNING_REQUIRES_REVIEW'; times.push(s.startedAt); }
    else if (terminal.has(s.status)) {
      if (!validDate(s.finishedAt) || (s.status!=='SKIPPED' && !validDate(s.startedAt)) || (s.startedAt!==null && !validDate(s.startedAt))) return 'INCONSISTENT_RUNNING_REQUIRES_REVIEW';
      times.push(s.finishedAt); if(s.startedAt!==null) times.push(s.startedAt);
    } else return 'INCONSISTENT_RUNNING_REQUIRES_REVIEW';
  }
  if (!times.every(validDate) || !validDate(now)) return 'INCONSISTENT_RUNNING_REQUIRES_REVIEW';
  if (now.getTime()-Math.max(...times.map(d=>d.getTime())) < MIN_AGE_MS) return 'TOO_RECENT';
  return 'CANDIDATE';
}
async function inspectRunning(db,queueExists,id,now=new Date()) {
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid execution ID.');
  const row=await read(db,id);
  const decision=eligible(row,now);
  if(decision!=='CANDIDATE') return {decision,row};
  try {const exists=await queueExists(id);return {decision:exists===false?'CANDIDATE':exists===true?'QUEUE_JOB_PRESENT':'QUEUE_UNKNOWN',row};}
  catch {return {decision:'QUEUE_UNKNOWN',row};}
}
const stepMatch = s => ({id:s.id,status:s.status,createdAt:s.createdAt,updatedAt:s.updatedAt,startedAt:s.startedAt,finishedAt:s.finishedAt});
// Maintenance-only: all producers and consumers must be stopped. This is NOT a lease/fencing protocol.
async function reconcileRunning(db,queueExists,id,{wait=sleep,clock=()=>new Date(),maintenanceConfirmed=false}={}) {
  if(maintenanceConfirmed!==true) throw new Error('Stopped producers and workers must be confirmed.');
  const first=await inspectRunning(db,queueExists,id,clock());
  if(first.decision!=='CANDIDATE') return first.decision;
  await wait(1000);
  const second=await inspectRunning(db,queueExists,id,clock());
  if(second.decision!=='CANDIDATE') return second.decision;
  const row=second.row;
  if(snapshot(first.row)!==snapshot(row)) return 'CHANGED';
  const finishedAt=clock();
  return db.$transaction(async tx=>{
    const current=await read(tx,id);
    if(snapshot(current)!==snapshot(row) || eligible(current,finishedAt)!=='CANDIDATE') return 'CHANGED';
    const matches=row.steps.map(stepMatch);
    const changed=await tx.workflowExecution.updateMany({where:{id,workspaceId:row.workspaceId,status:'RUNNING',createdAt:row.createdAt,updatedAt:row.updatedAt,startedAt:row.startedAt,finishedAt:null,
      AND:matches.map(s=>({steps:{some:s}})),steps:{every:{OR:matches}}},data:{status:'FAILED',error:FAILURE,finishedAt,durationMs:null}});
    if(changed.count===0) return 'CHANGED';
    if(changed.count!==1) throw new Error('Unexpected execution count.');
    for(const s of row.steps) {
      if(terminal.has(s.status)) continue;
      const data=s.status==='RUNNING'?{status:'FAILED',error:STEP_FAILURE,finishedAt,durationMs:null}:{status:'SKIPPED',finishedAt,durationMs:0};
      const changedStep=await tx.workflowExecutionStep.updateMany({where:{executionId:id,...stepMatch(s)},data});
      if(changedStep.count!==1) throw new Error('Reconciliation step count changed; transaction must roll back.');
    }
    return 'CLOSED';
  },{isolationLevel:'Serializable'});
}
module.exports={inspectRunning,reconcileRunning,FAILURE,STEP_FAILURE};
