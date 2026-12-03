const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionEngine } = require('../dist/execution-engine.js');
const { ExecutionContext } = require('../dist/execution-context.js');
const { normalizeHttpRequestConfig } = require('../dist/http-request-config.js');
const { validateHttpRequestForExecution } = require('../dist/http-request-readiness.js');
const graph = {nodes: ['start','get','send','end'].map(id=>({id})), edges:[{source:'start',target:'get'},{source:'get',target:'send'},{source:'send',target:'end'}]};
const ref = p => `{{nodes.get.output.body${p}}}`;
const valid = {dynamicReferences:true,pathParameters:{id:ref('.id')},queryParameters:[{key:'name',value:ref('.name')}],headers:[{key:'X-Active',value:ref('.active')}],body:{id:ref('.id'),tags:ref('.tags'),active:ref('.active'),note:ref('.note')}};
const response = (body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const product = {id:42,name:'A/B & C',active:false,tags:['one','two'],note:null};
function fixture(config=valid, opts={}) {
 const nodes = [{id:'start',type:'start'},{id:'get',type:'httpRequest'},{id:'send',type:'httpRequest',data:{baseUrl:'https://example.org',path:'/items/:id',requestConfig:config}},{id:'end',type:'end'}];
 const definition={nodes,edges:opts.edges??graph.edges};
 const steps=nodes.map((n,i)=>({id:n.id,nodeId:n.id,nodeType:n.type,nodeLabel:n.id,sequence:i+1,method:i===1?'GET':i===2?'POST':null,url:i===1?'https://example.com/product':i===2?(opts.url??null):null}));
 const events=[];
 const store={findExecution:async()=>({id:'run',status:'PENDING',definition,steps})};
 store.tryClaimExecution=async(...args)=>{events.push(['tryClaimExecution',...args]);return true;};
 for(const name of ['markStepRunning','markStepRequestUrl','markStepSucceeded','markStepFailed','markPendingStepsSkipped','markExecutionCompleted','markExecutionFailed']) store[name]=async(...args)=>{events.push([name,...args]);};
 return {engine:new ExecutionEngine(store, (url, init) => fetch(url, init)),events,definition};
}
const find=(events,name,id)=>events.find(e=>e[0]===name&&(id===undefined||e[1]===id));
const readiness=(config,method='POST',path='/items/:id')=>validateHttpRequestForExecution('https://example.org',path,method,config,'send',new ExecutionContext(graph));
test('opt-in is explicit and backwards compatible',()=>{assert.equal(normalizeHttpRequestConfig({}).dynamicReferences,undefined);assert.equal(normalizeHttpRequestConfig({dynamicReferences:true}).dynamicReferences,true);assert.equal(normalizeHttpRequestConfig({dynamicReferences:false}).dynamicReferences,false);assert.throws(()=>normalizeHttpRequestConfig({dynamicReferences:'true'}),/boolean/);});
test('prequeue readiness validates dynamic syntax and defers URL',()=>assert.equal(readiness(valid),null));
test('prequeue static URLs retain the existing value and literal syntax',()=>assert.equal(readiness({pathParameters:{id:'{{literal}}'}},'GET'),'https://example.org/items/%7B%7Bliteral%7D%7D'));
test('prequeue rejects malformed references in all enabled destinations',()=>{for(const cfg of [{pathParameters:{id:'{{bad}}'}},{queryParameters:[{key:'x',value:'{{bad}}'}]},{headers:[{key:'X-Test',value:'{{bad}}'}]},{body:{value:'{{bad}}'}}]) assert.throws(()=>readiness({...valid,...cfg}),/reference/i);});
test('prequeue rejects unknown self and downstream references',()=>{for(const id of ['unknown','send','end']) assert.throws(()=>readiness({...valid,body:`{{nodes.${id}.output}}`}),/ancestor|Unknown/);});
test('prequeue rejects missing required parameters and GET bodies',()=>{assert.throws(()=>readiness({dynamicReferences:true}),/Path parameter/);assert.throws(()=>readiness(valid,'GET'),/GET requests/);});
test('prequeue ignores disabled rows and unused parameters',()=>assert.equal(readiness({...valid,pathParameters:{...valid.pathParameters,unused:'{{bad}}'},queryParameters:[{key:'x',value:'{{bad}}',enabled:false}],headers:[{key:'X-Test',value:'{{bad}}',enabled:false}]}),null));
test('worker resolves path query header and typed body from earlier API output and persists URL',async t=>{
 const {engine,events,definition}=fixture();const before=structuredClone(definition);const mock=t.mock.method(globalThis,'fetch',async(url)=>response(url.includes('example.com')?product:{ok:true}));await engine.run('run');
 assert.equal(mock.mock.callCount(),2);const [url,init]=mock.mock.calls[1].arguments;assert.equal(url,'https://example.org/items/42?name=A%2FB+%26+C');assert.equal(init.headers.get('X-Active'),'false');assert.deepEqual(JSON.parse(init.body),{id:42,tags:['one','two'],active:false,note:null});assert.deepEqual(find(events,'markStepRequestUrl','send'),['markStepRequestUrl','send',url]);assert.ok(find(events,'markExecutionCompleted'));assert.deepEqual(definition,before);
});
test('worker records explicit resolution failure and never calls consumer API',async t=>{const {engine,events}=fixture({...valid,body:ref('.missing')});const mock=t.mock.method(globalThis,'fetch',async()=>response(product));await engine.run('run');assert.equal(mock.mock.callCount(),1);assert.match(find(events,'markStepFailed','send')[2].error,/HTTP request configuration or data reference is invalid/);assert.equal(find(events,'markStepRequestUrl','send'),undefined);assert.ok(find(events,'markPendingStepsSkipped'));assert.ok(find(events,'markExecutionFailed'));});
test('worker rejects unrelated output even if it ran earlier',async t=>{const {engine,events}=fixture(valid,{edges:[{source:'start',target:'get'},{source:'start',target:'send'},{source:'send',target:'end'}]});const mock=t.mock.method(globalThis,'fetch',async()=>response(product));await engine.run('run');assert.equal(mock.mock.callCount(),1);assert.match(find(events,'markStepFailed','send')[2].error,/HTTP request configuration or data reference is invalid/);});
test('legacy body keeps literal reference-like strings',async t=>{const {engine,events}=fixture({body:{raw:ref('.id')}},{url:'https://example.org/static'});const mock=t.mock.method(globalThis,'fetch',async()=>response(product));await engine.run('run');assert.deepEqual(JSON.parse(mock.mock.calls[1].arguments[1].body),{raw:ref('.id')});assert.equal(find(events,'markStepRequestUrl','send'),undefined);assert.ok(find(events,'markExecutionCompleted'));});
test('dynamic HTTP errors keep actual URL and status',async t=>{const {engine,events}=fixture();t.mock.method(globalThis,'fetch',async(url)=>url.includes('example.com')?response(product):response({error:'invalid'},422));await engine.run('run');assert.ok(find(events,'markStepRequestUrl','send'));assert.equal(find(events,'markStepFailed','send')[2].statusCode,422);assert.ok(find(events,'markExecutionFailed'));});
test('a malformed snapshot graph cannot leave execution pending',async t=>{const {engine,events}=fixture(valid,{edges:[...graph.edges,{source:'end',target:'start'}]});const mock=t.mock.method(globalThis,'fetch',async()=>response(product));await engine.run('run');assert.equal(mock.mock.callCount(),0);assert.ok(find(events,'markPendingStepsSkipped'));assert.match(find(events,'markExecutionFailed')[2],/Workflow data reference or context is unavailable/);});
