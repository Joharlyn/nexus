import { createServer } from 'node:http';
import { createSecureHttpTransport, readOutboundPolicy, OutboundPolicyError } from '@nexus/secure-http';
import type { HttpTransport } from '@nexus/execution-engine';
import { EndpointTestAdmission, executeEndpointTest, prepareEndpointTest, MAX_ENDPOINT_PREVIEW_BYTES } from './endpoint-test-runner';

const prepare = (config: unknown = undefined) => prepareEndpointTest('https://example.com', 'GET', '/products/:id', config ?? {pathParameters:{id:'7'}});

describe('Standalone endpoint test runner', () => {
  test('resolves registered URL, encodes parameters and preserves JSON body', () => {
    const result = prepareEndpointTest('https://example.com/base','POST','/products/:id',{
      pathParameters:{id:'a/b'},queryParameters:[{key:'q',value:'a&b',enabled:true}],body:null,timeoutMs:30000,
    });
    expect(result.url).toBe('https://example.com/base/products/a%2Fb?q=a%26b');
    expect(result.method).toBe('POST');
    expect(result.options.body).toBe('null');
    expect(result.options.headers.get('content-type')).toBe('application/json');
    expect(() => prepare({})).toThrow();
  });

  test('rejects workflow features, authentication headers and destination overrides', () => {
    for (const config of [{retryPolicy:{}},{dynamicReferences:false},{credentialReference:{id:'secret'}},{url:'https://example.net'},{headers:[{key:'Authorization',value:'secret'}]}]) {
      expect(() => prepare(config)).toThrow();
    }
  });

  test('one attempt even for remote 503; only projected metadata and inert preview', async () => {
    const transport = jest.fn(async (_url: string, _init: RequestInit) => new Response('{"error":"remote"}',{
      status:503,statusText:'internal reason',headers:{'content-type':'application/json','set-cookie':'synthetic-secret'},
    }));
    const result = await executeEndpointTest(prepare(),transport);
    expect(result).toEqual({outcome:'HTTP_RESPONSE',status:503,durationMs:expect.any(Number),bodyKind:'json',body:'{"error":"remote"}',truncated:false});
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]![1]).toMatchObject({method:'GET',redirect:'error',signal:expect.any(AbortSignal)});
    expect(JSON.stringify(result)).not.toContain('synthetic-secret');
  });

  test('limits UTF-8 preview without splitting a multibyte character or parsing JSON', async () => {
    const text = 'x'.repeat(MAX_ENDPOINT_PREVIEW_BYTES-1)+'😀tail';
    const result = await executeEndpointTest(prepare(),async () => new Response(text,{headers:{'content-type':'application/json'}}));
    expect(result).toMatchObject({outcome:'HTTP_RESPONSE',bodyKind:'json',truncated:true,body:'x'.repeat(MAX_ENDPOINT_PREVIEW_BYTES-1)});
  });

  test('omits binary responses and distinguishes empty responses', async () => {
    const binary = await executeEndpointTest(prepare(),async () => new Response(new Uint8Array([1,2]),{headers:{'content-type':'application/octet-stream'}}));
    expect(binary).toMatchObject({outcome:'HTTP_RESPONSE',status:200,bodyKind:'omitted',body:null,truncated:false});
    const empty = await executeEndpointTest(prepare(),async () => new Response(null,{status:204}));
    expect(empty).toMatchObject({outcome:'HTTP_RESPONSE',status:204,bodyKind:'empty',body:null,truncated:false});
  });

  test('returns fixed failure outcomes without raw exceptions or response metadata', async () => {
    const blocked = await executeEndpointTest(prepare(),async () => {throw new OutboundPolicyError();});
    const failed = await executeEndpointTest(prepare(),async () => {throw new Error('synthetic-secret',{cause:new Error('internal path')});});
    expect(blocked).toEqual({outcome:'BLOCKED',status:null,durationMs:expect.any(Number),bodyKind:'empty',body:null,truncated:false});
    expect(failed).toEqual({...blocked,outcome:'TRANSPORT_ERROR',durationMs:expect.any(Number)});
  });

  test('timeout remains active during body consumption', async () => {
    const transport: HttpTransport = async (_url,init) => new Response(new ReadableStream({start(controller){
      init.signal!.addEventListener('abort',() => controller.error(new Error('synthetic-secret')),{once:true});
    }}),{headers:{'content-type':'text/plain'}});
    const result = await executeEndpointTest(prepare({pathParameters:{id:'7'},timeoutMs:1000}),transport);
    expect(result).toMatchObject({outcome:'TIMEOUT',status:null,body:null});
  },5000);

  test('admission caps user, workspace and global concurrency and releases idempotently', () => {
    const admission = new EndpointTestAdmission();
    const users = Array.from({length:8},(_,i)=>admission.acquire(String(i))!);
    expect(users.every(Boolean)).toBe(true);
    expect(admission.acquire('0')).toBeUndefined();
    expect(admission.acquire('9')).toBeUndefined();
    users[0]!();
    const next = admission.acquire('0');
    expect(next).toBeDefined();
    users[0]!();
    expect(admission.acquire('0')).toBeUndefined();
    const first = admission.acquireWorkspace('a')!, second = admission.acquireWorkspace('a')!;
    expect(admission.acquireWorkspace('a')).toBeUndefined();
    first();
    expect(admission.acquireWorkspace('a')).toBeDefined();
    second(); next!();
  });

  test('real local transport denies default loopback, sends exactly one opt-in request and blocks redirect', async () => {
    let requests = 0;
    const server = createServer((req,res) => {
      requests++;
      if (req.url === '/redirect') {res.writeHead(302,{location:'/target'}).end();return;}
      res.writeHead(503,{'content-type':'application/json'}).end('{"test":true}');
    });
    await new Promise<void>((resolve,reject) => {server.once('error',reject);server.listen(4100,'127.0.0.1',resolve);});
    try {
      const request = prepareEndpointTest('http://127.0.0.1:4100','GET','/test',undefined);
      const denied = await executeEndpointTest(request,createSecureHttpTransport(readOutboundPolicy('test',undefined)));
      expect(denied.outcome).toBe('BLOCKED');
      expect(requests).toBe(0);
      const transport = createSecureHttpTransport(readOutboundPolicy('test','true'));
      expect(await executeEndpointTest(request,transport)).toMatchObject({outcome:'HTTP_RESPONSE',status:503,body:'{"test":true}'});
      expect(requests).toBe(1);
      const redirect = prepareEndpointTest('http://127.0.0.1:4100','GET','/redirect',undefined);
      expect((await executeEndpointTest(redirect,transport)).outcome).toBe('BLOCKED');
      expect(requests).toBe(2);
    } finally { await new Promise<void>(resolve => server.close(()=>resolve())); }
  });
});

describe('Credentialed endpoint response boundary', () => {
  const credential = {kind:'bearerToken',token:'synthetic-secret-123'} as const;
  test('injects an authorized header on a copy; preserves a safe JSON response and one attempt', async () => {
    const request = prepare();
    const transport = jest.fn(async (_url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer synthetic-secret-123');
      return new Response('{ "ok": true }',{headers:{'content-type':'application/json','set-cookie':'synthetic-secret-123'}});
    });
    expect(await executeEndpointTest(request,transport,credential)).toMatchObject({outcome:'HTTP_RESPONSE',bodyKind:'json',body:'{"ok":true}'});
    expect(request.options.headers.has('authorization')).toBe(false);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  test('omits echoed raw, percent-encoded, Base64 and JSON-escaped known values', async () => {
    for (const [body,mime] of [
      [credential.token,'text/plain'],[btoa(credential.token),'text/plain'],
      ['{"value":"\\u0073ynthetic-secret-123"}','application/json'],
      ['{"\\u0073ynthetic-secret-123":true}','application/json'],
      ['{"value":"'+credential.token+'"}','application/json'],
    ]) {
      const result = await executeEndpointTest(prepare(),async()=>new Response(body,{headers:{'content-type':mime}}),credential);
      expect(result).toMatchObject({outcome:'HTTP_RESPONSE',bodyKind:'omitted',body:null,truncated:false});
    }
    const apiKey = {kind:'apiKey',headerName:'x-api-key',value:'value +/='} as const;
    const encoded = encodeURIComponent(apiKey.value).replace(/%[0-9A-F]{2}/g,m=>m.toLowerCase());
    expect(await executeEndpointTest(prepare(),async()=>new Response(encoded,{headers:{'content-type':'text/plain'}}),apiKey)).toMatchObject({bodyKind:'omitted',body:null});
  });
  test('filters before truncation and omits secrets straddling the preview boundary', async () => {
    const body = 'x'.repeat(MAX_ENDPOINT_PREVIEW_BYTES-3)+credential.token;
    const result = await executeEndpointTest(prepare(),async()=>new Response(body,{headers:{'content-type':'text/plain'}}),credential);
    expect(result).toMatchObject({bodyKind:'omitted',body:null,truncated:false});
  });
  test('omits malformed JSON, invalid UTF-8 and over-depth credentialed JSON', async () => {
    for (const body of ['{"invalid":', '['.repeat(65)+'0'+']'.repeat(65),new Uint8Array([0xff])]) {
      const result = await executeEndpointTest(prepare(),async()=>new Response(body,{headers:{'content-type':'application/json'}}),credential);
      expect(result).toMatchObject({outcome:'HTTP_RESPONSE',bodyKind:'omitted',body:null});
    }
  });
  test('Basic authentication filters decoded and encoded pair, and errors retain no raw message', async () => {
    const basic = {kind:'basicAuth',username:'sample-user',password:'sample-pass'} as const;
    const result = await executeEndpointTest(prepare(),async(_url,init)=>{
      const header = new Headers(init.headers).get('authorization');
      expect(header).toBe('Basic '+btoa('sample-user:sample-pass'));
      return new Response(header,{status:401,headers:{'content-type':'text/plain'}});
    },basic);
    expect(result).toMatchObject({outcome:'HTTP_RESPONSE',status:401,bodyKind:'omitted',body:null});
    expect(await executeEndpointTest(prepare(),async()=>{throw new Error(basic.password);},basic)).toMatchObject({outcome:'TRANSPORT_ERROR',body:null});
  });
});
