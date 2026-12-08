'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const https=require('node:https');
const {once}=require('node:events');
const {gzipSync}=require('node:zlib');
const {createSecureHttpTransport,readOutboundPolicy}=require('@nexus/secure-http');
// Synthetic public test fixture. Never use its private key or trust its CA outside this test.
const {ca,cert,key}=require('./fixtures/synthetic-tls.cjs');
const init=()=>({method:'GET',redirect:'error',signal:AbortSignal.timeout(5000)});
const local=createSecureHttpTransport(readOutboundPolicy('test','true'));
const get=path=>local('http://127.0.0.1:4100'+path,init());
let httpServer,tlsServer,closed,tlsRequests=0;
const nativeRequest=https.request;
before(async()=>{
  httpServer=http.createServer((req,res)=>{
    res.on('error',()=>{});
    if(req.url==='/slow'){
      res.once('close',()=>closed?.());
      res.writeHead(200,{'Content-Type':'text/plain'});
      res.write('first');
      return;
    }
    if(req.url==='/gzip'){
      res.writeHead(200,{'Content-Encoding':'gzip'});
      res.end(gzipSync(Buffer.alloc(128*1024,97)));return;
    }
    res.end(Buffer.alloc(128*1024,97));
  });
  httpServer.listen(4100,'127.0.0.1');await once(httpServer,'listening');
  tlsServer=https.createServer({key,cert},(_req,res)=>{tlsRequests++;res.end('fixture-ok');});
  tlsServer.listen(0,'127.0.0.1');await once(tlsServer,'listening');
});
after(async()=>{
  for(const server of [httpServer,tlsServer]) if(server?.listening){server.closeAllConnections();await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));}
});
test('immediate body cancellation tolerates buffered identity and gzip data', {timeout:15000},async()=>{
  for(let i=0;i<3;i++) for(const path of ['/identity','/gzip']){
    const response=await get(path);
    assert.equal(response.status,200);
    await response.body.cancel();
    assert.equal(response.bodyUsed,true);
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal((await (await get('/gzip')).arrayBuffer()).byteLength,128*1024);
});
test('cancelling during pending read closes upstream and permits subsequent requests',{timeout:10000},async()=>{
  let timer;
  const upstreamClosed=new Promise(resolve=>{closed=resolve;});
  try{
    const response=await get('/slow');
    const reader=response.body.getReader();
    const first=await reader.read();assert.equal(first.done,false);
    const pending=reader.read();
    await new Promise(resolve=>setImmediate(resolve));
    await reader.cancel();assert.equal((await pending).done,true);
    await Promise.race([upstreamClosed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Upstream did not close')),3000);})]);
    assert.equal((await (await get('/identity')).arrayBuffer()).byteLength,128*1024);
  }finally{clearTimeout(timer);closed=undefined;}
});
// The test-only connector redirects a validated synthetic public address to the
// local TLS socket. All TLS options from Nexus, including identity verification,
// remain intact; only the destination socket and test trust roots are substituted.
function fixtureTransport(t,trust){
  const calls=[];
  t.mock.method(https,'request',(options,callback)=>{
    assert.equal(options.hostname,'8.8.8.8');assert.equal(options.family,4);
    assert.equal(options.rejectUnauthorized,true);assert.equal(options.agent,false);
    assert.equal(typeof options.checkServerIdentity,'function');
    assert.equal(options.servername,options.headers.host);
    calls.push(options.servername);
    return nativeRequest({...options,hostname:'127.0.0.1',port:tlsServer.address().port,ca:trust},callback);
  });
  return {calls,transport:createSecureHttpTransport(readOutboundPolicy('production',undefined),async()=>[{address:'8.8.8.8',family:4}])};
}
function hasCode(error,codes){for(let i=0;error&&i<8;i++,error=error.cause)if(codes.includes(error.code))return true;return false;}
test('real TLS handshake accepts trusted fixture with original matching hostname',async t=>{
  const {transport,calls}=fixtureTransport(t,ca);const start=tlsRequests;
  const response=await transport('https://nexus-fixture.example.com/',init());
  assert.equal(response.status,200);assert.equal(await response.text(),'fixture-ok');
  assert.deepEqual(calls,['nexus-fixture.example.com']);assert.equal(tlsRequests,start+1);
});
test('real TLS handshake rejects trusted certificate with mismatched original hostname',async t=>{
  const {transport,calls}=fixtureTransport(t,ca);const start=tlsRequests;
  await assert.rejects(transport('https://wrong.nexus-fixture.example.com/',init()),error=>hasCode(error,['ERR_TLS_CERT_ALTNAME_INVALID']));
  assert.deepEqual(calls,['wrong.nexus-fixture.example.com']);assert.equal(tlsRequests,start);
});
test('real TLS handshake rejects untrusted certificate even with matching hostname',async t=>{
  const {transport,calls}=fixtureTransport(t,[]);const start=tlsRequests;
  await assert.rejects(transport('https://nexus-fixture.example.com/',init()),error=>hasCode(error,['UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY']));
  assert.deepEqual(calls,['nexus-fixture.example.com']);assert.equal(tlsRequests,start);
});
