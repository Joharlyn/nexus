import { Controller, Get, NotFoundException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { configureHttpApplication } from './configure-http-application';
import { API_LISTEN_HOST, readApiPort, HTTP_RECEIVE_LIMITS } from './http-server-policy';

@Controller('http-policy-test')
class PolicyController {
  @Get()
  read() { return { ok: true }; }

  @Get('missing')
  missing() { throw new NotFoundException(); }
}

describe('HTTP server policy', () => {
  let app: INestApplication;
  const previousOrigin = process.env.NEXUS_WEB_ORIGIN;
  const previousEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.NEXUS_WEB_ORIGIN = 'http://localhost:3000';
    const module = await Test.createTestingModule({controllers: [PolicyController]}).compile();
    app = module.createNestApplication({logger: false});
    configureHttpApplication(app);
    await app.init();
  });

  afterAll(async () => {
    try { if (app) await app.close(); }
    finally {
      if (previousOrigin === undefined) delete process.env.NEXUS_WEB_ORIGIN;
      else process.env.NEXUS_WEB_ORIGIN = previousOrigin;
      if (previousEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousEnv;
    }
  });

  it('uses IPv4 loopback and validates default and explicit TCP ports', () => {
    expect(API_LISTEN_HOST).toBe('127.0.0.1');
    expect(readApiPort(undefined)).toBe(3001);
    expect(readApiPort('3002')).toBe(3002);
    expect(readApiPort('1')).toBe(1);
    expect(readApiPort('65535')).toBe(65535);
  });

  it('rejects malformed or out of range ports without echoing input', () => {
    for (const value of ['', '0', '-1', '65536', ' 3001', '3001 ', '1e3', '03001', '3001.0', 'socket-path']) {
      expect(() => readApiPort(value)).toThrow('PORT must be an integer from 1 to 65535.');
    }
  });

  it('configures the actual Node HTTP server and disables proxy trust', () => {
    const server = app.getHttpServer() as Server;
    expect(server.requestTimeout).toBe(HTTP_RECEIVE_LIMITS.requestTimeout);
    expect(server.headersTimeout).toBe(HTTP_RECEIVE_LIMITS.headersTimeout);
    expect(server.keepAliveTimeout).toBe(HTTP_RECEIVE_LIMITS.keepAliveTimeout);
    expect(app.getHttpAdapter().getInstance().get('trust proxy')).toBe(false);
  });

  it('sets API response security headers on success and handled error', async () => {
    const server = app.getHttpServer();
    for (const [path, status] of [['/http-policy-test', 200], ['/http-policy-test/missing', 404]] as const) {
      const response = await request(server).get(path).expect(status);
      expect(response.headers['x-powered-by']).toBeUndefined();
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBe('DENY');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
      expect(response.headers['content-security-policy']).toContain("default-src 'none'");
      expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    }
  });

  it('preserves credentialed preflight and never reflects a foreign origin', async () => {
    const server = app.getHttpServer();
    const allowed = await request(server).options('/http-policy-test')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'x-nexus-session').expect(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect(allowed.headers['access-control-allow-headers'].toLowerCase()).toContain('x-nexus-session');
    const foreign = await request(server).get('/http-policy-test').set('Origin', 'https://foreign.example.test').expect(200);
    expect(foreign.headers['access-control-allow-origin']).not.toBe('https://foreign.example.test');
  });
});
