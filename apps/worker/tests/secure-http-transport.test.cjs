const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const https = require('node:https');
const tls = require('node:tls');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { gzipSync } = require('node:zlib');
const { createSecureHttpTransport } = require('../dist/secure-http-transport.js');
const { readOutboundPolicy, OutboundPolicyError } = require('../dist/outbound-network-policy.js');
const publicPolicy = readOutboundPolicy('production', undefined);
const localPolicy = readOutboundPolicy('development', 'true');
const init = (extra = {}) => ({ method:'GET', redirect:'error', signal:new AbortController().signal, ...extra });
const publicV4 = { address:'8.8.8.8', family:4 };
const publicV6 = { address:'2606:4700:4700::1111', family:6 };
function mockRequest(t, module, { status=200, headers=['Content-Type','application/json'], body=Buffer.from('{"ok":true}') }={}) {
  const calls=[];
  const mock=t.mock.method(module,'request',(options,callback)=>{
    const req=new EventEmitter();
    req.end=data=>{
      calls.push({options,data});
      const res=Readable.from([body]);
      res.statusCode=status;res.statusMessage='OK';res.rawHeaders=headers;
      queueMicrotask(()=>callback(res));
    };
    return req;
  });
  return {calls,mock};
}
test('private destinations reject before DNS or connection',async t=>{
  const h=mockRequest(t,http);let resolved=0;
  const transport=createSecureHttpTransport(publicPolicy,async()=>{resolved++;return [publicV4]});
  for(const url of ['http://127.0.0.1:4100/','http://10.0.0.1/','http://[::1]/','http://redis/'])
    await assert.rejects(transport(url,init()),OutboundPolicyError);
  assert.equal(resolved,0);assert.equal(h.mock.mock.callCount(),0);
});
test('mixed, malformed, empty or rejected DNS answers never connect',async t=>{
  const h=mockRequest(t,https);
  for(const records of [[],[publicV4,{address:'10.0.0.1',family:4}], [{address:'8.8.8.8',family:6}]]){
    await assert.rejects(createSecureHttpTransport(publicPolicy,async()=>records)('https://example.com/',init()),OutboundPolicyError);
  }
  await assert.rejects(createSecureHttpTransport(publicPolicy,async()=>{throw new Error('private resolver diagnostic')})('https://example.com/',init()),{message:'HTTP transport failed.'});
  assert.equal(h.mock.mock.callCount(),0);
});
test('HTTPS pins numeric address, original Host and TLS certificate name, no pool or lookup',async t=>{
  const h=mockRequest(t,https);const names=[];
  t.mock.method(tls,'checkServerIdentity',(name)=>{names.push(name);return undefined});
  const transport=createSecureHttpTransport(publicPolicy,async name=>{assert.equal(name,'example.com');return [publicV6,publicV4]});
  const response=await transport('https://example.com:8443/products?q=2',init({method:'POST',headers:{'x-demo':'test'},body:'{"a":1}'}));
  assert.deepEqual(await response.json(),{ok:true});const {options,data}=h.calls[0];
  assert.equal(options.hostname,publicV4.address);assert.equal(options.family,4);assert.equal(options.port,'8443');
  assert.equal(options.path,'/products?q=2');assert.equal(options.headers.host,'example.com:8443');assert.equal(options.headers['x-demo'],'test');
  assert.equal(options.servername,'example.com');assert.equal(options.rejectUnauthorized,true);assert.equal(options.agent,false);
  options.checkServerIdentity('8.8.8.8',{});assert.deepEqual(names,['example.com']);
  options.lookup('example.com',{},error=>assert.ok(error instanceof OutboundPolicyError));
  assert.equal(options.headers['content-length'],'7');assert.equal(data,'{"a":1}');
});
test('IPv6 literal avoids DNS and retains bracketed Host; IP certificate identity remains original',async t=>{
  const h=mockRequest(t,https);const names=[];
  t.mock.method(tls,'checkServerIdentity',(name)=>{names.push(name);return undefined});
  const transport=createSecureHttpTransport(publicPolicy,async()=>assert.fail('unexpected DNS'));
  await (await transport('https://[2606:4700:4700::1111]/',init())).text();
  const o=h.calls[0].options;assert.equal(o.hostname,publicV6.address);assert.equal(o.family,6);assert.equal(o.headers.host,'[2606:4700:4700::1111]');assert.equal(o.servername,'');
  o.checkServerIdentity('other',{});assert.deepEqual(names,[publicV6.address]);
});
test('local exception is exact and never calls DNS',async t=>{
  const h=mockRequest(t,http);
  const transport=createSecureHttpTransport(localPolicy,async()=>assert.fail('unexpected DNS'));
  await (await transport('http://127.0.0.1:4100/success',init())).text();
  assert.equal(h.calls[0].options.hostname,'127.0.0.1');assert.equal(h.calls[0].options.port,'4100');
  await assert.rejects(transport('http://127.0.0.1:4101/',init()),OutboundPolicyError);assert.equal(h.calls.length,1);
});
test('each attempt resolves again; later forbidden result cannot connect',async t=>{
  const h=mockRequest(t,https);let count=0;
  const transport=createSecureHttpTransport(publicPolicy,async()=>++count===1?[publicV4]:[{address:'127.0.0.1',family:4}]);
  await (await transport('https://example.com/',init())).text();
  await assert.rejects(transport('https://example.com/',init()),OutboundPolicyError);
  assert.equal(count,2);assert.equal(h.calls.length,1);
});
test('abort during DNS prevents connection even after late resolution',async t=>{
  const h=mockRequest(t,https);const controller=new AbortController();let finish;
  const transport=createSecureHttpTransport(publicPolicy,()=>new Promise(resolve=>{finish=resolve}));
  const pending=transport('https://example.com/',init({signal:controller.signal}));
  await Promise.resolve();controller.abort();await assert.rejects(pending,{name:'AbortError'});
  finish([publicV4]);await new Promise(resolve=>setImmediate(resolve));assert.equal(h.calls.length,0);
});
test('redirect rejected without contacting target',async t=>{
  const h=mockRequest(t,https,{status:302,headers:['Location','http://127.0.0.1:4100/']});
  await assert.rejects(createSecureHttpTransport(publicPolicy,async()=>[publicV4])('https://example.com/',init()),OutboundPolicyError);
  assert.equal(h.calls.length,1);
});
test('routing headers and unsupported method or redirect mode cannot override policy',async t=>{
  const h=mockRequest(t,https);const transport=createSecureHttpTransport(publicPolicy,async()=>[publicV4]);
  for(const extra of [{headers:{Host:'other.com'}},{headers:{'Transfer-Encoding':'chunked'}},{redirect:'follow'},{method:'CONNECT'}])
    await assert.rejects(transport('https://example.com/',init(extra)),OutboundPolicyError);
  assert.equal(h.calls.length,0);
});
test('HTTP status, headers and gzip response remain consumable through Response',async t=>{
  mockRequest(t,http,{status:503,headers:['Content-Type','application/json','Retry-After','2','Content-Encoding','gzip'],body:gzipSync('{"retry":true}')});
  const response=await createSecureHttpTransport(publicPolicy,async()=>[publicV4])('http://example.com/',init());
  assert.equal(response.ok,false);assert.equal(response.status,503);assert.equal(response.headers.get('retry-after'),'2');assert.deepEqual(await response.json(),{retry:true});
});
test('bodyless response has null body and empty text',async t=>{
  mockRequest(t,http,{status:204,headers:[],body:Buffer.alloc(0)});
  const response=await createSecureHttpTransport(publicPolicy,async()=>[publicV4])('http://example.com/',init());
  assert.equal(response.body,null);assert.equal(await response.text(),'');
});
