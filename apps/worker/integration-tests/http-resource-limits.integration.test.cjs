'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {gzipSync,brotliCompressSync}=require('node:zlib');
const {createSecureHttpTransport,MAX_ENCODED_RESPONSE_BYTES:wire,MAX_DECODED_RESPONSE_BYTES:decoded}=require('../dist/secure-http-transport.js');
const {readOutboundPolicy}=require('../dist/outbound-network-policy.js');
const transport=createSecureHttpTransport(readOutboundPolicy('test','true'));
const base='http://127.0.0.1:4100';
const get=path=>transport(base+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(5000)});
let server;
before(async()=>{
 server=createServer((req,res)=>{
  res.on('error',()=>{});
  switch(req.url){
   case '/exact': res.end(Buffer.alloc(wire,97)); break;
   case '/over': res.writeHead(200,{'Content-Type':'text/plain'});res.write(Buffer.alloc(wire,97));res.end('a');break;
   case '/gzip-exact': res.writeHead(200,{'Content-Encoding':'gzip'});res.end(gzipSync(Buffer.alloc(decoded,97)));break;
   case '/gzip-over': res.writeHead(200,{'Content-Encoding':'gzip'});res.end(gzipSync(Buffer.alloc(decoded+1,97)));break;
   case '/br-over': res.writeHead(200,{'Content-Encoding':'br'});res.end(brotliCompressSync(Buffer.alloc(decoded+1,97)));break;
   case '/json': res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}');break;
   default: res.writeHead(404);res.end();
  }
 });
 server.listen(4100,'127.0.0.1');await once(server,'listening');
});
after(async()=>{if(server?.listening){server.closeAllConnections();await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));}});
test('identity response at encoded limit is readable',async()=>{assert.equal((await (await get('/exact')).arrayBuffer()).byteLength,wire);});
test('chunked identity response one byte above encoded limit fails',async()=>{await assert.rejects(async()=> (await get('/over')).text(),/encoded byte limit/);});
test('gzip at decoded limit remains readable',async()=>{assert.equal((await (await get('/gzip-exact')).arrayBuffer()).byteLength,decoded);});
test('gzip and Brotli expansion above decoded limit fail',async()=>{for(const path of ['/gzip-over','/br-over']) await assert.rejects(async()=> (await get(path)).text(),/decoded byte limit/);});
test('subsequent normal request remains usable after overflow',async()=>{assert.deepEqual(await (await get('/json')).json(),{ok:true});});
