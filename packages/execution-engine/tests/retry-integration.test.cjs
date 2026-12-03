const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionEngine, ExecutionContext, normalizeHttpRequestConfig, buildHttpRequestOptions, validateHttpRequestForExecution, HttpRequestConfigError, OutboundPolicyError } = require('../dist/index.js');
const policy = { maxAttempts: 2, backoff: 'fixed', initialDelayMs: 250, maxDelayMs: 250 };
const config = { retryPolicy: policy };
const node = (id, type='httpRequest', data={}) => ({id,type,data});
const edge = (source,target,sourceHandle) => ({source,target,...(sourceHandle?{sourceHandle}:{})});
const res = (status, body={}, headers={}) => new Response(JSON.stringify(body), {status,headers:{'content-type':'application/json',...headers}});
function fixture({requestConfig=config, method='GET', persist=true, graph, persistError=false}={}) {
 const definition=graph??{nodes:[node('start','start'),node('http','httpRequest',{requestConfig}),node('end','end')],edges:[edge('start','http'),edge('http','end')]};
 const steps=definition.nodes.map((n,i)=>({id:n.id,nodeId:n.id,nodeType:n.type,nodeLabel:n.id,sequence:i+1,method:n.type==='httpRequest'?method:null,url:n.type==='httpRequest'?`https://example.com/${n.id}`:null}));
 const events=[];
 const store={findExecution:async()=>({id:'run',status:'PENDING',definition,steps})};
 store.tryClaimExecution=async(...args)=>{events.push(['tryClaimExecution',...args]);return true;};
 for(const name of ['markStepRunning','markStepRequestUrl','markStepSucceeded','markStepFailed','markStepSkipped','markPendingStepsSkipped','markExecutionCompleted','markExecutionFailed']) store[name]=async(...args)=>events.push([name,...args]);
 if(persist) store.recordStepRetryAttempt=async(id,record)=>{events.push(['attempt',id,record]);if(persistError)throw Error('storage offline');};
 const event=(name,id)=>events.find(e=>e[0]===name&&(id===undefined||e[1]===id));
 const attempts=id=>events.filter(e=>e[0]==='attempt'&&(!id||e[1]===id)).map(e=>e[2]);
 return {run:()=>new ExecutionEngine(store, (url, init) => fetch(url, init)).run('run'),events,event,attempts};
}
const mock=(t,fn)=>t.mock.method(globalThis,'fetch',fn);
test('HTTP config preserves normalized retry policy but legacy shape is unchanged',()=>{
 assert.deepEqual(normalizeHttpRequestConfig(config).retryPolicy,policy);
 assert.notEqual(normalizeHttpRequestConfig(config).retryPolicy,policy);
 assert.equal(Object.hasOwn(normalizeHttpRequestConfig({}),'retryPolicy'),false);
});
test('HTTP config wraps invalid retry policies in the existing typed configuration error',()=>{
 for(const retryPolicy of [null,undefined,{maxAttempts:5},{maxAttempts:'2'}]) assert.throws(()=>normalizeHttpRequestConfig({retryPolicy}),HttpRequestConfigError);
});
test('HTTP options and readiness reject non-GET retry policies',()=>{
 const context=new ExecutionContext({nodes:[node('start','start'),node('http'),node('end','end')],edges:[edge('start','http'),edge('http','end')]});
 assert.throws(()=>buildHttpRequestOptions('POST',config),HttpRequestConfigError);
 assert.throws(()=>validateHttpRequestForExecution('https://example.com','/http','POST',config,'http',context),HttpRequestConfigError);
 assert.equal(validateHttpRequestForExecution('https://example.com','/http','GET',config,'http',context),'https://example.com/http');
});
test('real engine recovers after HTTP 503, publishes only final output and persists before retry',async t=>{
 const f=fixture();let count=0;const m=mock(t,async()=>{count++;if(count===2) assert.equal(f.attempts('http')[0].nextDelayMs,250);return count===1?res(503,{stale:true}):res(200,{fresh:true});});
 await f.run();assert.equal(m.mock.callCount(),2);assert.equal(f.attempts('http').length,2);assert.equal(f.attempts('http')[1].stopReason,'success');assert.deepEqual(f.event('markStepSucceeded','http')[2].output.body,{fresh:true});assert.deepEqual(f.event('markStepRunning','end')[3].sourceOutputs.http.body,{fresh:true});assert.ok(f.event('markExecutionCompleted'));
 assert.notEqual(m.mock.calls[0].arguments[1].signal,m.mock.calls[1].arguments[1].signal);
});
test('real engine exhausts attempts and preserves final HTTP error output',async t=>{
 const f=fixture();let n=0;const m=mock(t,async()=>res(++n===1?503:502,{n}));await f.run();assert.equal(m.mock.callCount(),2);assert.equal(f.attempts()[1].stopReason,'attempt_limit');assert.equal(f.event('markStepFailed','http')[2].statusCode,502);assert.deepEqual(f.event('markStepFailed','http')[2].output.body,{n:2});assert.ok(f.event('markExecutionFailed'));assert.equal(f.event('markStepRunning','end'),undefined);
});
test('permanent HTTP failure stops at first attempt',async t=>{const f=fixture();const m=mock(t,async()=>res(401));await f.run();assert.equal(m.mock.callCount(),1);assert.equal(f.attempts()[0].stopReason,'not_retryable');});
test('legacy GET and POST each retain one attempt while recording real attempts when supported',async t=>{const m=mock(t,async()=>res(503));for(const method of ['GET','POST']){const f=fixture({method,requestConfig:{}});await f.run();assert.equal(f.attempts().length,1);assert.equal(f.attempts()[0].stopReason,'attempt_limit');}assert.equal(m.mock.callCount(),2);});
test('retry-enabled requests require persistence before fetch',async t=>{const f=fixture({persist:false});const m=mock(t,async()=>res(200));await f.run();assert.equal(m.mock.callCount(),0);assert.match(f.event('markStepFailed','http')[2].error,/require attempt persistence/);});
test('storage failure prevents any further requests and fails execution',async t=>{const f=fixture({persistError:true});const m=mock(t,async()=>res(503));await f.run();assert.equal(m.mock.callCount(),1);assert.match(f.event('markStepFailed','http')[2].error,/HTTP attempt history is unavailable/);assert.ok(f.event('markExecutionFailed'));});
test('non-GET retry opt-in fails before fetch and creates no attempts',async t=>{const f=fixture({method:'POST'});const m=mock(t,async()=>res(200));await f.run();assert.equal(m.mock.callCount(),0);assert.equal(f.attempts().length,0);assert.match(f.event('markStepFailed','http')[2].error,/HTTP request configuration or data reference is invalid/);});
test('Retry-After greater than policy maximum stops actual request loop',async t=>{const f=fixture();const m=mock(t,async()=>res(429,{}, {'retry-after':'1'}));await f.run();assert.equal(m.mock.callCount(),1);assert.equal(f.attempts()[0].stopReason,'retry_after_exceeds_limit');});
test('transient transport failure recovers while unknown transport stops',async t=>{let n=0;const m=mock(t,async()=>{if(++n===1)throw new TypeError('fetch failed',{cause:Object.assign(new Error(),{code:'ECONNRESET'})});if(n===2)return res(200);throw new TypeError('fetch failed');});const f=fixture();await f.run();assert.equal(f.attempts()[0].classification.reason,'transient_transport');assert.ok(f.event('markExecutionCompleted'));const g=fixture();await g.run();assert.equal(g.attempts()[0].stopReason,'not_retryable');assert.equal(m.mock.callCount(),3);});
test('local timer creates retryable timeout and next attempt uses a fresh signal',async t=>{const f=fixture({requestConfig:{...config,timeoutMs:1000}});let n=0;const m=mock(t,async(_url,init)=>{if(++n===1)return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));assert.equal(init.signal.aborted,false);return res(200);});await f.run();assert.equal(m.mock.callCount(),2);assert.equal(f.attempts()[0].classification.reason,'local_timeout');assert.ok(f.event('markExecutionCompleted'));});
test('known permanent HTTP status stays nonretryable when reading body fails',async t=>{const f=fixture();const m=mock(t,async()=>({ok:false,status:401,statusText:'Unauthorized',headers:new Headers({'content-type':'application/json'}),json:async()=>{throw Object.assign(new Error(),{code:'ECONNRESET'});}}));await f.run();assert.equal(m.mock.callCount(),1);assert.equal(f.attempts()[0].classification.statusCode,401);assert.equal(f.event('markStepFailed','http')[2].statusCode,401);});
test('dynamic URL and headers are resolved before attempts, reused on retry, and never written into attempt log',async t=>{
 const graph={nodes:[node('start','start'),node('http','httpRequest',{baseUrl:'https://example.com',path:'/items',requestConfig:{...config,dynamicReferences:true,queryParameters:[{key:'id',value:'{{nodes.start.output.nodeId}}'}],headers:[{key:'X-Test',value:'{{nodes.start.output.nodeId}}'}]}}),node('end','end')],edges:[edge('start','http'),edge('http','end')]};const f=fixture({graph});let n=0;const m=mock(t,async()=>res(++n===1?503:200));await f.run();assert.equal(m.mock.callCount(),2);for(const call of m.mock.calls){assert.equal(call.arguments[0],'https://example.com/items?id=start');assert.equal(call.arguments[1].headers.get('x-test'),'start');}assert.equal(f.events.filter(e=>e[0]==='markStepRequestUrl').length,1);assert.equal(JSON.stringify(f.attempts()).includes('x-test'),false);
});
test('invalid dynamic reference does not start HTTP attempts',async t=>{const graph={nodes:[node('start','start'),node('http','httpRequest',{baseUrl:'https://example.com',path:'/items',requestConfig:{...config,dynamicReferences:true,queryParameters:[{key:'id',value:'{{nodes.start.output.missing}}'}]}}),node('end','end')],edges:[edge('start','http'),edge('http','end')]};const f=fixture({graph});const m=mock(t,async()=>res(200));await f.run();assert.equal(m.mock.callCount(),0);assert.equal(f.attempts().length,0);assert.ok(f.event('markExecutionFailed'));});
test('condition branch skips retry-enabled inactive nodes and uses final active output',async t=>{const graph={nodes:[node('start','start'),node('condition','condition',{conditionConfig:{left:{kind:'literal',value:1},right:{kind:'literal',value:0},operator:'gt'}}),node('yes','httpRequest',{requestConfig:config}),node('no','httpRequest',{requestConfig:config}),node('end','end')],edges:[edge('start','condition'),edge('condition','yes','true'),edge('condition','no','false'),edge('yes','end'),edge('no','end')]};const f=fixture({graph});let n=0;const m=mock(t,async()=>res(++n===1?503:200,{n}));await f.run();assert.deepEqual(m.mock.calls.map(c=>c.arguments[0]),['https://example.com/yes','https://example.com/yes']);assert.equal(f.attempts('no').length,0);assert.equal(f.event('markStepSkipped','no')[3],'CONDITION_BRANCH_NOT_SELECTED');assert.deepEqual(f.event('markStepRunning','end')[3].sourceOutputs.yes.body,{n:2});assert.ok(f.event('markExecutionCompleted'));});

test('outbound policy denial is not retried even with retry opt-in',async t=>{
 const f=fixture();const m=mock(t,async()=>{throw new OutboundPolicyError();});
 await f.run();assert.equal(m.mock.callCount(),1);assert.equal(f.attempts()[0].stopReason,'not_retryable');assert.equal(f.attempts()[0].classification.retryable,false);assert.match(f.event('markStepFailed','http')[2].error,/outbound network policy/);
});
