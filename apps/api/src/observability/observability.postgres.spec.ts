import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@nexus/database';
import type { Prisma } from '@nexus/database';
import request from 'supertest';
import { PrismaService } from '../prisma/prisma.service';
import { ObservabilityModule } from './observability.module';
import { ObservabilityService } from './observability.service';

// Explicit opt-in only. Never fall back to the application's DATABASE_URL.
const url = process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('Observability PostgreSQL integration (isolated database)', () => {
  let db: PrismaClient;
  let app: INestApplication;
  let service: ObservabilityService;
  let jwt: JwtService;
  const suffix = randomUUID();
  const owner = `owner-${suffix}`, member = `member-${suffix}`, other = `other-${suffix}`, orphan = `orphan-${suffix}`;
  const a = `a-${suffix}`, b = `b-${suffix}`;
  const now = new Date('2026-12-03T05:00:00.000Z');
  const auth = (sub: string) => `Bearer ${jwt.sign({sub,email:'fixture@example.test'})}`;
  beforeAll(async () => {
    if (!url || new URL(url).pathname !== '/nexus_analytics_test') throw new Error('Use the dedicated nexus_analytics_test database only.');
    db = new PrismaClient({adapter:new PrismaPg({connectionString:url})});
    await db.$connect();
    const identity = await db.$queryRaw<Array<{name:string}>>`SELECT current_database() AS name`;
    if (identity[0]?.name !== 'nexus_analytics_test') throw new Error('Unexpected test database.');
    await db.user.createMany({data:[owner,member,other,orphan].map(id=>({id,name:id,email:`${id}@example.test`,passwordHash:'fixture-not-a-password'}))});
    await db.workspace.createMany({data:[a,b].map(id=>({id,name:id,slug:id}))});
    await db.workspaceMember.createMany({data:[{userId:owner,workspaceId:a,role:'OWNER'},{userId:member,workspaceId:a,role:'MEMBER'},{userId:other,workspaceId:b,role:'OWNER'}]});
    await db.api.createMany({data:[{workspaceId:a,createdById:owner,name:'A',baseUrl:'https://a.example.test'},{workspaceId:b,createdById:other,name:'B',baseUrl:'https://b.example.test'}]});
    await db.workflow.create({data:{workspaceId:a,createdById:owner,name:'A workflow'}});
    const deleted = await db.workflow.create({data:{workspaceId:a,createdById:owner,name:'Deleted fixture workflow'}});
    const runs = [
      {status:'COMPLETED',createdAt:new Date('2026-11-26T23:59:59.999Z'),durationMs:999},
      {status:'COMPLETED',createdAt:new Date('2026-11-27T00:00:00.000Z'),durationMs:0},
      {status:'COMPLETED',createdAt:new Date('2026-11-28T00:00:00.000Z'),durationMs:100},
      {status:'COMPLETED',createdAt:new Date('2026-11-28T12:00:00.000Z'),durationMs:null},
      {status:'FAILED',createdAt:new Date('2026-12-03T04:59:59.999Z'),durationMs:300},
      {status:'RUNNING',createdAt:new Date('2026-12-03T00:00:00.000Z'),durationMs:999},
      {status:'PENDING',createdAt:new Date('2026-12-03T00:00:00.000Z'),durationMs:null},
      {status:'FAILED',createdAt:now,durationMs:999},
      {status:'FAILED',createdAt:new Date('2026-12-04T00:00:00.000Z'),durationMs:999},
    ] as const;
    const runId = (index:number) => `run-${index}-${suffix}`;
    await db.workflowExecution.createMany({data:runs.map((run,index)=>({...run,id:runId(index),workspaceId:a,workflowId:index===1?deleted.id:null,definition:{fixture:'synthetic-private-payload'},output:{fixture:'synthetic-private-payload'},error:'synthetic-private-error'}))});
    await db.workflow.delete({where:{id:deleted.id}});
    const otherRun = await db.workflowExecution.create({data:{workspaceId:b,status:'FAILED',createdAt:new Date('2026-11-28T12:00:00.000Z'),durationMs:900,definition:{}}});
    const timing = (attempt:number) => ({attempt,startedAtMs:attempt*1000,finishedAtMs:attempt*1000+10,durationMs:10});
    const ok = (attempt:number) => ({...timing(attempt),outcome:'success',stopReason:'success'});
    const failed = (attempt:number) => ({...timing(attempt),outcome:'failure',classification:{retryable:true,reason:'http_retryable',statusCode:503},stopReason:'attempt_limit'});
    const retry = (attempt:number) => ({...timing(attempt),outcome:'failure',classification:{retryable:true,reason:'http_retryable',statusCode:503},nextDelayMs:250});
    let sequence = 0;
    const step = (executionId:string,status:'SUCCESS'|'FAILED'|'RUNNING'|'SKIPPED'|'PENDING',history?:Prisma.InputJsonValue,nodeType='httpRequest') => ({executionId,status,nodeId:`step-${++sequence}`,sequence,nodeType,retryAttempts:history});
    await db.workflowExecutionStep.createMany({data:[
      step(runId(1),'SUCCESS',[retry(1),retry(2),ok(3)]),
      step(runId(2),'SUCCESS',[ok(1)]),
      step(runId(3),'SUCCESS'),
      step(runId(4),'FAILED',[retry(1),failed(2)]),
      step(runId(4),'FAILED',[ok(2)]),
      step(runId(4),'FAILED',[{...ok(1),raw:'synthetic-private-oversized'.repeat(1000)}]),
      step(runId(5),'RUNNING',[retry(1)]),
      step(runId(5),'SKIPPED',[ok(1)]),
      step(runId(6),'PENDING',[ok(1)]),
      step(runId(2),'SUCCESS',[ok(1)],'condition'),
      step(runId(0),'SUCCESS',[ok(1)]),
      step(runId(7),'FAILED',[failed(1)]),
      step(runId(8),'FAILED',[failed(1)]),
      step(otherRun.id,'FAILED',[failed(1)]),
    ]});
    const module = await Test.createTestingModule({imports:[ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:true}),ObservabilityModule]})
      .overrideProvider(ConfigService).useValue({getOrThrow:()=> 'synthetic-integration-jwt-fixture-only-2026'})
      .overrideProvider(PrismaService).useValue(db).compile();
    app = module.createNestApplication({logger:false}); await app.init();
    service = app.get(ObservabilityService); jwt = app.get(JwtService);
  }, 30000);
  afterAll(async () => {
    try { await app?.close(); } finally { await db?.$disconnect(); }
    // The disposable database/container is removed by the operator after the test.
  });
  test('exact UTC boundaries, deleted-workflow rows, weighted durations and tenant isolation', async()=>{
    const result = await service.getSummary(owner,'7d',now);
    expect(result.inventory).toEqual({apis:1,workflows:1});
    expect(result.executions).toEqual({total:6,pending:1,running:1,completed:3,failed:1,finished:4,successRatePct:75,averageDurationMs:133,durationSampleCount:3});
    expect(result.dailyActivity.map(d=>d.total)).toEqual([1,2,0,0,0,0,3]);
    expect(await service.getSummary(member,'7d',now)).toEqual(result);
    const isolated = await service.getSummary(other,'7d',now);
    expect(isolated.inventory).toEqual({apis:1,workflows:0});
    expect(isolated.executions.total).toBe(1);
    expect(isolated.executions.successRatePct).toBe(0);
    expect(JSON.stringify(result)).not.toContain('synthetic-private');
  });
  test('longer ranges include older rows but preserve upper bound and inventory',async()=>{
    const r = await service.getSummary(owner,'30d',now);
    expect(r.executions.total).toBe(7); expect(r.dailyActivity).toHaveLength(30);
    expect(r.inventory).toEqual({apis:1,workflows:1});
  });
  test('retry analytics validates persisted histories, honors boundaries and isolates tenants',async()=>{
    const result = await service.getSummary(owner,'7d',now);
    expect(result.retry).toEqual({eligibleSteps:7,recordedSteps:4,unavailableSteps:1,invalidSteps:2,attempts:7,retries:3,retriedSteps:2,recoveredSteps:1,failedStepsWithRetries:1,terminalFailureSteps:1,openHistorySteps:1,coveragePct:4/7*100});
    expect(await service.getSummary(member,'7d',now)).toEqual(result);
    expect((await service.getSummary(other,'7d',now)).retry).toMatchObject({eligibleSteps:1,recordedSteps:1,attempts:1,retries:0,terminalFailureSteps:1,coveragePct:100});
    expect((await service.getSummary(owner,'30d',now)).retry).toMatchObject({eligibleSteps:8,recordedSteps:5,attempts:8,retries:3,recoveredSteps:1});
    expect(JSON.stringify(result)).not.toContain('synthetic-private');
  });
  test('workflow summaries are bounded, ordered, cohort-scoped and tenant-safe', async()=>{
    const userId = `summary-${suffix}`, workspaceId = `summary-ws-${suffix}`;
    await db.user.create({data:{id:userId,name:'Summary fixture',email:`${userId}@example.test`,passwordHash:'fixture'}});
    await db.workspace.create({data:{id:workspaceId,name:'Summary fixture',slug:workspaceId}});
    await db.workspaceMember.create({data:{userId,workspaceId,role:'OWNER'}});
    for(let i=0;i<7;i++) {
      const workflow = await db.workflow.create({data:{workspaceId,createdById:userId,name:`Workflow ${i}`}});
      await db.workflowExecution.createMany({data:Array.from({length:i+1},(_,j)=>({workspaceId,workflowId:workflow.id,status:'FAILED' as const,definition:{},createdAt:new Date(Date.UTC(2026,11,1,i,j))}))});
      await db.workflowExecution.create({data:{workspaceId,workflowId:workflow.id,status:'COMPLETED',definition:{},createdAt:new Date(Date.UTC(2026,11,2,6-i))}});
      await db.workflowExecution.create({data:{workspaceId,workflowId:workflow.id,status:'FAILED',definition:{},createdAt:now}});
    }
    const foreign = await db.workflow.create({data:{workspaceId:b,createdById:other,name:'Foreign fixture'}});
    await db.workflowExecution.create({data:{workspaceId,workflowId:foreign.id,status:'FAILED',definition:{},createdAt:new Date('2026-12-03T04:00:00Z')}});
    const result = await service.getSummary(userId,'7d',now);
    expect(result.recentWorkflows.map(w=>w.name)).toEqual(['Workflow 0','Workflow 1','Workflow 2','Workflow 3','Workflow 4']);
    expect(result.failingWorkflows.map(w=>w.name)).toEqual(['Workflow 6','Workflow 5','Workflow 4','Workflow 3','Workflow 2']);
    expect(result.failingWorkflows[0]).toMatchObject({total:8,failed:7,lastRunAt:'2026-12-02T00:00:00.000Z',lastFailureAt:'2026-12-01T06:06:00.000Z'});
    expect(JSON.stringify(result.recentWorkflows)).not.toContain('Foreign fixture');
  });
  test('HTTP route rejects anonymous and non-member users and returns a safe aggregate',async()=>{
    await request(app.getHttpServer()).get('/observability/summary').expect(401);
    await request(app.getHttpServer()).get('/observability/summary').set('Authorization',auth(orphan)).expect(403);
    const res = await request(app.getHttpServer()).get('/observability/summary?range=90d').set('Authorization',auth(member)).expect(200);
    expect(res.body.inventory).toEqual({apis:1,workflows:1});
    expect(res.body.dailyActivity).toHaveLength(90);
    expect(res.body.retry).toEqual(expect.objectContaining({eligibleSteps:expect.any(Number),attempts:expect.any(Number)}));
    expect(Object.keys(res.body).sort()).toEqual(['dailyActivity','executions','failingWorkflows','inventory','range','recentWorkflows','retry','timezone','window']);
    expect(res.text).not.toContain('synthetic-private');
    await request(app.getHttpServer()).get('/observability/summary?workspaceId='+b).set('Authorization',auth(owner)).expect(400);
  });
});
