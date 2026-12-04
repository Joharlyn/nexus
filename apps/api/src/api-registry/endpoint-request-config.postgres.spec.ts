import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@nexus/database';
import { ApiEndpointsService } from './api-endpoints.service';
import type { PrismaService } from '../prisma/prisma.service';

const url = process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('Static endpoint defaults — isolated PostgreSQL', () => {
  let db: PrismaClient;
  let service: ApiEndpointsService;
  let verified = false;
  let ownerId: string;
  let otherId: string;
  let apiId: string;
  const suffix = randomUUID();
  const emails = [`endpoint-owner-${suffix}@example.test`, `endpoint-other-${suffix}@example.test`];
  const slugs = [`endpoint-owner-${suffix}`, `endpoint-other-${suffix}`];

  beforeAll(async () => {
    const target = new URL(url!);
    if (target.protocol !== 'postgresql:' || target.hostname !== '127.0.0.1' ||
        target.port !== '55432' || target.pathname !== '/nexus_analytics_test' ||
        target.username !== 'nexus_test' || target.search !== '?schema=public' || target.hash) {
      throw new Error('Use only the dedicated loopback PostgreSQL integration database on port 55432.');
    }
    db = new PrismaClient({adapter: new PrismaPg({connectionString: url!})});
    await db.$connect();
    const actual = await db.$queryRaw<Array<{name: string}>>`SELECT current_database() AS name`;
    if (actual[0]?.name !== 'nexus_analytics_test') throw new Error('Unexpected test database.');
    verified = true;
    const [owner, other] = await db.$transaction(async tx => {
      const users = [];
      for (let i = 0; i < emails.length; i++) {
        const user = await tx.user.create({data:{name:'Synthetic endpoint fixture',email:emails[i],passwordHash:'synthetic-not-a-login'}});
        const workspace = await tx.workspace.create({data:{name:slugs[i],slug:slugs[i]}});
        await tx.workspaceMember.create({data:{userId:user.id,workspaceId:workspace.id,role:'OWNER'}});
        users.push({user,workspace});
      }
      return users;
    });
    ownerId = owner.user.id;
    otherId = other.user.id;
    const api = await db.api.create({data:{name:'Synthetic endpoint API',baseUrl:'https://example.test',createdById:ownerId,workspaceId:owner.workspace.id}});
    apiId = api.id;
    service = new ApiEndpointsService(db as unknown as PrismaService);
  }, 30000);

  afterAll(async () => {
    try {
      if (verified) await db.$transaction(async tx => {
        await tx.workspace.deleteMany({where:{slug:{in:slugs}}});
        await tx.user.deleteMany({where:{email:{in:emails}}});
      });
    } finally { await db?.$disconnect(); }
  }, 30000);

  test('legacy NULL, normalized JSONB round trip, metadata edit, incompatible edit and explicit SQL NULL reset', async () => {
    const endpoint = await service.create(ownerId,apiId,{name:'Test products',method:'POST',path:'/products/:id'});
    expect(endpoint.requestConfig).toBeNull();
    const saved = await service.update(ownerId,apiId,endpoint.id,{requestConfig:{pathParameters:{id:'7'},body:null,timeoutMs:25000}});
    expect(saved.requestConfig).toEqual({pathParameters:{id:'7'},queryParameters:[],headers:[],body:null,timeoutMs:25000});
    expect((await service.findOne(ownerId,apiId,endpoint.id)).requestConfig).toEqual(saved.requestConfig);
    expect((await service.update(ownerId,apiId,endpoint.id,{name:'Renamed'})).requestConfig).toEqual(saved.requestConfig);
    await expect(service.update(ownerId,apiId,endpoint.id,{method:'GET'})).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update(otherId,apiId,endpoint.id,{requestConfig:null})).rejects.toBeInstanceOf(NotFoundException);
    expect((await service.findOne(ownerId,apiId,endpoint.id)).requestConfig).toEqual(saved.requestConfig);
    const cleared = await service.update(ownerId,apiId,endpoint.id,{method:'GET',requestConfig:null});
    expect(cleared.requestConfig).toBeNull();
    const rows = await db.$queryRaw<Array<{empty: boolean}>>`SELECT "requestConfig" IS NULL AS empty FROM "ApiEndpoint" WHERE id = ${endpoint.id}`;
    expect(rows[0]?.empty).toBe(true);
  });

  test('two real concurrent config-affecting updates cannot create a GET with a JSON body', async () => {
    const endpoint = await service.create(ownerId,apiId,{name:'Race fixture',method:'POST',path:'/race'});
    let arrivals = 0;
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const gated = db.$extends({query:{apiEndpoint:{async findFirst({args,query}) {
      const result = await query(args);
      if (args.where?.id === endpoint.id && arrivals < 2) {
        arrivals++;
        if (arrivals === 2) release();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([barrier,new Promise<never>((_,reject) => {
            timer = setTimeout(() => reject(new Error('Endpoint edit barrier timed out.')),5000);
          })]);
        } finally { if (timer !== undefined) clearTimeout(timer); }
      }
      return result;
    }}}});
    const competing = new ApiEndpointsService(gated as unknown as PrismaService);
    const outcomes = await Promise.allSettled([
      competing.update(ownerId,apiId,endpoint.id,{method:'GET'}),
      competing.update(ownerId,apiId,endpoint.id,{requestConfig:{body:{value:1}}}),
    ]);
    expect(arrivals).toBe(2);
    expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const failed = outcomes.find(result => result.status === 'rejected');
    expect(failed?.status === 'rejected' && failed.reason instanceof ConflictException).toBe(true);
    const final = await service.findOne(ownerId,apiId,endpoint.id);
    if (final.method === 'GET') expect(final.requestConfig).toBeNull();
    else {
      expect(final.method).toBe('POST');
      expect(final.requestConfig).toMatchObject({body:{value:1}});
    }
  }, 15000);
});
