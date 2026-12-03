const test=require('node:test');
const assert=require('node:assert/strict');
const {runExecutionJob}=require('../dist/execution-job-boundary.js');
test('job boundary preserves successful return and calls engine once',async()=>{const ids=[];assert.deepEqual(await runExecutionJob({run:async id=>{ids.push(id);}},'run'),{executionId:'run'});assert.deepEqual(ids,['run']);});
test('job boundary rejects invalid identifiers without calling engine',async()=>{let called=false;for(const id of [null,undefined,3,''])await assert.rejects(runExecutionJob({run:async()=>{called=true;}},id),/valid executionId/);assert.equal(called,false);});
test('job boundary rejects with fixed error without raw message, cause or stack',async()=>{let called=0;const marker='SYNTHETIC_PRIVATE_DRIVER_ERROR';await assert.rejects(runExecutionJob({run:async()=>{called++;throw new Error(marker,{cause:new Error(marker)});}},'run'),err=>err.message==='Execution job failed.' && err.cause===undefined && !err.stack.includes(marker));assert.equal(called,1);});
