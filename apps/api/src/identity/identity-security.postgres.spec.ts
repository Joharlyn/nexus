import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@nexus/database';
import request from 'supertest';
import { ApiRegistryModule } from '../api-registry/api-registry.module';
import { configureHttpApplication } from '../configure-http-application';
import { PrismaService } from '../prisma/prisma.service';
import { IdentityModule } from './identity.module';

const url = process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const origin = 'http://localhost:3000';
const foreign = 'https://untrusted.example.test';
const browser = { Origin: origin, 'X-Nexus-Session': '1' };
const password = 'Synthetic-session-password-2026!';

suite('Identity security HTTP and isolated PostgreSQL integration', () => {
  let db: PrismaClient;
  let app: INestApplication;
  let databaseVerified = false;
  let envChanged = false;
  let previousOrigin: string | undefined;
  let previousNodeEnv: string | undefined;
  const suffix = randomUUID();
  const fixture = (kind: string) => ({
    name: 'Identity fixture', email: `identity-${kind}-${suffix}@example.test`,
    password, workspaceName: `identity-${kind}-${suffix}`,
  });
  const owner = fixture('owner');
  const other = fixture('other');
  const race = fixture('race');
  const rejected = fixture('rejected');
  const fixtures = [owner, other, race, rejected];
  let ownerId: string;
  let ownerWorkspace: string;
  let otherWorkspace: string;
  let cookie: string;
  let arrivals = 0;
  let release!: () => void;
  const bothReads = new Promise<void>(resolve => { release = resolve; });
  const server = () => request(app.getHttpServer());

  beforeAll(async () => {
    // Never connect to the ordinary development database or infer a fallback URL.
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
    databaseVerified = true;
    // Force both actual registration preflight reads to complete before either insert.
    // The query itself and both transactions remain real Prisma/PostgreSQL operations.
    const gatedDb = db.$extends({query: {user: {async findUnique({args, query}) {
      const result = await query(args);
      if (args.where.email === race.email && result === null && arrivals < 2) {
        arrivals++;
        if (arrivals === 2) release();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([bothReads, new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Concurrent registration barrier timed out.')), 5000);
          })]);
        } finally { if (timer !== undefined) clearTimeout(timer); }
      }
      return result;
    }}}});
    previousOrigin = process.env.NEXUS_WEB_ORIGIN;
    previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    process.env.NEXUS_WEB_ORIGIN = origin;
    envChanged = true;
    const module = await Test.createTestingModule({imports: [
      ConfigModule.forRoot({isGlobal: true, ignoreEnvFile: true}), IdentityModule, ApiRegistryModule,
    ]}).overrideProvider(ConfigService).useValue({getOrThrow: () => 'synthetic-identity-integration-key-only-2026'})
      .overrideProvider(PrismaService).useValue(gatedDb).compile();
    app = module.createNestApplication({logger: false});
    configureHttpApplication(app);
    await app.init();
    const a = await server().post('/auth/register').send(owner).expect(201);
    const b = await server().post('/auth/register').send(other).expect(201);
    ownerId = a.body.user.id;
    ownerWorkspace = a.body.workspace.id;
    otherWorkspace = b.body.workspace.id;
    const login = await server().post('/auth/session').set(browser)
      .send({email: owner.email, password}).expect(204);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    expect(Array.isArray(cookies)).toBe(true);
    cookie = cookies[0].split(';', 1)[0];
  }, 30000);

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      try {
        if (databaseVerified) {
          // Unique generated names only; cascade removes synthetic APIs and memberships.
          await db.$transaction(async tx => {
            await tx.workspace.deleteMany({where: {name: {in: fixtures.map(f => f.workspaceName)}}});
            await tx.user.deleteMany({where: {email: {in: fixtures.map(f => f.email)}}});
          });
        }
      } finally {
        try { await db?.$disconnect(); } finally {
          if (envChanged) {
            if (previousOrigin === undefined) delete process.env.NEXUS_WEB_ORIGIN;
            else process.env.NEXUS_WEB_ORIGIN = previousOrigin;
            if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
            else process.env.NODE_ENV = previousNodeEnv;
          }
        }
      }
    }
  }, 30000);

  test('two concurrent registration requests cross the real preflight barrier; one user/workspace/OWNER commits', async () => {
    const results = await Promise.all([
      server().post('/auth/register').send(race),
      server().post('/auth/register').send(race),
    ]);
    expect(arrivals).toBe(2);
    expect(results.map(res => res.status).sort((a, b) => a - b)).toEqual([201, 409]);
    const created = results.find(res => res.status === 201)!;
    expect(created.body.role).toBe('OWNER');
    expect(created.body.user).not.toHaveProperty('passwordHash');
    const users = await db.user.findMany({where: {email: race.email}, include: {memberships: true}});
    expect(users).toHaveLength(1);
    expect(users[0].memberships).toHaveLength(1);
    expect(users[0].memberships[0]).toMatchObject({role: 'OWNER', workspaceId: created.body.workspace.id});
    expect(await db.workspace.count({where: {name: race.workspaceName}})).toBe(1);
  }, 30000);

  test('oversized multibyte registration and wrong password do not create an account or session', async () => {
    await server().post('/auth/register').send({...rejected, password: 'á'.repeat(37)}).expect(400);
    expect(await db.user.count({where: {email: rejected.email}})).toBe(0);
    expect(await db.workspace.count({where: {name: rejected.workspaceName}})).toBe(0);
    const res = await server().post('/auth/session').set(browser)
      .send({email: owner.email, password: 'incorrect-password'}).expect(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  }, 30000);

  test('session login returns only a host-only HttpOnly cookie; profile and explicit Bearer remain functional', async () => {
    const res = await server().post('/auth/session').set(browser).send({email: owner.email, password}).expect(204);
    expect(res.text).toBe('');
    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/^nexus_session=[\w-]+\.[\w-]+\.[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=900$/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    const profile = await server().get('/auth/me').set(browser).set('Cookie', cookie).expect(200);
    expect(profile.body.user).toMatchObject({id: ownerId, email: owner.email});
    expect(profile.body.workspace).toMatchObject({id: ownerWorkspace, role: 'OWNER'});
    expect(profile.body.user).not.toHaveProperty('passwordHash');
    const bearer = await server().post('/auth/login').send({email: owner.email, password}).expect(201);
    expect(typeof bearer.body.accessToken).toBe('string');
    await server().get('/auth/me').set('Authorization', `Bearer ${bearer.body.accessToken}`).expect(200);
    await server().get('/auth/me').set(browser).set('Cookie', cookie)
      .set('Authorization', `Bearer ${bearer.body.accessToken}`).expect(401);
  }, 30000);

  test('real CORS preflight allows only configured origin and browser session header', async () => {
    const preflight = (source: string) => server().options('/apis').set('Origin', source)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-nexus-session');
    const allowed = await preflight(origin).expect(204);
    expect(allowed.headers['access-control-allow-origin']).toBe(origin);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect(allowed.headers['access-control-allow-headers'].toLowerCase()).toContain('x-nexus-session');
    const denied = await preflight(foreign);
    // A CORS response can still advertise the configured origin; it must not authorize the foreign one.
    expect(denied.headers['access-control-allow-origin']).not.toBe(foreign);
    expect(denied.headers['access-control-allow-origin']).not.toBe('*');
  });

  test('CSRF attempts cannot mutate real records; valid cookie can create an API scoped to its workspace', async () => {
    const data = {name: 'Identity integration API', baseUrl: 'https://example.com'};
    const count = () => db.api.count({where: {workspaceId: ownerWorkspace}});
    expect(await count()).toBe(0);
    await server().post('/auth/session').set('Origin', foreign).set('X-Nexus-Session','1')
      .send({email: owner.email,password}).expect(403);
    await server().post('/auth/session').set('Origin',origin).send({email:owner.email,password}).expect(403);
    await server().get('/auth/me').set('Cookie',cookie).expect(403);
    await server().post('/apis').set('Cookie',cookie).set('Origin',origin).send(data).expect(403);
    await server().post('/apis').set('Cookie',cookie).set('X-Nexus-Session','1').send(data).expect(403);
    await server().post('/apis').set('Cookie',cookie).set('Origin',foreign).set('X-Nexus-Session','1').send(data).expect(403);
    expect(await count()).toBe(0);
    const created = await server().post('/apis').set(browser).set('Cookie',cookie).send(data).expect(201);
    expect(await count()).toBe(1);
    const foreignApi = await db.api.findUnique({where:{id:created.body.id}});
    expect(foreignApi?.workspaceId).toBe(ownerWorkspace);
    const second = await server().post('/auth/session').set(browser).send({email:other.email,password}).expect(204);
    const secondCookie = (second.headers['set-cookie'] as unknown as string[])[0].split(';',1)[0];
    const list = await server().get('/apis').set(browser).set('Cookie',secondCookie).expect(200);
    expect(list.body).toEqual([]);
    await server().get(`/apis/${created.body.id}`).set(browser).set('Cookie',secondCookie).expect(404);
    expect(await db.api.count({where:{workspaceId:otherWorkspace}})).toBe(0);
  }, 30000);

  test('expired and malformed cookies fail; logout requires origin/header and clears even expired cookie', async () => {
    const jwt = app.get(JwtService);
    const expired = jwt.sign({sub: ownerId,email:owner.email,iat:Math.floor(Date.now()/1000)-901});
    await server().get('/auth/me').set(browser).set('Cookie',`nexus_session=${expired}`).expect(401);
    await server().get('/auth/me').set(browser).set('Cookie',`${cookie}; ${cookie}`).expect(401);
    await server().delete('/auth/session').set('Origin',foreign).set('X-Nexus-Session','1').set('Cookie',cookie).expect(403);
    await server().delete('/auth/session').set('Origin',origin).set('Cookie',cookie).expect(403);
    const logout = await server().delete('/auth/session').set(browser).set('Cookie',`nexus_session=${expired}`).expect(204);
    expect(logout.headers['set-cookie']).toEqual(['nexus_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0']);
    expect(logout.text).toBe('');
    await server().get('/auth/me').set(browser).expect(401);
    // A manually copied valid token is not revoked by cookie deletion; document this limitation.
    await server().get('/auth/me').set(browser).set('Cookie',cookie).expect(200);
  });
});
