import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@nexus/database';
import request from 'supertest';
import { configureHttpApplication } from '../configure-http-application';
import { PrismaService } from '../prisma/prisma.service';
import { IdentityModule } from './identity.module';

const url = process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const origin = 'http://localhost:3000';
const browser = { Origin: origin, 'X-Nexus-Session': '1' };
suite('Settings HTTP and isolated PostgreSQL', () => {
  let db: PrismaClient;
  let app: INestApplication;
  let verified = false;
  const suffix = randomUUID();
  const ownerId = `settings-owner-${suffix}`, memberId = `settings-member-${suffix}`;
  const otherId = `settings-other-${suffix}`, noWorkspaceId = `settings-none-${suffix}`;
  const workspaceId = `settings-workspace-${suffix}`, otherWorkspaceId = `settings-other-workspace-${suffix}`;
  const ids = [ownerId, memberId, otherId, noWorkspaceId];
  const email = (id: string) => `${id}@example.test`;
  const cookie = async (id: string) => `nexus_session=${await app.get(JwtService).signAsync({sub:id,email:email(id)})}`;
  const server = () => request(app.getHttpServer());
  const oldOrigin = process.env.NEXUS_WEB_ORIGIN, oldEnv = process.env.NODE_ENV;
  let envChanged = false;
  beforeAll(async () => {
    const target = new URL(url!);
    if (target.protocol !== 'postgresql:' || target.hostname !== '127.0.0.1' || target.port !== '55432' ||
      target.pathname !== '/nexus_analytics_test' || target.username !== 'nexus_test' || target.search !== '?schema=public' || target.hash) throw new Error('Dedicated test database required.');
    db = new PrismaClient({adapter: new PrismaPg({connectionString:url!})});
    await db.$connect();
    const actual = await db.$queryRaw<Array<{name:string}>>`SELECT current_database() AS name`;
    if (actual[0]?.name !== 'nexus_analytics_test') throw new Error('Unexpected test database.');
    verified = true;
    await db.user.createMany({data: ids.map(id => ({id, name:'Original account', email:email(id), passwordHash:'synthetic-not-a-login-hash'}))});
    await db.workspace.createMany({data:[{id:workspaceId,name:'Original workspace',slug:workspaceId},{id:otherWorkspaceId,name:'Other workspace',slug:otherWorkspaceId}]});
    await db.workspaceMember.createMany({data:[{userId:ownerId,workspaceId,role:'OWNER'},{userId:memberId,workspaceId,role:'MEMBER'},{userId:otherId,workspaceId:otherWorkspaceId,role:'OWNER'}]});
    process.env.NODE_ENV = 'test'; process.env.NEXUS_WEB_ORIGIN = origin; envChanged = true;
    const mod = await Test.createTestingModule({imports:[ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:true}),IdentityModule]})
      .overrideProvider(ConfigService).useValue({getOrThrow:()=> 'synthetic-settings-integration-key-only-2026'})
      .overrideProvider(PrismaService).useValue(db).compile();
    app = mod.createNestApplication({logger:false}); configureHttpApplication(app); await app.init();
  }, 30000);
  afterAll(async () => {
    try { await app?.close(); } finally {
      try { if (verified) await db.$transaction(async tx => {
        await tx.workspace.deleteMany({where:{id:{in:[workspaceId,otherWorkspaceId]}}});
        await tx.user.deleteMany({where:{id:{in:ids}}});
      }); } finally { try { await db?.$disconnect(); } finally {
        if (envChanged) {
          if (oldOrigin === undefined) delete process.env.NEXUS_WEB_ORIGIN; else process.env.NEXUS_WEB_ORIGIN = oldOrigin;
          if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv;
        }
      } }
    }
  },30000);
  test('unauthenticated and cross-origin or missing-header cookie mutations cannot change either name', async () => {
    const c = await cookie(ownerId);
    for (const route of ['/settings/account','/settings/workspace']) {
      await server().patch(route).send({name:'Denied'}).expect(401);
      await server().patch(route).set('Cookie',c).set('Origin',origin).send({name:'Denied'}).expect(403);
      await server().patch(route).set(browser).set('Origin','https://foreign.example.test').set('Cookie',c).send({name:'Denied'}).expect(403);
    }
    expect((await db.user.findUniqueOrThrow({where:{id:ownerId}})).name).toBe('Original account');
    expect((await db.workspace.findUniqueOrThrow({where:{id:workspaceId}})).name).toBe('Original workspace');
  });
  test('member edits only own display name; GET profile confirms persistence and no secret projection', async () => {
    const c = await cookie(memberId), before = await db.user.findUniqueOrThrow({where:{id:memberId}});
    const res = await server().patch('/settings/account').set(browser).set('Cookie',c).send({name:'  José Member  '}).expect(204);
    expect(res.text).toBe(''); expect(res.headers['cache-control']).toBe('no-store');
    const profile = await server().get('/auth/me').set(browser).set('Cookie',c).expect(200);
    expect(profile.body.user).toMatchObject({id:memberId,name:'José Member',email:before.email});
    expect(profile.body.user).not.toHaveProperty('passwordHash'); expect(profile.body.workspace.role).toBe('MEMBER');
    const after = await db.user.findUniqueOrThrow({where:{id:memberId}});
    expect(after.passwordHash).toBe(before.passwordHash); expect(after.createdAt).toEqual(before.createdAt);
    expect((await db.user.findUniqueOrThrow({where:{id:ownerId}})).name).toBe('Original account');
  });
  test('owner renames workspace without changing slug, membership or other workspace', async () => {
    const c = await cookie(ownerId), before = await db.workspace.findUniqueOrThrow({where:{id:workspaceId}});
    const membership = await db.workspaceMember.findMany({where:{workspaceId},orderBy:{id:'asc'}});
    await server().patch('/settings/workspace').set(browser).set('Cookie',c).send({name:'  Renamed QA  '}).expect(204);
    const after = await db.workspace.findUniqueOrThrow({where:{id:workspaceId}});
    expect(after.name).toBe('Renamed QA'); expect(after.slug).toBe(before.slug); expect(after.createdAt).toEqual(before.createdAt);
    expect(await db.workspaceMember.findMany({where:{workspaceId},orderBy:{id:'asc'}})).toEqual(membership);
    expect((await db.workspace.findUniqueOrThrow({where:{id:otherWorkspaceId}})).name).toBe('Other workspace');
    const profile = await server().get('/auth/me').set(browser).set('Cookie',c).expect(200);
    expect(profile.body.workspace).toMatchObject({id:workspaceId,name:'Renamed QA',slug:before.slug,role:'OWNER'});
  });
  test('member, missing and ambiguous membership deny workspace mutation; membership change is checked again', async () => {
    const before = await db.workspace.findUniqueOrThrow({where:{id:workspaceId}});
    for (const id of [memberId,noWorkspaceId]) await server().patch('/settings/workspace').set(browser).set('Cookie',await cookie(id)).send({name:'Denied'}).expect(403);
    await db.workspaceMember.create({data:{userId:ownerId,workspaceId:otherWorkspaceId,role:'MEMBER'}});
    try { await server().patch('/settings/workspace').set(browser).set('Cookie',await cookie(ownerId)).send({name:'Denied'}).expect(403); }
    finally { await db.workspaceMember.deleteMany({where:{userId:ownerId,workspaceId:otherWorkspaceId}}); }
    await db.workspaceMember.updateMany({where:{userId:ownerId,workspaceId},data:{role:'MEMBER'}});
    try { await server().patch('/settings/workspace').set(browser).set('Cookie',await cookie(ownerId)).send({name:'Denied'}).expect(403); }
    finally { await db.workspaceMember.updateMany({where:{userId:ownerId,workspaceId},data:{role:'OWNER'}}); }
    expect(await db.workspace.findUniqueOrThrow({where:{id:workspaceId}})).toEqual(before);
  });
  test('invalid names and asserted target IDs, email, role or slug are rejected by real HTTP validation', async () => {
    const c = await cookie(ownerId), before = await db.user.findUniqueOrThrow({where:{id:ownerId}});
    for (const route of ['/settings/account','/settings/workspace']) for (const body of [{},{name:42},{name:'  '},{name:'a'},{name:'x'.repeat(101)},{name:'bad\nname'},{name:'QA',userId:otherId},{name:'QA',workspaceId:otherWorkspaceId},{name:'QA',role:'OWNER'},{name:'QA',email:'new@example.test'},{name:'QA',slug:'other'}]) {
      await server().patch(route).set(browser).set('Cookie',c).send(body).expect(400);
    }
    expect(await db.user.findUniqueOrThrow({where:{id:ownerId}})).toEqual(before);
    expect((await db.workspace.findUniqueOrThrow({where:{id:otherWorkspaceId}})).name).toBe('Other workspace');
  });
  test('account without membership can rename itself; nonexistent authenticated user cannot update', async () => {
    const c = await cookie(noWorkspaceId);
    await server().patch('/settings/account').set(browser).set('Cookie',c).send({name:'Independent QA'}).expect(204);
    const profile = await server().get('/auth/me').set(browser).set('Cookie',c).expect(200);
    expect(profile.body.user.name).toBe('Independent QA'); expect(profile.body.workspace).toBeNull();
    await server().patch('/settings/account').set(browser).set('Cookie',await cookie(`missing-${suffix}`)).send({name:'Denied'}).expect(401);
  });
});
