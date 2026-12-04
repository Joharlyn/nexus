const test = require('node:test');
const assert = require('node:assert/strict');
const { validateRegistration, buildRegistrationPayload, registerAccount, registrationMessage } = require('../src/components/registration-client.ts');
const valid = () => ({ name: ' QA User ', email: ' QA@Example.com ', workspaceName: ' QA Workspace ', password: ' 123456 ', confirmPassword: ' 123456 ' });
const base = 'http://localhost:3001';
test('registration projects exactly four normalized fields without trimming password', () => {
 const draft=valid(); assert.deepEqual(buildRegistrationPayload({...draft,role:'OWNER',workspaceId:'forged'}),{name:'QA User',email:'qa@example.com',workspaceName:'QA Workspace',password:' 123456 '}); assert.equal(draft.name,' QA User ');
});
test('names reject blank or short trimmed values and enforce character bounds', () => {
 for(const value of ['  ',' a ','a'.repeat(101)]){assert.ok(validateRegistration({...valid(),name:value}).name);assert.ok(validateRegistration({...valid(),workspaceName:value}).workspaceName);}
 assert.deepEqual(validateRegistration({...valid(),name:'😀😀',workspaceName:'a'.repeat(100)}),{});
});
test('email rejects missing or malformed input', () => {for(const email of ['','a@','a b@example.com','a@@example.com','a@example','a'.repeat(255)+'@x.com'])assert.ok(validateRegistration({...valid(),email}).email);});
test('password counts code points and UTF-8 bytes without normalization', () => {
 for(const password of ['😀'.repeat(7),'a'.repeat(73),'😀'.repeat(19)])assert.ok(validateRegistration({...valid(),password,confirmPassword:password}).password);
 for(const password of ['😀'.repeat(8),'a'.repeat(72),'😀'.repeat(18),' 123456 '])assert.deepEqual(validateRegistration({...valid(),password,confirmPassword:password}),{});
});
test('mismatched confirmation fails without echoing password', () => {const draft={...valid(),confirmPassword:'synthetic-mismatch'};assert.ok(validateRegistration(draft).confirmPassword);assert.throws(()=>buildRegistrationPayload(draft),{message:'Invalid registration form.'});});
test('invalid forms and missing base or preaborted signals make no request', async () => {
 let calls=0;const request=async()=>{calls++;return{status:201}};const controller=new AbortController();controller.abort();assert.equal(await registerAccount({...valid(),password:'short'},base,request),'invalid');assert.equal(await registerAccount(valid(),undefined,request),'unconfirmed');assert.equal(await registerAccount(valid(),base,request,controller.signal),'unconfirmed');assert.equal(calls,0);
});
test('201 creates account with one POST and never parses response or starts a session', async () => {
 const calls=[];const signal=new AbortController().signal;const result=await registerAccount(valid(),base+'/',async(...args)=>{calls.push(args);return{status:201,json(){throw Error('must not read')}}},signal);assert.equal(result,'created');assert.equal(calls.length,1);const [url,opts]=calls[0];assert.equal(url,base+'/auth/register');assert.equal(opts.method,'POST');assert.equal(opts.headers['Content-Type'],'application/json');assert.equal(opts.signal,signal);assert.deepEqual(JSON.parse(opts.body),buildRegistrationPayload(valid()));
});
test('status mapping is conservative and ignores untrusted bodies', async () => {
 for(const [status,expected] of [[400,'invalid'],[413,'invalid'],[415,'invalid'],[409,'conflict'],[429,'limited'],[401,'denied'],[403,'denied'],[200,'unconfirmed'],[204,'unconfirmed'],[503,'unconfirmed'],[500,'unconfirmed']]){let calls=0;assert.equal(await registerAccount(valid(),base,async()=>{calls++;return{status,json(){throw Error('synthetic secret')}}}),expected);assert.equal(calls,1);}
});
test('network failure is not retried and does not disclose the exception', async () => {let calls=0;const result=await registerAccount(valid(),base,async()=>{calls++;throw Error('synthetic secret')});assert.equal(result,'unconfirmed');assert.equal(calls,1);assert.match(registrationMessage(result),/Try signing in/);assert.doesNotMatch(registrationMessage(result),/synthetic/);});
test('conflict and throttling provide fixed recovery messages', () => {assert.match(registrationMessage('conflict'),/signing in/);assert.match(registrationMessage('limited'),/later/);assert.match(registrationMessage('invalid'),/requirements/);});
