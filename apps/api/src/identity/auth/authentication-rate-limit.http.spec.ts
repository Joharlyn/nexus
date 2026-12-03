import { UnauthorizedException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { configureHttpApplication } from '../../configure-http-application';
import { IdentityService } from '../identity.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './jwt-auth.guard';
import { createAccessTokenOptions } from './access-token-policy';
import { AuthenticationRateLimiter, AUTH_RATE_LIMITS } from './authentication-rate-limit';
import { AuthenticationRateLimitGuard } from './authentication-rate-limit.guard';

describe('Authentication rate limits over HTTP', () => {
  let app: INestApplication;
  let now: number;
  const origin = 'http://localhost:3000';
  const browser = {Origin: origin, 'X-Nexus-Session':'1'};
  const previousOrigin = process.env.NEXUS_WEB_ORIGIN;
  const previousEnv = process.env.NODE_ENV;
  const login = jest.fn(async () => { throw new UnauthorizedException('Invalid email or password.'); });
  const register = jest.fn(async () => ({ok:true}));
  const profile = jest.fn(async () => ({ok:true}));
  const data = {email:'qa@example.test',password:'synthetic-password'};
  const server = () => request(app.getHttpServer());
  beforeEach(async () => {
    now = 0;
    login.mockClear(); register.mockClear(); profile.mockClear();
    process.env.NODE_ENV = 'test'; process.env.NEXUS_WEB_ORIGIN = origin;
    const module = await Test.createTestingModule({
      imports:[JwtModule.register(createAccessTokenOptions('synthetic-rate-limiter-key-only-2026'))],
      controllers:[AuthController],
      providers:[JwtAuthGuard, AuthenticationRateLimitGuard,
        {provide:AuthenticationRateLimiter,useValue:new AuthenticationRateLimiter(() => now)},
        {provide:IdentityService,useValue:{login,register,getProfile:profile}}],
    }).compile();
    app = module.createNestApplication({logger:false});
    configureHttpApplication(app);
    await app.init();
  });
  afterEach(async () => {
    try { await app?.close(); } finally {
      if (previousOrigin === undefined) delete process.env.NEXUS_WEB_ORIGIN; else process.env.NEXUS_WEB_ORIGIN = previousOrigin;
      if (previousEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousEnv;
    }
  });
  it('shares Bearer and browser login quota, ignores forged forwarding headers and recovers after expiry', async () => {
    for (let i=0; i<10; i++) await server().post(i%2 ? '/auth/session' : '/auth/login').set(browser)
      .set('X-Forwarded-For',`192.0.2.${i+1}`).send(data).expect(401);
    const denied = await server().post('/auth/session').set(browser).set('X-Forwarded-For','192.0.2.99').send(data).expect(429);
    expect(denied.headers['retry-after']).toBe('900');
    expect(denied.headers['cache-control']).toBe('no-store');
    expect(denied.headers['access-control-allow-origin']).toBe(origin);
    expect(denied.headers['set-cookie']).toBeUndefined();
    expect(denied.body.message).toBe('Too many authentication attempts. Try again later.');
    expect(login).toHaveBeenCalledTimes(10);
    now = AUTH_RATE_LIMITS.windowMs;
    await server().post('/auth/login').send(data).expect(401);
    expect(login).toHaveBeenCalledTimes(11);
  });
  it('counts parsed invalid DTOs before validation and ignores forged IPs for registration', async () => {
    for (let i=0; i<10; i++) await server().post('/auth/register').set('X-Forwarded-For',`192.0.2.${i+1}`).send({}).expect(400);
    await server().post('/auth/register').send({...data,name:'QA',workspaceName:'QA workspace'}).expect(429);
    expect(register).not.toHaveBeenCalled();
    await server().post('/auth/login').send(data).expect(401);
  });
  it('preserves preflight, authenticated profile reads and logout after login quota is exhausted', async () => {
    for (let i=0; i<10; i++) await server().post('/auth/login').send(data).expect(401);
    await server().post('/auth/login').send(data).expect(429);
    await server().options('/auth/session').set('Origin',origin).set('Access-Control-Request-Method','POST')
      .set('Access-Control-Request-Headers','content-type,x-nexus-session').expect(204);
    const token = app.get(JwtService).sign({sub:'qa-user',email:data.email});
    await server().get('/auth/me').set('Authorization',`Bearer ${token}`).expect(200);
    const logout = await server().delete('/auth/session').set(browser).expect(204);
    expect(logout.headers['set-cookie']).toEqual(['nexus_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0']);
    expect(profile).toHaveBeenCalledTimes(1);
  });
});
