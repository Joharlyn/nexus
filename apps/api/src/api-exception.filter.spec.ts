import { Body, Controller, Get, HttpException, Logger, Post, Res, ServiceUnavailableException, BadRequestException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { Response } from 'express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { IsString, MinLength } from 'class-validator';
import { configureHttpApplication } from './configure-http-application';
import { ExecutionQueueOutcomeUnconfirmedException } from './execution/execution-queue-outcome.exception';

const sentinel = 'synthetic-private-value-5a';
class SafeInputDto {
  @IsString()
  @MinLength(2)
  name: string;
}
@Controller()
class ErrorFixtureController {
  @Post('auth/login') login(@Body() _body: unknown) { throw new BadRequestException(sentinel); }
  @Post('auth/rate') rate(@Res({passthrough:true}) response: Response) {
    response.setHeader('Retry-After','900'); throw new HttpException(sentinel,429);
  }
  @Get('auth/failure') authFailure() { throw new Error(sentinel); }
  @Get('credentials/failure') credentialFailure() { throw new Error(sentinel); }
  @Get('diagnostics/failure') failure() { throw new Error(sentinel); }
  @Get('diagnostics/unavailable') unavailable() { throw new ServiceUnavailableException({message:sentinel, secret:sentinel}); }
  @Get('diagnostics/recover') recover() { throw new ExecutionQueueOutcomeUnconfirmedException('execution-qa-1'); }
  @Get('diagnostics/invalid-recovery') invalidRecovery() { throw new ExecutionQueueOutcomeUnconfirmedException('bad id ' + sentinel); }
  @Post('diagnostics/input') input(@Body() _body: SafeInputDto) { return { ok: true }; }
  @Get('diagnostics/validation') validation() { throw new BadRequestException('Workflow requires a start node.'); }
}

describe('API safe error boundary (HTTP)', () => {
  let app: INestApplication;
  const previousOrigin = process.env.NEXUS_WEB_ORIGIN;
  const previousEnv = process.env.NODE_ENV;
  beforeAll(async () => {
    process.env.NODE_ENV = 'test'; process.env.NEXUS_WEB_ORIGIN = 'http://localhost:3000';
    const module = await Test.createTestingModule({ controllers:[ErrorFixtureController] }).compile();
    app = module.createNestApplication({logger:false});
    configureHttpApplication(app); await app.init();
  });
  afterAll(async () => {
    try { await app?.close(); } finally {
      if (previousOrigin === undefined) delete process.env.NEXUS_WEB_ORIGIN; else process.env.NEXUS_WEB_ORIGIN = previousOrigin;
      if (previousEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousEnv;
    }
  });
  const server = () => request(app.getHttpServer());
  it('redacts malformed and oversized authentication JSON and explicit 400 details', async () => {
    for (const [body,status] of [['{"password":"'+sentinel+'", broken}',400], [JSON.stringify({password:sentinel.repeat(10000)}),413], [JSON.stringify({password:sentinel}),400]] as const) {
      const response = await server().post('/auth/login').set('Content-Type','application/json').send(body).expect(status);
      expect(response.text).not.toContain(sentinel);
      expect(response.body).toEqual({statusCode:status,message:status===400?'Invalid authentication request.':'Authentication request is too large.'});
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });
  it('preserves 429 and Retry-After without reflecting auth exception text', async () => {
    const response = await server().post('/auth/rate').set('Origin','http://localhost:3000').expect(429);
    expect(response.body).toEqual({statusCode:429,message:'Too many authentication attempts. Try again later.'});
    expect(response.headers['retry-after']).toBe('900');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });
  it('preserves existing credential redaction', async () => {
    const response = await server().get('/credentials/failure').expect(500);
    expect(response.body).toEqual({statusCode:500,message:'Credential request failed.'});
  });
  it('projects unexpected server errors and logs only static status', async () => {
    const log = jest.spyOn(Logger.prototype,'error').mockImplementation(() => undefined);
    try {
      for (const path of ['/diagnostics/failure','/auth/failure']) {
        const response = await server().get(path+'?secret='+sentinel).expect(500);
        expect(response.text).not.toContain(sentinel);
        expect(response.headers['cache-control']).toBe('no-store');
      }
      expect(log.mock.calls).toEqual([['HTTP server failure (500).'],['HTTP server failure (500).']]);
    } finally { log.mockRestore(); }
  });
  it('redacts arbitrary explicit 503 objects and retains only typed queue recovery IDs', async () => {
    const ordinary = await server().get('/diagnostics/unavailable').expect(503);
    expect(ordinary.body).toEqual({statusCode:503,message:'Service temporarily unavailable.'});
    const recover = await server().get('/diagnostics/recover').expect(503);
    expect(recover.body).toEqual({message:'The execution queue outcome could not be confirmed.',executionId:'execution-qa-1'});
    const invalid = await server().get('/diagnostics/invalid-recovery').expect(503);
    expect(invalid.body).toEqual(ordinary.body);
  });
  it('preserves deliberate domain validation and does not reflect unknown route URLs', async () => {
    const validation = await server().get('/diagnostics/validation').expect(400);
    expect(validation.body.message).toBe('Workflow requires a start node.');
    const missing = await server().get('/missing/'+sentinel+'?secret='+sentinel).expect(404);
    expect(missing.body).toEqual({statusCode:404,message:'Resource not found.'});
  });
  it('redacts malformed ordinary JSON before Nest maps the parser error', async () => {
    const response = await server().post('/diagnostics/input')
      .set('Origin', 'http://localhost:3000').set('Content-Type', 'application/json')
      .send('{"name":' + sentinel + '}').expect(400);
    expect(response.body).toEqual({ statusCode: 400, message: 'Invalid request body.' });
    expect(response.text).not.toContain(sentinel);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });
  it('preserves ordinary parser size and encoding statuses without echoing input', async () => {
    const oversized = await server().post('/diagnostics/input').set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: sentinel.repeat(10000) })).expect(413);
    expect(oversized.body).toEqual({ statusCode: 413, message: 'Request is too large.' });
    const unsupported = await server().post('/diagnostics/input').set('Content-Type', 'application/json')
      .set('Content-Encoding', sentinel).send(JSON.stringify({ name: sentinel })).expect(415);
    expect(unsupported.body).toEqual({ statusCode: 415, message: 'Unsupported request content type.' });
    for (const response of [oversized, unsupported]) {
      expect(response.text).not.toContain(sentinel);
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });
  it('rejects unknown DTO fields and invalid values with fixed diagnostics', async () => {
    for (const body of [{ name: 'valid', [sentinel]: sentinel }, { name: { [sentinel]: sentinel } }, { name: 'x' }]) {
      const response = await server().post('/diagnostics/input').send(body).expect(400);
      expect(response.body).toEqual({ statusCode: 400, message: 'Invalid request.' });
      expect(response.text).not.toContain(sentinel);
    }
  });
  it('retains normal JSON and form parsing after rejected input', async () => {
    const json = await server().post('/diagnostics/input').send({ name: 'valid' }).expect(201);
    expect(json.body).toEqual({ ok: true });
    const form = await server().post('/diagnostics/input').type('form').send({ name: 'valid' }).expect(201);
    expect(form.body).toEqual({ ok: true });
  });

});
