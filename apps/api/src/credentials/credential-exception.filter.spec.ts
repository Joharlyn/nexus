import { Body, Controller, ForbiddenException, HttpException, INestApplication, Post, ServiceUnavailableException } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CredentialExceptionFilter } from './credential-exception.filter';

const sentinel = 'synthetic-parser-secret-37';
@Controller()
class FixtureController {
  @Post('credentials') create(@Body() body: unknown) { return { accepted: !!body }; }
  @Post('credentials/denied') denied() { throw new ForbiddenException(sentinel); }
  @Post('credentials/unavailable') unavailable() { throw new ServiceUnavailableException(sentinel); }
  @Post('credentials/unexpected') unexpected() { throw new Error(sentinel); }
  @Post('credentials/inherited-status') inheritedStatus() {
    const error = new Error(sentinel);
    const prototype = Object.create(Error.prototype);
    Object.defineProperties(prototype, { status: { value: 413 }, statusCode: { value: 413 } });
    throw Object.setPrototypeOf(error, prototype);
  }
  @Post('credentials/status-only') statusOnly() {
    throw Object.assign(new Error(sentinel), { status: 413 });
  }
  @Post('public-test') ordinary() { throw new HttpException('ordinary diagnostic', 400); }
}

describe('Credential exception boundary (HTTP)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [FixtureController] }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalFilters(new CredentialExceptionFilter(app.get(HttpAdapterHost).httpAdapter));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });

  it('does not reflect a malformed JSON body rejected before controller invocation', async () => {
    const response = await request(app.getHttpServer()).post('/credentials')
      .set('Content-Type', 'application/json').send('{"token":"' + sentinel + '", broken}').expect(400);
    expect(response.body).toEqual({statusCode: 400, message: 'Invalid credential request.'});
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toContain(sentinel);
  });
  it('rejects an oversized JSON body without exposing any of it', async () => {
    const response = await request(app.getHttpServer()).post('/credentials')
      .set('Content-Type', 'application/json').send(JSON.stringify({token: sentinel.repeat(10000)})).expect(413);
    expect(response.body).toEqual({statusCode: 413, message: 'Credential request is too large.'});
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toContain(sentinel);
  });
  it('recognizes parser-style inherited status without reflecting the error', async () => {
    const response = await request(app.getHttpServer()).post('/credentials/inherited-status').expect(413);
    expect(response.body).toEqual({statusCode: 413, message: 'Credential request is too large.'});
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toContain(sentinel);
  });
  it('recognizes an external error with only status', async () => {
    const response = await request(app.getHttpServer()).post('/credentials/status-only').expect(413);
    expect(response.body).toEqual({statusCode: 413, message: 'Credential request is too large.'});
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toContain(sentinel);
  });
  it('preserves authorization status without reflecting exception contents', async () => {
    const response = await request(app.getHttpServer()).post('/credentials/denied').expect(403);
    expect(response.body).toEqual({statusCode: 403, message: 'Workspace owner access is required.'});
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it('preserves service unavailable status with a static message', async () => {
    const response = await request(app.getHttpServer()).post('/credentials/unavailable').expect(503);
    expect(response.text).not.toContain(sentinel);
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it('does not return unknown exception details or a request URL', async () => {
    const response = await request(app.getHttpServer()).post('/credentials/unexpected?value=' + sentinel).expect(500);
    expect(response.body).toEqual({statusCode: 500, message: 'Credential request failed.'});
    expect(response.text).not.toContain(sentinel);
  });
  it('delegates ordinary non-credential route errors to Nest', async () => {
    const response = await request(app.getHttpServer()).post('/public-test').expect(400);
    expect(response.body.message).toBe('ordinary diagnostic');
  });
});
