const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionEngine } = require('../dist/execution-engine.js');
const literal = value => ({kind:'literal',value});
const ref = value => ({kind:'reference',value});
const condition = (id, left=literal(1), right=literal(0), operator='gt') => ({id,type:'condition',data:{conditionConfig:{left,right,operator}}});
const node = (id,type='httpRequest',data={}) => ({id,type,data});
const edge = (source,target,sourceHandle) => ({source,target,...(sourceHandle===undefined?{}:{sourceHandle})});
const branchGraph = (left=literal(1), right=literal(0)) => ({nodes:[node('start','start'),condition('check',left,right),node('yes'),node('no'),node('end','end')],edges:[edge('start','check'),edge('check','yes','true'),edge('check','no','false'),edge('yes','end'),edge('no','end')]});
function fixture(definition, transform=steps=>steps) {
  const events=[];
  const steps=transform(definition.nodes.map((n,i)=>({id:`step-${n.id}`,nodeId:n.id,nodeType:n.type,nodeLabel:n.id,sequence:i+1,method:n.type==='httpRequest'?'GET':null,url:n.type==='httpRequest'?`https://example.com/${n.id}`:null})));
  const store={findExecution:async()=>({id:'run',status:'PENDING',definition,steps})};
 store.tryClaimExecution=async(...args)=>{events.push(['tryClaimExecution',...args]);return true;};
  for(const name of ['markStepRunning','markStepRequestUrl','markStepSucceeded','markStepFailed','markStepSkipped','markPendingStepsSkipped','markExecutionCompleted','markExecutionFailed']) store[name]=async(...args)=>events.push([name,...args]);
  const event=(name,id)=>events.find(e=>e[0]===name&&(id===undefined||e[1]===`step-${id}`));
  return {engine:new ExecutionEngine(store, (url, init) => fetch(url, init)),events,event};
}
const response=(body={},status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const fetchMock=(t,handler=async()=>response())=>t.mock.method(globalThis,'fetch',handler);
const urls=mock=>mock.mock.calls.map(c=>c.arguments[0]);
const success=(f,id)=>f.event('markStepSucceeded',id)?.[2];
const skipped=(f,id)=>f.event('markStepSkipped',id)?.[3];
const input=(f,id)=>f.event('markStepRunning',id)?.[3]?.sourceOutputs;
async function run(f){await f.engine.run('run');return f;}

test('conditional engine executes TRUE only, records decision and skips FALSE without running it',async t=>{
 const graph=branchGraph();const before=structuredClone(graph);const mock=fetchMock(t);const f=await run(fixture(graph));
 assert.deepEqual(urls(mock),['https://example.com/yes']);assert.deepEqual(success(f,'check').output,{result:true,branch:'true',operator:'gt'});assert.equal(success(f,'check').statusCode,null);
 assert.equal(skipped(f,'no'),'CONDITION_BRANCH_NOT_SELECTED');assert.equal(f.event('markStepRunning','no'),undefined);assert.ok(success(f,'end'));assert.ok(f.event('markExecutionCompleted'));assert.equal(f.event('markExecutionFailed'),undefined);assert.deepEqual(graph,before);
});
test('conditional engine executes FALSE only and a false decision is a success',async t=>{
 const mock=fetchMock(t);const f=await run(fixture(branchGraph(literal(0))));assert.deepEqual(urls(mock),['https://example.com/no']);assert.deepEqual(success(f,'check').output,{result:false,branch:'false',operator:'gt'});assert.equal(skipped(f,'yes'),'CONDITION_BRANCH_NOT_SELECTED');assert.ok(f.event('markExecutionCompleted'));
});
test('conditional engine evaluates a real prior HTTP response and exposes decision to downstream nodes',async t=>{
 const graph=branchGraph(ref('{{nodes.product.output.body.stock}}'));graph.nodes.splice(1,0,node('product'));graph.edges[0]=edge('product','check');graph.edges.unshift(edge('start','product'));
 graph.nodes.find(n=>n.id==='yes').data={baseUrl:'https://example.com',path:'/yes',requestConfig:{dynamicReferences:true,queryParameters:[{key:'decision',value:'{{nodes.check.output.result}}'}]}};
 const mock=fetchMock(t,async url=>response(url.endsWith('product')?{stock:84}:{}));const f=await run(fixture(graph));assert.deepEqual(urls(mock),['https://example.com/product','https://example.com/yes?decision=true']);assert.equal(success(f,'check').output.result,true);assert.ok(f.event('markExecutionCompleted'));
});
test('conditional engine converges once and supplies only active immediate inputs',async t=>{
 const mock=fetchMock(t);const f=await run(fixture(branchGraph()));assert.equal(mock.mock.callCount(),1);assert.deepEqual(Object.keys(input(f,'end')),['yes']);assert.equal(f.events.filter(e=>e[0]==='markStepRunning'&&e[1]==='step-end').length,1);assert.deepEqual(Object.keys(f.event('markExecutionCompleted')[2].endOutputs),['end']);
});
test('conditional engine propagates omission through a chain without side effects',async t=>{
 const g=branchGraph();g.nodes.splice(4,0,node('no2'));g.edges=g.edges.filter(e=>!(e.source==='no'&&e.target==='end'));g.edges.push(edge('no','no2'),edge('no2','end'));const mock=fetchMock(t);const f=await run(fixture(g));assert.deepEqual(urls(mock),['https://example.com/yes']);assert.equal(skipped(f,'no'),'CONDITION_BRANCH_NOT_SELECTED');assert.equal(skipped(f,'no2'),'CONDITION_BRANCH_NOT_SELECTED');assert.ok(success(f,'end'));
});
test('conditional engine supports nested selected conditions',async t=>{
 const g={nodes:[node('start','start'),condition('outer'),condition('inner',literal(0)),node('a'),node('b'),node('c'),node('end','end')],edges:[edge('start','outer'),edge('outer','inner','true'),edge('outer','c','false'),edge('inner','a','true'),edge('inner','b','false'),edge('a','end'),edge('b','end'),edge('c','end')]};const mock=fetchMock(t);const f=await run(fixture(g));assert.deepEqual(urls(mock),['https://example.com/b']);assert.equal(success(f,'inner').output.result,false);assert.ok(skipped(f,'a'));assert.ok(skipped(f,'c'));assert.ok(f.event('markExecutionCompleted'));
});
test('conditional engine does not evaluate an unselected nested condition even if its data would fail',async t=>{
 const g={nodes:[node('start','start'),condition('outer',literal(0)),condition('inner',ref('{{nodes.start.output.missing}}')),node('a'),node('b'),node('c'),node('end','end')],edges:[edge('start','outer'),edge('outer','inner','true'),edge('outer','c','false'),edge('inner','a','true'),edge('inner','b','false'),edge('a','end'),edge('b','end'),edge('c','end')]};const mock=fetchMock(t);const f=await run(fixture(g));assert.deepEqual(urls(mock),['https://example.com/c']);for(const id of ['inner','a','b'])assert.ok(skipped(f,id));assert.equal(f.event('markStepFailed','inner'),undefined);assert.ok(f.event('markExecutionCompleted'));
});
test('conditional engine includes only the selected terminal in execution output',async t=>{
 const g={nodes:[node('start','start'),condition('check',literal(0)),node('endTrue','end'),node('endFalse','end')],edges:[edge('start','check'),edge('check','endTrue','true'),edge('check','endFalse','false')]};const mock=fetchMock(t);const f=await run(fixture(g));assert.equal(mock.mock.callCount(),0);assert.ok(skipped(f,'endTrue'));assert.deepEqual(Object.keys(f.event('markExecutionCompleted')[2].endOutputs),['endFalse']);
});
test('conditional engine executes a join reached through another active edge but excludes inactive condition edge input',async t=>{
 const g=branchGraph(literal(0));g.edges.push(edge('start','yes'));const mock=fetchMock(t);const f=await run(fixture(g));assert.deepEqual(urls(mock),['https://example.com/yes','https://example.com/no']);assert.deepEqual(Object.keys(input(f,'yes')),['start']);assert.deepEqual(Object.keys(input(f,'end')),['yes','no']);assert.ok(f.event('markExecutionCompleted'));
});
test('conditional engine fails on missing reference instead of activating FALSE',async t=>{
 const g=branchGraph(ref('{{nodes.start.output.missing}}'));const mock=fetchMock(t);const f=await run(fixture(g));assert.equal(mock.mock.callCount(),0);assert.match(f.event('markStepFailed','check')[2].error,/Condition configuration or evaluation failed/);assert.ok(f.event('markPendingStepsSkipped'));assert.ok(f.event('markExecutionFailed'));assert.equal(f.event('markExecutionCompleted'),undefined);
});
test('conditional engine fails when a downstream reference needs a skipped output',async t=>{
 const g=branchGraph();g.nodes.splice(4,0,node('join','httpRequest',{baseUrl:'https://example.com',path:'/join',requestConfig:{dynamicReferences:true,queryParameters:[{key:'value',value:'{{nodes.no.output.body.id}}'}]}}));g.edges=g.edges.filter(e=>e.target!=='end');g.edges.push(edge('yes','join'),edge('no','join'),edge('join','end'));const mock=fetchMock(t);const f=await run(fixture(g));assert.deepEqual(urls(mock),['https://example.com/yes']);assert.match(f.event('markStepFailed','join')[2].error,/HTTP request configuration or data reference is invalid/);assert.ok(f.event('markExecutionFailed'));
});
test('conditional engine keeps HTTP failures fatal in the selected branch',async t=>{
 const mock=fetchMock(t,async()=>response({error:'bad'},503));const f=await run(fixture(branchGraph()));assert.deepEqual(urls(mock),['https://example.com/yes']);assert.equal(f.event('markStepFailed','yes')[2].statusCode,503);assert.ok(f.event('markExecutionFailed'));assert.equal(f.event('markExecutionCompleted'),undefined);
});
test('conditional engine rejects malformed handles before making any HTTP request',async t=>{
 const g=branchGraph();g.edges[1].sourceHandle='bad';const mock=fetchMock(t);const f=await run(fixture(g));assert.equal(mock.mock.callCount(),0);assert.match(f.event('markExecutionFailed')[2],/Conditional workflow graph is invalid/);assert.equal(f.event('markStepRunning','start'),undefined);
});
test('conditional engine rejects missing or duplicate step records before running',async t=>{
 const mock=fetchMock(t);for(const mutate of [s=>s.slice(0,-1),s=>[...s,{...s[4],sequence:6}],s=>s.map((x,i)=>i===2?{...x,nodeType:'end'}:x)]){const f=await run(fixture(branchGraph(),mutate));assert.ok(f.event('markExecutionFailed'));assert.equal(f.event('markStepRunning','start'),undefined);}assert.equal(mock.mock.callCount(),0);
});
test('conditional engine rejects out-of-order steps before running',async t=>{
 const mock=fetchMock(t);const f=await run(fixture(branchGraph(),s=>[s[0],s[2],s[1],...s.slice(3)].map((x,i)=>({...x,sequence:i+1}))));assert.equal(mock.mock.callCount(),0);assert.match(f.event('markExecutionFailed')[2],/Workflow execution failed/);
});
test('conditional engine rejects invalid sourceHandle type before execution',async t=>{
 const g=branchGraph();g.edges[1].sourceHandle=42;const mock=fetchMock(t);const f=await run(fixture(g));assert.equal(mock.mock.callCount(),0);assert.match(f.event('markExecutionFailed')[2],/invalid sourceHandle/);
});
