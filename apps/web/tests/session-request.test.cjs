const test = require('node:test');
const assert = require('node:assert/strict');
const { sessionFetch, clearLegacySession, createBrowserSession, endBrowserSession, SignInRateLimitError } = require('../src/components/session-request.ts');
const base = 'http://localhost:3001';
const capture = () => { const calls=[]; return { calls, request: async (...args) => { calls.push(args); return new Response(null, {status:204}); } }; };
test('session requests enforce browser cookie, CSRF header, no-store and no redirects', async()=>{
 const {calls,request}=capture(); const signal=new AbortController().signal;
 await sessionFetch(base+'/auth/me',{headers:{'X-Nexus-Session':'bad'},credentials:'omit',cache:'force-cache',redirect:'follow',signal},request,base);
 const [url,opts]=calls[0]; assert.equal(url,base+'/auth/me'); assert.equal(opts.credentials,'include'); assert.equal(opts.headers.get('x-nexus-session'),'1'); assert.equal(opts.cache,'no-store'); assert.equal(opts.redirect,'error'); assert.equal(opts.signal,signal);
});
test('mutation method, content type and body are preserved',async()=>{
 const {calls,request}=capture(); await sessionFetch(base+'/workflows',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'},request,base);
 assert.equal(calls[0][1].method,'POST'); assert.equal(calls[0][1].body,'{}'); assert.equal(calls[0][1].headers.get('content-type'),'application/json');
});
test('explicit bearer and cookie headers are rejected before fetch',async()=>{
 const {calls,request}=capture(); for(const headers of [{authorization:'Bearer dummy'},{Cookie:'dummy'}]) await assert.rejects(sessionFetch(base+'/auth/me',{headers},request,base),/authentication headers/); assert.equal(calls.length,0);
});
test('rejects unconfigured and cross-origin or ambiguous destinations',async()=>{
 const {calls,request}=capture(); for(const url of ['https://example.com/auth/me','http://localhost:3002/auth/me','http://a@localhost:3001/auth/me',base+'/auth/me#x']) await assert.rejects(sessionFetch(url,{},request,base)); await assert.rejects(sessionFetch(base+'/auth/me',{},request,'')); assert.equal(calls.length,0);
});
test('HTTPS and configured API path prefix are enforced',async()=>{
 const {calls,request}=capture(); await sessionFetch('https://api.example.test/v1/auth/me',{},request,'https://api.example.test/v1'); await assert.rejects(sessionFetch('https://api.example.test/other',{},request,'https://api.example.test/v1')); await assert.rejects(sessionFetch('http://api.example.test/auth/me',{},request,'http://api.example.test')); assert.equal(calls.length,1);
});
test('legacy cleanup only removes the obsolete key and tolerates unavailable storage',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'); const removed=[];
 try { Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{removeItem:key=>removed.push(key),getItem:()=>{throw Error('must not read');}}}); clearLegacySession(); assert.deepEqual(removed,['nexus_access_token']); Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('blocked');}}); assert.doesNotThrow(clearLegacySession); } finally { if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage; }
});
test('sign in and logout require 204 and never read a token response',async()=>{
 const prev=process.env.NEXT_PUBLIC_API_URL, previousFetch=globalThis.fetch; const calls=[];
 try { process.env.NEXT_PUBLIC_API_URL=base; globalThis.fetch=async (...args)=>{calls.push(args);return {status:204,json(){throw Error('must not parse token');}}}; await createBrowserSession('qa@example.test','fake-password'); await endBrowserSession(); assert.deepEqual(calls.map(c=>[c[0],c[1].method]),[[base+'/auth/session','POST'],[base+'/auth/session','DELETE']]); assert.equal(calls[1][1].credentials,'include'); globalThis.fetch=async()=>new Response(null,{status:200}); await assert.rejects(createBrowserSession('a','b')); await assert.rejects(endBrowserSession()); } finally {globalThis.fetch=previousFetch; if(prev===undefined)delete process.env.NEXT_PUBLIC_API_URL;else process.env.NEXT_PUBLIC_API_URL=prev;}
});

test('sign in distinguishes 429 without reading untrusted response contents',async()=>{
 const prev=process.env.NEXT_PUBLIC_API_URL, previousFetch=globalThis.fetch;
 try { process.env.NEXT_PUBLIC_API_URL=base; globalThis.fetch=async()=>({status:429,json(){throw Error('must not parse error');}}); await assert.rejects(createBrowserSession('a','b'),SignInRateLimitError); } finally {globalThis.fetch=previousFetch; if(prev===undefined)delete process.env.NEXT_PUBLIC_API_URL;else process.env.NEXT_PUBLIC_API_URL=prev;}
});
