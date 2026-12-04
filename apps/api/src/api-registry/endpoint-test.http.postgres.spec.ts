import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@nexus/database';
import { importCredentialMasterKey } from '@nexus/execution-engine/credential-encryption';
import { prepareCredentialInsert } from '@nexus/execution-engine/credential-persistence';
import request from 'supertest';
import { ApiRegistryModule } from './api-registry.module';
import { IdentityModule } from '../identity/identity.module';
import { PrismaService } from '../prisma/prisma.service';
import { configureHttpApplication } from '../configure-http-application';

const url = process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const origin = 'http://localhost:3000';
const browser = { Origin: origin, 'X-Nexus-Session': '1' };
const baseUrl = 'http://127.0.0.1:4100';
const password = 'Synthetic-endpoint-integration-2026!';
const secret = 'synthetic-endpoint-' + randomUUID();

suite('Standalone endpoint tests — real Nest HTTP, PostgreSQL and local upstream', () => {
  let db: PrismaClient;
  let app: INestApplication;
  let upstream: Server;
  let verified = false;
  const suffix = randomUUID();
  const owner = {name:'Endpoint fixture owner',email:`endpoint-http-owner-${suffix}@example.test`,password,workspaceName:`endpoint-http-owner-${suffix}`};
  const other = {name:'Endpoint fixture other',email:`endpoint-http-other-${suffix}@example.test`,password,workspaceName:`endpoint-http-other-${suffix}`};
  const memberEmail = `endpoint-http-member-${suffix}@example.test`;
  const workspaces = [owner.workspaceName, other.workspaceName];
  const emails = [owner.email, other.email, memberEmail];
  const env = {NODE_ENV:'test',NEXUS_WEB_ORIGIN:origin,NEXUS_ALLOW_LOCAL_TEST_HTTP:'true',NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP:'true',NEXUS_CREDENTIAL_MASTER_KEY:randomBytes(32).toString('base64')};
  const previous = new Map<string,string|undefined>();
  let ownerCookie: string;
  let otherCookie: string;
  let memberCookie: string;
  let apiId: string;
  let publicId: string;
  let echoId: string;
  let mutationId: string;
  let blockedApiId: string;
  let blockedId: string;
  let credentialId: string;
  let otherCredentialId: string;
  let workspaceId: string;
  let historyBefore: number[];
  const hits: {method:string|undefined;path:string|undefined;authenticated:boolean;body:string}[] = [];
  const server = () => request(app.getHttpServer());
  const route = (id: string, api = apiId) => `/apis/${api}/endpoints/${id}`;
  const auth = (cookie = ownerCookie) => ({...browser,Cookie:cookie});
  const send = (id:string, data:object = {}, cookie = ownerCookie, api = apiId) => server().post(`${route(id,api)}/test`).set(auth(cookie)).send(data);
  const historyCounts = async () => Promise.all([
    db.workflow.count(),db.workflowVersion.count(),db.workflowExecution.count(),db.workflowExecutionStep.count(),
  ]);
  async function login(email:string) {
    const res = await server().post('/auth/session').set(browser).send({email,password}).expect(204);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';',1)[0];
  }

  beforeAll(async () => {
    const target = new URL(url!);
    if (target.protocol !== 'postgresql:' || target.hostname !== '127.0.0.1' || target.port !== '55432' ||
        target.pathname !== '/nexus_analytics_test' || target.username !== 'nexus_test' || target.search !== '?schema=public' || target.hash) {
      throw new Error('Use only the dedicated PostgreSQL integration database on port 55432.');
    }
    db = new PrismaClient({adapter:new PrismaPg({connectionString:url!})});
    await db.$connect();
    const actual = await db.$queryRaw<Array<{name:string}>>`SELECT current_database() AS name`;
    if (actual[0]?.name !== 'nexus_analytics_test') throw new Error('Unexpected test database.');
    verified = true;
    for (const [key,value] of Object.entries(env)) { previous.set(key,process.env[key]); process.env[key]=value; }
    upstream = createServer((req,res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data',chunk => {body += chunk;});
      req.on('end',() => {
        const authenticated = req.headers.authorization === `Bearer ${secret}`;
        hits.push({method:req.method,path:req.url,authenticated,body});
        res.setHeader('Content-Type','application/json');
        if (req.url === '/echo') {
          if (authenticated) res.setHeader('X-Synthetic-Echo',secret);
          res.end(JSON.stringify({echo:req.headers.authorization ?? null}));
        }
        else if (req.url === '/mutation') {res.statusCode=503;res.end(JSON.stringify({received:true}));}
        else res.end(JSON.stringify({path:req.url,method:req.method}));
      });
    });
    await new Promise<void>((resolve,reject) => {upstream.once('error',reject);upstream.listen(4100,'127.0.0.1',resolve);});
    const module = await Test.createTestingModule({imports:[ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:true}),IdentityModule,ApiRegistryModule]})
      .overrideProvider(ConfigService).useValue({getOrThrow:()=> 'synthetic-endpoint-integration-jwt-key-2026'})
      .overrideProvider(PrismaService).useValue(db).compile();
    app = module.createNestApplication({logger:false});
    configureHttpApplication(app); await app.init();
    const a = await server().post('/auth/register').send(owner).expect(201);
    await server().post('/auth/register').send(other).expect(201);
    workspaceId = a.body.workspace.id;
    const ownerId = a.body.user.id as string;
    const ownerRow = await db.user.findUniqueOrThrow({where:{id:ownerId}});
    const member = await db.user.create({data:{name:'Synthetic member',email:memberEmail,passwordHash:ownerRow.passwordHash}});
    await db.workspaceMember.create({data:{userId:member.id,workspaceId,role:'MEMBER'}});
    ownerCookie = await login(owner.email); otherCookie=await login(other.email); memberCookie=await login(memberEmail);
    const api = await db.api.create({data:{name:'Local integration API',baseUrl,workspaceId,createdById:ownerId}});
    apiId=api.id;
    const wrongApi = await db.api.create({data:{name:'Different API same origin',baseUrl,workspaceId,createdById:ownerId}});
    const blockedApi = await db.api.create({data:{name:'Blocked private API',baseUrl:'http://127.0.0.2:4100',workspaceId,createdById:ownerId}});
    blockedApiId=blockedApi.id;
    publicId=(await db.apiEndpoint.create({data:{apiId,name:'Public',method:'GET',path:'/products/:id',requestConfig:{pathParameters:{id:'7'}}}})).id;
    echoId=(await db.apiEndpoint.create({data:{apiId,name:'Echo',method:'GET',path:'/echo'}})).id;
    mutationId=(await db.apiEndpoint.create({data:{apiId,name:'Mutation',method:'POST',path:'/mutation'}})).id;
    blockedId=(await db.apiEndpoint.create({data:{apiId:blockedApiId,name:'Private',method:'GET',path:'/blocked'}})).id;
    const key=await importCredentialMasterKey(env.NEXUS_CREDENTIAL_MASTER_KEY);
    for (const targetApi of [api,wrongApi]) {
      const insert=await prepareCredentialInsert(key,workspaceId,targetApi,{name:'Synthetic credential',apiId:targetApi.id,secret:{kind:'bearerToken',token:secret}},true);
      const row=await db.credential.create({data:{...insert,encryptedSecret:insert.encryptedSecret as Prisma.InputJsonValue}});
      if (targetApi.id===apiId) credentialId=row.id; else otherCredentialId=row.id;
    }
    historyBefore=await historyCounts();
  },30000);

  afterAll(async () => {
    try {await app?.close();} finally {
      try {
        if (upstream?.listening) await new Promise<void>((resolve,reject)=>{upstream.close(error=>error?reject(error):resolve());upstream.closeAllConnections();});
      } finally {
        try {
          if(verified) await db.$transaction(async tx=>{
            await tx.workspace.deleteMany({where:{name:{in:workspaces}}});
            await tx.user.deleteMany({where:{email:{in:emails}}});
          });
        } finally {
          try {await db?.$disconnect();} finally {for(const [key,value] of previous){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
        }
      }
    }
  },30000);

  test('saved defaults, temporary override and explicit PATCH/clear are separate operations',async()=>{
    const count=hits.length;
    const before=await db.apiEndpoint.findUniqueOrThrow({where:{id:publicId}});
    const saved=await send(publicId).expect(200);
    expect(saved.body).toMatchObject({outcome:'HTTP_RESPONSE',status:200,bodyKind:'json',truncated:false});
    expect(saved.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(saved.body.body)).toEqual({path:'/products/7',method:'GET'});
    const temp=await send(publicId,{requestConfig:{pathParameters:{id:'8'}}}).expect(200);
    expect(JSON.parse(temp.body.body)).toEqual({path:'/products/8',method:'GET'});
    expect(await db.apiEndpoint.findUniqueOrThrow({where:{id:publicId}})).toEqual(before);
    await server().patch(route(publicId)).set(auth()).send({requestConfig:{pathParameters:{id:'9'}}}).expect(200);
    expect(hits.length).toBe(count+2);
    const after=await send(publicId).expect(200);
    expect(JSON.parse(after.body.body).path).toBe('/products/9');
    await server().patch(route(publicId)).set(auth()).send({requestConfig:null}).expect(200);
    expect((await db.apiEndpoint.findUniqueOrThrow({where:{id:publicId}})).requestConfig).toBeNull();
    await send(publicId).expect(400);
    expect(hits.length).toBe(count+3);
  });

  test('authentication, cookie CSRF and cross-workspace checks prevent upstream traffic',async()=>{
    const count=hits.length;
    await server().post(`${route(echoId)}/test`).send({}).expect(401);
    await server().post(`${route(echoId)}/test`).set('Cookie',ownerCookie).set('Origin',origin).send({}).expect(403);
    await server().post(`${route(echoId)}/test`).set('Cookie',ownerCookie).set('Origin','https://foreign.example.test').set('X-Nexus-Session','1').send({}).expect(403);
    await send(echoId,{},otherCookie).expect(404);
    expect(hits.length).toBe(count);
  });

  test('DTO rejects URL, method, inline secret and invalid configuration without upstream traffic',async()=>{
    const count=hits.length;
    for(const data of [{url:'http://127.0.0.1:4100/other'},{method:'POST'},{secret:'synthetic-inline-secret'},{requestConfig:null},{credentialId:null},{confirmMutation:'true'}]){
      await send(echoId,data).expect(400);
    }
    expect(hits.length).toBe(count);
  });

  test('OWNER sends bound encrypted credential exactly once; echoed body and headers are omitted',async()=>{
    const count=hits.length;
    const res=await send(echoId,{credentialId}).expect(200);
    expect(res.body).toMatchObject({outcome:'HTTP_RESPONSE',status:200,bodyKind:'omitted',body:null,truncated:false});
    expect(Object.keys(res.body).sort()).toEqual(['body','bodyKind','durationMs','outcome','status','truncated']);
    expect(res.text.includes(secret)).toBe(false);
    expect(res.headers['x-synthetic-echo']).toBeUndefined();
    expect(hits.length).toBe(count+1);
    expect(hits[count]).toMatchObject({authenticated:true,path:'/echo',method:'GET'});
  });

  test('MEMBER can test public requests but not credentials; another API credential is denied',async()=>{
    const count=hits.length;
    await send(echoId,{credentialId},memberCookie).expect(403);
    await send(echoId,{credentialId:otherCredentialId}).expect(404);
    expect(hits.length).toBe(count);
    const res=await send(echoId,{},memberCookie).expect(200);
    expect(JSON.parse(res.body.body)).toEqual({echo:null});
    expect(hits.length).toBe(count+1);expect(hits[count]?.authenticated).toBe(false);
  });

  test('mutation requires explicit confirmation; remote 503 is reported once without retry',async()=>{
    const count=hits.length;
    await send(mutationId,{requestConfig:{body:{synthetic:true}}}).expect(400);
    expect(hits.length).toBe(count);
    const result=await send(mutationId,{confirmMutation:true,requestConfig:{body:{synthetic:true}}}).expect(200);
    expect(result.body).toMatchObject({outcome:'HTTP_RESPONSE',status:503,bodyKind:'json'});
    expect(hits.length).toBe(count+1);
    expect(hits[count]).toMatchObject({method:'POST',path:'/mutation',body:'{"synthetic":true}'});
  });

  test('private destination outside exact exception is blocked; no workflow history was written',async()=>{
    const count=hits.length;
    const res=await send(blockedId,{},ownerCookie,blockedApiId).expect(200);
    expect(res.body).toMatchObject({outcome:'BLOCKED',status:null,body:null,bodyKind:'empty'});
    expect(hits.length).toBe(count);
    expect(await historyCounts()).toEqual(historyBefore);
    expect(await db.workflowExecution.count({where:{workspaceId}})).toBe(0);
  });
});
