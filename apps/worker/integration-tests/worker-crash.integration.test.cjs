'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {spawn,execFileSync}=require('node:child_process');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {join}=require('node:path');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const {PrismaClient}=require('@nexus/database');
const {PrismaPg}=require('@prisma/adapter-pg');
const {Queue,Worker}=require('bullmq');
const {ExecutionEngine,EXECUTION_JOB_NAME}=require('@nexus/execution-engine');
const {PrismaExecutionStore}=require('../dist/prisma-execution-store.js');
const {createQueueObserver}=require('../scripts/pending-reconciliation.cjs');
const {inspectRunning,reconcileRunning,STEP_FAILURE}=require('../scripts/running-reconciliation.cjs');
async function eventually(fn,label,ms=15000){const until=performance.now()+ms;do{if(await fn())return;await sleep(50);}while(performance.now()<until);throw Error('Timed out: '+label);}

test('abrupt execution process termination after a local POST, explicit BullMQ redelivery and maintenance', {timeout:90000}, async()=>{
  assert.equal(process.env.NEXUS_QUEUE_FAILURE_TEST,'1');
  const url=new URL(process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL||'');
  assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'55432');assert.equal(url.pathname,'/nexus_analytics_test');assert.equal(url.username,'nexus_test');assert.deepEqual([...url.searchParams],[['schema','public']]);
  const info=JSON.parse(execFileSync('docker',['inspect','nexus-reliability-redis-test'],{encoding:'utf8',timeout:10000}))[0];
  assert.equal(info.Name,'/nexus-reliability-redis-test');assert.equal(info.Config.Labels?.['nexus.integration'],'queue-failure');assert.equal(info.State.Running,true);assert.deepEqual(info.HostConfig.PortBindings,{'6379/tcp':[{HostIp:'127.0.0.1',HostPort:'56379'}]});
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href,connectionTimeoutMillis:5000})});
  const tag=`crash-qa-${randomUUID()}`, name=tag;
  const connection={host:'127.0.0.1',port:56379};
  const queue=new Queue(name,{connection});queue.on('error',()=>{});
  const observer=createQueueObserver(Queue,name,connection.host,connection.port);
  const requests=[];
  // Count an externally observed POST but never acknowledge it before the process dies.
  const server=createServer((req,res)=>{requests.push([req.method,req.url]);req.resume();if(requests.length>1){res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true}');}});
  let child, childExit, childResult, worker, created=false, execution;
  const read=id=>db.workflowExecution.findUniqueOrThrow({where:{id},include:{steps:{orderBy:{sequence:'asc'}}}});
  async function stopChild(){if(!child)return;if(!childResult){child.kill('SIGKILL');await Promise.race([childExit,sleep(5000).then(()=>{if(!childResult)throw Error('Child process did not terminate');})]);}if(!childResult)throw Error('Child termination unconfirmed');}
  async function deliver(id){
    let completed=false,failed=false;
    worker=new Worker(name,async job=>{assert.equal(job.id,id);assert.deepEqual(job.data,{executionId:id});await new ExecutionEngine(new PrismaExecutionStore(db), (url, init) => fetch(url, init)).run(id);},{connection,concurrency:1});
    worker.on('error',()=>{});worker.on('completed',job=>{if(job.id===id)completed=true;});worker.on('failed',()=>{failed=true;});
    try{await queue.add(EXECUTION_JOB_NAME,{executionId:id},{jobId:id,removeOnComplete:true});await eventually(()=>{assert.equal(failed,false);return completed;},'explicit job delivery');}
    finally{await worker.close();worker=undefined;}
    await eventually(async()=>!(await observer.exists(id)),'completed job removal');
  }
  try{
    await db.$connect();assert.deepEqual(await db.$queryRaw`SELECT current_database() AS name, current_user::text AS role`,[{name:'nexus_analytics_test',role:'nexus_test'}]);
    await queue.waitUntilReady();server.listen(0,'127.0.0.1');await once(server,'listening');
    const destination=`http://127.0.0.1:${server.address().port}/crash-test`;
    await db.workspace.create({data:{id:tag,slug:tag,name:'Crash integration QA'}});created=true;
    const nodes=['start','httpRequest','end'].map(type=>({id:type,type,data:type==='httpRequest'?{requestConfig:{timeoutMs:60000}}:{}}));
    execution=await db.workflowExecution.create({data:{workspaceId:tag,status:'PENDING',definition:{nodes,edges:[{source:'start',target:'httpRequest'},{source:'httpRequest',target:'end'}]},steps:{create:nodes.map((node,i)=>({nodeId:node.id,nodeType:node.type,nodeLabel:node.id,sequence:i+1,method:i===1?'POST':null,url:i===1?destination:null}))}}});
    // Independent process runs the real worker engine/store, not a simulated state write.
    child=spawn(process.execPath,[join(__dirname,'fixtures','worker-crash-child.cjs'),execution.id,tag,destination],{stdio:['ignore','ignore','inherit'],windowsHide:true,env:{...process.env,NODE_ENV:'test'}});
    childExit=new Promise(resolve=>{child.once('error',err=>{childResult={error:err};resolve(childResult);});child.once('exit',(code,signal)=>{childResult={code,signal};resolve(childResult);});});
    await eventually(()=>{assert.equal(childResult,undefined,'Child exited before POST');return requests.length>0;},'POST received from child');
    assert.deepEqual(requests,[['POST','/crash-test']]);
    const before=await read(execution.id);assert.equal(before.status,'RUNNING');assert.deepEqual(before.steps.map(s=>s.status),['SUCCESS','RUNNING','PENDING']);
    assert.equal(childResult,undefined);assert.ok(child.kill('SIGKILL'));await eventually(()=>!!childResult,'abrupt child exit',10000);assert.ok(!childResult.error);assert.ok(childResult.signal==='SIGKILL'||(typeof childResult.code==='number'&&childResult.code!==0),'Expected non-graceful process exit');
    assert.deepEqual(await read(execution.id),before);console.log('Real child killed after one received POST; persisted RUNNING / SUCCESS,RUNNING,PENDING unchanged.');
    await deliver(execution.id);assert.deepEqual(await read(execution.id),before);assert.equal(requests.length,1);
    assert.equal((await inspectRunning(db,observer.exists,execution.id)).decision,'TOO_RECENT');
    // Advance the injected maintenance clock only; do not change persisted timestamps or wait ten minutes.
    const clock=()=>new Date(Date.now()+20*60000);
    assert.equal((await inspectRunning(db,observer.exists,execution.id,clock())).decision,'CANDIDATE');
    assert.equal(await reconcileRunning(db,observer.exists,execution.id,{clock,maintenanceConfirmed:true}),'CLOSED');
    const closed=await read(execution.id);assert.equal(closed.status,'FAILED');assert.equal(closed.durationMs,null);assert.deepEqual(closed.steps.map(s=>s.status),['SUCCESS','FAILED','SKIPPED']);assert.deepEqual(closed.steps[0],before.steps[0]);assert.equal(closed.steps[1].error,STEP_FAILURE);assert.equal(closed.steps[1].durationMs,null);assert.deepEqual(closed.steps[1].input,before.steps[1].input);assert.deepEqual(closed.steps[1].retryAttempts,before.steps[1].retryAttempts);
    await deliver(execution.id);assert.deepEqual(await read(execution.id),closed);assert.equal(requests.length,1);
    console.log('Explicit real BullMQ deliveries before/after reconciliation produced no additional POST; unknown outcome retained; terminal evidence preserved.');
  }finally{
    // Stop only this child/worker, then delete only this synthetic workspace.
    await stopChild();
    try{if(worker)await worker.close();}finally{try{if(server.listening){const closed=new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));server.closeAllConnections();await closed;}}finally{try{if(execution){const job=await queue.getJob(execution.id);if(job)await job.remove();}}finally{try{await queue.close();}finally{try{await observer.close();}finally{try{if(created){assert.equal((await db.workspace.deleteMany({where:{id:tag,slug:tag}})).count,1);assert.equal(await db.workflowExecution.count({where:{workspaceId:tag}}),0);}}finally{await db.$disconnect();}}}}}}
  }
});
