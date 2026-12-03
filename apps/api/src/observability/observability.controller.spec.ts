import type { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../prisma/prisma.service';
import { ObservabilityModule } from './observability.module';

const secret = 'synthetic-analytics-jwt-fixture-only';
describe('Observability HTTP contract', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const membership = jest.fn(async (_args: unknown) => ({workspaceId:'ws-a',role:'MEMBER'}));
  const db = { $transaction: async (callback: (tx: unknown) => unknown) => callback({workspaceMember:{findFirst:membership},api:{count:async()=>0},workflow:{count:async()=>0},$queryRaw:async()=>[]}) };
  const auth = () => `Bearer ${jwt.sign({sub:'user-a',email:'fixture@example.test'})}`;
  beforeAll(async () => {
    const module = await Test.createTestingModule({imports:[ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:true}),ObservabilityModule]})
      .overrideProvider(ConfigService).useValue({getOrThrow:()=>secret})
      .overrideProvider(PrismaService).useValue(db).compile();
    app = module.createNestApplication({logger:false});
    await app.init();
    jwt = app.get(JwtService);
  });
  afterAll(async()=>{await app?.close();});
  test('requires JWT', async()=>{await request(app.getHttpServer()).get('/observability/summary').expect(401);});
  test('rejects invalid JWT', async()=>{await request(app.getHttpServer()).get('/observability/summary').set('Authorization','Bearer invalid').expect(401);});
  test('uses token subject and defaults to 7d without caching', async()=>{
    const res = await request(app.getHttpServer()).get('/observability/summary').set('Authorization',auth()).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.range).toBe('7d');
    expect(res.body.timezone).toBe('UTC');
    expect(res.body.recentWorkflows).toEqual([]);
    expect(res.body.failingWorkflows).toEqual([]);
    expect(res.body.retry).toMatchObject({eligibleSteps:0,attempts:0,coveragePct:null});
    expect(membership).toHaveBeenCalledWith({where:{userId:'user-a'},select:{workspaceId:true,role:true}});
  });
  test.each(['?range=', '?range=7D','?range=7d&range=30d','?workspaceId=other','?range%5B%5D=7d'])('rejects invalid query %s', async query=>{
    await request(app.getHttpServer()).get('/observability/summary'+query).set('Authorization',auth()).expect(400);
  });
  test('rejects signed token missing a subject', async()=>{
    await request(app.getHttpServer()).get('/observability/summary').set('Authorization',`Bearer ${jwt.sign({email:'fixture@example.test'})}`).expect(401);
  });
});
