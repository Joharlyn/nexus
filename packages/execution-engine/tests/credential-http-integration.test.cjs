const test = require('node:test');
const assert = require('node:assert/strict');
const {ExecutionEngine, normalizeHttpRequestConfig} = require('../dist/index.js');
const {buildCredentialHeader, credentialSensitiveVariants, sanitizeCredentialBody} = require('../dist/credential-http.js');
const token = 'synthetic-token-35';
const secret = {kind:'bearerToken',token};
const ref = {credentialId:'cred_1'};
const config = {credentialReference:ref};
const node=(id,type,data={})=>({id,type,data});
const edge=(source,target,sourceHandle)=>({source,target,...(sourceHandle?{sourceHandle}:{})});
function fixture({requestConfig=config, resolve=async()=>secret, graph, apiId='api_1', destination='https://api.example.test/items', attemptPersistence}={}) {
 const definition=graph??{nodes:[node('start','start'),node('http','httpRequest',{apiId,baseUrl:'https://api.example.test',path:'/items',requestConfig}),node('end','end')],edges:[edge('start','http'),edge('http','end')]};
 const steps=definition.nodes.map((n,i)=>({id:n.id,nodeId:n.id,nodeType:n.type,nodeLabel:n.id,sequence:i+1,method:n.type==='httpRequest'?'GET':null,url:n.type==='httpRequest'?destination:null}));
 const events=[],lookups=[];
 const store={findExecution:async()=>({id:'run',status:'PENDING',definition,steps})};
 store.tryClaimExecution=async(...args)=>{events.push(['tryClaimExecution',...args]);return true;};
 for(const name of ['markStepRunning','markStepRequestUrl','markStepSucceeded','markStepFailed','markStepSkipped','markPendingStepsSkipped','markExecutionCompleted','markExecutionFailed','recordStepRetryAttempt']) store[name]=async(...args)=>events.push([name,...args]);
 if(attemptPersistence) store.recordStepRetryAttempt=attemptPersistence;
 if(resolve) store.resolveCredential=async lookup=>{lookups.push(lookup);return resolve(lookup);};
 return {run:()=>new ExecutionEngine(store, (url, init) => fetch(url, init)).run('run'),events,lookups,event:(name,id)=>events.find(e=>e[0]===name&&(id===undefined||e[1]===id)),attempts:()=>events.filter(e=>e[0]==='recordStepRetryAttempt')};
}
const res=(status=200,body={ok:true},headers={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}});
for(const [value,name,expected] of [[secret,'authorization','Bearer '+token],[{kind:'apiKey',headerName:'x-api-key',value:'synthetic-key-35'},'x-api-key','synthetic-key-35'],[{kind:'basicAuth',username:'test-user-35',password:'test-password-35'},'authorization','Basic '+Buffer.from('test-user-35:test-password-35').toString('base64')]]) {
 test('injects '+value.kind+' only into the outgoing request',async t=>{
  const f=fixture({resolve:async()=>value}); const m=t.mock.method(globalThis,'fetch',async(url,init)=>{assert.equal(init.headers.get(name),expected);assert.equal(init.redirect,'error');return res();});
  await f.run();assert.equal(m.mock.callCount(),1);assert.deepEqual(f.lookups,[{executionId:'run',credentialId:'cred_1',apiId:'api_1',destination:'https://api.example.test/items'}]);assert.ok(f.event('markExecutionCompleted'));assert.ok(!JSON.stringify(f.events).includes(expected));
 });
}
test('reference is literal only and normal headers cannot override authentication',()=>{
 for(const v of [null,{}, {credentialId:'{{nodes.x.output}}'}, {credentialId:'cred_1',token}]) assert.throws(()=>normalizeHttpRequestConfig({credentialReference:v}));
 for(const key of ['Authorization','X-API-Key','Api-Key','X-Auth-Token','X-Access-Token']) assert.throws(()=>normalizeHttpRequestConfig({...config,headers:[{key,value:'fake'}]}));
});
test('missing resolver, missing API and denied credential never fetch or record an attempt',async t=>{
 const m=t.mock.method(globalThis,'fetch',async()=>res());for(const f of [fixture({resolve:null}),fixture({apiId:''}),fixture({resolve:async()=>{throw Error(token);}})]) {await f.run();assert.ok(f.event('markExecutionFailed'));assert.equal(f.attempts().length,0);assert.ok(!JSON.stringify(f.events).includes(token));}assert.equal(m.mock.callCount(),0);
});
test('dynamic URL is resolved before authorization and passed unchanged to fetch',async t=>{
 const f=fixture({requestConfig:{...config,dynamicReferences:true,queryParameters:[{key:'id',value:'{{nodes.start.output.nodeId}}'}]}});const m=t.mock.method(globalThis,'fetch',async()=>res());await f.run();assert.equal(f.lookups[0].destination,'https://api.example.test/items?id=start');assert.equal(m.mock.calls[0].arguments[0],f.lookups[0].destination);
});
test('success strips response headers/status text and redacts body before downstream context',async t=>{
 const f=fixture();t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({id:21,echo:token,[token]:'key',nested:['Bearer '+token],encoded:Buffer.from(token).toString('base64')}),{status:200,statusText:token,headers:{'content-type':'application/json','x-echo':token,'set-cookie':'session=private'}}));await f.run();const out=f.event('markStepSucceeded','http')[2].output;assert.deepEqual(out.body,{id:21,echo:null,nested:[null],encoded:null});assert.deepEqual(out.headers,{});assert.equal(out.statusText,'');assert.deepEqual(f.event('markStepRunning','end')[3].sourceOutputs.http,out);assert.ok(!JSON.stringify(f.events).includes(token));
});
test('401 preserves status but not echoed secret or reason phrase and is not retried',async t=>{
 const f=fixture({requestConfig:{...config,retryPolicy:{maxAttempts:3,backoff:'fixed',initialDelayMs:250,maxDelayMs:250}}});const m=t.mock.method(globalThis,'fetch',async()=>new Response(token,{status:401,statusText:token,headers:{'x-echo':token}}));await f.run();assert.equal(m.mock.callCount(),1);const err=f.event('markStepFailed','http')[2];assert.equal(err.statusCode,401);assert.equal(err.output.body,null);assert.equal(f.attempts().length,1);assert.ok(!JSON.stringify(f.events).includes(token));
});
test('transport failure never echoes raw error message',async t=>{const f=fixture();t.mock.method(globalThis,'fetch',async()=>{throw Error(token);});await f.run();assert.ok(f.event('markExecutionFailed'));assert.ok(!JSON.stringify(f.events).includes(token));});
test('each retry rechecks authorization and uses the final successful response',async t=>{
 const f=fixture({requestConfig:{...config,retryPolicy:{maxAttempts:2,backoff:'fixed',initialDelayMs:250,maxDelayMs:250}}});let n=0;const m=t.mock.method(globalThis,'fetch',async()=>res(++n===1?503:200,{n}));await f.run();assert.equal(m.mock.callCount(),2);assert.equal(f.lookups.length,2);assert.equal(f.attempts().length,2);assert.deepEqual(f.event('markStepSucceeded','http')[2].output.body,{n:2});
});
test('revocation before retry stops without a second HTTP attempt',async t=>{
 let n=0;const f=fixture({resolve:async()=>{if(++n>1)throw Error(token);return secret;},requestConfig:{...config,retryPolicy:{maxAttempts:2,backoff:'fixed',initialDelayMs:250,maxDelayMs:250}}});const m=t.mock.method(globalThis,'fetch',async()=>res(503));await f.run();assert.equal(m.mock.callCount(),1);assert.equal(f.lookups.length,2);assert.equal(f.attempts().length,1);assert.ok(f.event('markExecutionFailed'));assert.ok(!JSON.stringify(f.events).includes(token));
});
test('inactive conditional branch never resolves credential or sends a request',async t=>{
 const graph={nodes:[node('start','start'),node('cond','condition',{conditionConfig:{left:{kind:'literal',value:true},right:{kind:'literal',value:true},operator:'eq'}}),node('yes','httpRequest'),node('no','httpRequest',{apiId:'api_1',requestConfig:config}),node('end','end')],edges:[edge('start','cond'),edge('cond','yes','true'),edge('cond','no','false'),edge('yes','end'),edge('no','end')]};const f=fixture({graph});const m=t.mock.method(globalThis,'fetch',async()=>res());await f.run();assert.equal(f.lookups.length,0);assert.equal(m.mock.callCount(),1);assert.ok(f.event('markStepSkipped','no'));assert.ok(f.event('markExecutionCompleted'));
});
test('Basic known-value filter removes username, password and encoded pair',()=>{const h=buildCredentialHeader({kind:'basicAuth',username:'example-user',password:'example-password'});const variants=credentialSensitiveVariants(h.sensitive);assert.deepEqual(sanitizeCredentialBody({name:'example-user',password:'example-password',auth:h.value,id:21},variants),{name:null,password:null,auth:null,id:21});});

// Native fetch against a loopback test server; no external API or real secret.
async function localServer(t, handler) {
 const server=require('node:http').createServer(handler);
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 return `http://127.0.0.1:${server.address().port}`;
}
test('real HTTP redirects cannot forward authentication to same or different origins',async t=>{
 let foreignCalls=0, targetCalls=0, initialCalls=0;
 const foreign=await localServer(t,(_req,res)=>{foreignCalls++;res.end('unexpected');});
 const origin=await localServer(t,(req,res)=>{
  if(req.url==='/target'){targetCalls++;res.end('unexpected');return;}
  initialCalls++;assert.equal(req.headers.authorization,'Bearer '+token);
  res.writeHead(302,{location:req.url==='/same'?'/target':foreign+'/target'});res.end();
 });
 for(const path of ['/same','/cross']) {
  const f=fixture({destination:origin+path});await f.run();
  assert.ok(f.event('markExecutionFailed'));assert.equal(f.attempts().length,1);assert.ok(!JSON.stringify(f.events).includes(token));
 }
 assert.equal(initialCalls,2);assert.equal(foreignCalls,0);assert.equal(targetCalls,0);
});
test('real HTTP echo removes JSON values and keys and response headers before persistence',async t=>{
 const origin=await localServer(t,(req,res)=>{
  assert.equal(req.headers.authorization,'Bearer '+token);
  res.writeHead(200,{'content-type':'application/json','x-echo':token});
  res.end(JSON.stringify({id:21,[token]:'bad',echo:req.headers.authorization,nested:[token]}));
 });
 const f=fixture({destination:origin+'/echo'});await f.run();
 assert.deepEqual(f.event('markStepSucceeded','http')[2].output.body,{id:21,echo:null,nested:[null]});
 assert.ok(!JSON.stringify(f.events).includes(token));assert.ok(f.event('markExecutionCompleted'));
});
test('real text response and error reason phrase are filtered',async t=>{
 const origin=await localServer(t,(req,res)=>{res.writeHead(401,token,{'content-type':'text/plain','x-echo':token});res.end(req.headers.authorization);});
 const f=fixture({destination:origin+'/error'});await f.run();
 const error=f.event('markStepFailed','http')[2];assert.equal(error.statusCode,401);assert.equal(error.output.body,null);assert.equal(error.output.statusText,'');assert.ok(!JSON.stringify(f.events).includes(token));
});
test('real malformed JSON with secret excerpt never exposes parser text',async t=>{
 const origin=await localServer(t,(_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end('{"secret":"'+token+'", broken}');});
 const f=fixture({destination:origin+'/bad-json'});await f.run();
 assert.equal(f.event('markStepSucceeded','http')[2].output.body,null);assert.ok(!JSON.stringify(f.events).includes(token));
});
test('real invalid compressed response cannot expose transport or decompression error contents',async t=>{
 const origin=await localServer(t,(_req,res)=>{res.writeHead(200,{'content-encoding':'gzip','content-type':'text/plain'});res.end(token);});
 const f=fixture({destination:origin+'/bad-gzip'});await f.run();
 assert.ok(f.event('markExecutionFailed'));assert.ok(!JSON.stringify(f.events).includes(token));
});
test('known-value filtering covers mixed percent escapes, form encoding and unpadded base64url',()=>{
 const raw='synthetic + /~>';const variants=credentialSensitiveVariants([raw]);
 const percent=encodeURIComponent(raw).replace(/%2B/g,'%2b').replace(/%3E/g,'%3e');
 const form=new URLSearchParams([['v',raw]]).toString().slice(2);
 const base64url=Buffer.from(raw).toString('base64url');
 assert.deepEqual(sanitizeCredentialBody({percent,form,base64url,[percent]:'key',ordinary:'safe'},variants),{percent:null,form:null,base64url:null,ordinary:'safe'});
});
test('secret-looking Retry-After is not echoed or converted into a wait',async t=>{
 const f=fixture({requestConfig:{...config,retryPolicy:{maxAttempts:3,backoff:'fixed',initialDelayMs:250,maxDelayMs:500}}});
 const m=t.mock.method(globalThis,'fetch',async()=>res(503,{echo:token},{'retry-after':token}));await f.run();
 assert.equal(m.mock.callCount(),1);assert.equal(f.attempts()[0][2].stopReason,'retry_after_invalid');assert.ok(!JSON.stringify(f.events).includes(token));
});
test('authenticated attempt persistence failure never records a raw diagnostic or sends another request',async t=>{
 const f=fixture({attemptPersistence:async()=>{throw Error(token);},requestConfig:{...config,retryPolicy:{maxAttempts:3,backoff:'fixed',initialDelayMs:250,maxDelayMs:500}}});
 const m=t.mock.method(globalThis,'fetch',async()=>res(503,{echo:token}));await f.run();
 assert.equal(m.mock.callCount(),1);assert.equal(f.event('markStepFailed','http')[2].error,'Authenticated HTTP attempt history is unavailable.');
 assert.ok(f.event('markExecutionFailed'));assert.ok(!JSON.stringify(f.events).includes(token));
});
