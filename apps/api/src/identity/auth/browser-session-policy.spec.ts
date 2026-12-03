import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import type { IdentityService } from '../identity.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './jwt-auth.guard';
import { createAccessTokenOptions } from './access-token-policy';
import { allowsBrowserSessionRequest, BROWSER_SESSION_HEADER, readBrowserSessionPolicy, readSessionCookie, serializeSessionCookie } from './browser-session-policy';

const local = readBrowserSessionPolicy({NODE_ENV:'test'});
const secure = readBrowserSessionPolicy({NODE_ENV:'production',NEXUS_WEB_ORIGIN:'https://app.example.test'});
const jwt = new JwtService(createAccessTokenOptions('synthetic-browser-session-fixture-key-only'));
const identity = {sub:'user-a',email:'fixture@example.test'};
const dto = {email:identity.email,password:'synthetic-password'};
const browserHeaders = {origin:local.origin,[BROWSER_SESSION_HEADER]:'1'};
function request(headers: Record<string, unknown>, method = 'GET') {
  const req = {headers, method, user: undefined as unknown};
  const context = {switchToHttp: () => ({getRequest: () => req})} as unknown as ExecutionContext;
  return {req,context};
}
function controller() {
  const login = jest.fn(async () => ({accessToken: jwt.sign(identity)}));
  const auth = new AuthController({login} as unknown as IdentityService);
  const setHeader = jest.fn();
  const response = {setHeader} as unknown as Response;
  return {auth,login,setHeader,response};
}
const oldEnv = {NODE_ENV:process.env.NODE_ENV,NEXUS_WEB_ORIGIN:process.env.NEXUS_WEB_ORIGIN};
beforeEach(() => {process.env.NODE_ENV='test'; delete process.env.NEXUS_WEB_ORIGIN;});
afterEach(() => {
  for (const [key,value] of Object.entries(oldEnv)) {
    if (value === undefined) delete process.env[key]; else process.env[key]=value;
  }
});

describe('Browser session policy and guard', () => {
  it('allows only explicit local development/test or an exact HTTPS origin', () => {
    expect(local).toEqual({origin:'http://localhost:3000',secure:false,cookieName:'nexus_session'});
    expect(secure).toEqual({origin:'https://app.example.test',secure:true,cookieName:'__Host-nexus_session'});
    for(const origin of [undefined,'*','http://localhost:3000','https://app.example.test/','https://app.example.test/path','https://user:pass@app.example.test','null']) {
      expect(() => readBrowserSessionPolicy({NODE_ENV:'production',NEXUS_WEB_ORIGIN:origin})).toThrow('NEXUS_WEB_ORIGIN');
    }
    expect(() => readBrowserSessionPolicy({})).toThrow('NEXUS_WEB_ORIGIN');
    expect(() => readBrowserSessionPolicy({NODE_ENV:'development',NEXUS_WEB_ORIGIN:'http://127.0.0.1:3000'})).toThrow('NEXUS_WEB_ORIGIN');
  });
  it('serializes a host-only HttpOnly strict secure cookie with bounded lifetime and matching deletion', () => {
    const token=jwt.sign(identity);
    expect(serializeSessionCookie(secure,token)).toBe(`__Host-nexus_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=900; Secure`);
    expect(serializeSessionCookie(secure)).toBe('__Host-nexus_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Secure');
    expect(serializeSessionCookie(local,token)).not.toContain('Secure');
    expect(() => serializeSessionCookie(local,'a.b.c; injected=1')).toThrow('Invalid session token');
  });
  it('parses only the exact cookie and fails closed on duplicate, malformed or excessive values', () => {
    expect(readSessionCookie('other=a; nexus_session=a.b.c',local)).toEqual({present:true,token:'a.b.c'});
    expect(readSessionCookie('other=a; __Host-nexus_session=a.b.c',local)).toEqual({present:false});
    for(const raw of ['nexus_session=a.b.c; nexus_session=d.e.f','nexus_session=','nexus_session','nexus_session=a%2Eb.c','nexus_session=a.b.c=','x'.repeat(8193)]) {
      expect(readSessionCookie(raw,local)).toMatchObject({present:true});
      expect(readSessionCookie(raw,local).token).toBeUndefined();
    }
  });
  it('requires custom header and exact mutation origin, permitting absent origin only for safe reads', () => {
    for(const method of ['POST','PATCH','PUT','DELETE']) {
      expect(allowsBrowserSessionRequest(local,method,local.origin,'1')).toBe(true);
      for(const origin of [undefined,'null','http://localhost:3002','https://evil.example']) expect(allowsBrowserSessionRequest(local,method,origin,'1')).toBe(false);
    }
    expect(allowsBrowserSessionRequest(local,'GET',undefined,'1')).toBe(true);
    expect(allowsBrowserSessionRequest(local,'GET','https://evil.example','1')).toBe(false);
    for(const header of [undefined,'0',['1'],'1, 1']) expect(allowsBrowserSessionRequest(local,'GET',local.origin,header)).toBe(false);
  });
  it('authenticates a valid signed cookie without propagating workspace claims', async () => {
    const guard=new JwtAuthGuard(jwt);
    const {req,context}=request({...browserHeaders,cookie:`nexus_session=${jwt.sign({...identity,role:'OWNER'})}`},'POST');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toEqual(identity);
  });
  it('rejects cross-origin and headerless cookie requests before granting identity', async () => {
    const guard=new JwtAuthGuard(jwt);
    const cookie=`nexus_session=${jwt.sign(identity)}`;
    for(const headers of [{cookie},{cookie,origin:'https://evil.example',[BROWSER_SESSION_HEADER]:'1'},{cookie,[BROWSER_SESSION_HEADER]:'1'}]) {
      const {req,context}=request(headers,'POST');
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
      expect(req.user).toBeUndefined();
    }
  });
  it('rejects expired, wrongly signed and malformed cookies and ambiguous authentication', async () => {
    const guard=new JwtAuthGuard(jwt);
    const wrong=new JwtService(createAccessTokenOptions('another-synthetic-browser-session-test-key'));
    for(const cookie of [`nexus_session=${jwt.sign(identity,{expiresIn:-1})}`,`nexus_session=${wrong.sign(identity)}`,'nexus_session=bad','nexus_session=a.b.c; nexus_session=d.e.f']) {
      await expect(guard.canActivate(request({...browserHeaders,cookie}).context)).rejects.toBeInstanceOf(UnauthorizedException);
    }
    const token=jwt.sign(identity);
    await expect(guard.canActivate(request({...browserHeaders,cookie:`nexus_session=${token}`,authorization:`Bearer ${token}`}).context)).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('preserves explicit bearer clients with no session cookie', async () => {
    const guard=new JwtAuthGuard(jwt);
    const {req,context}=request({authorization:`Bearer ${jwt.sign(identity)}`,cookie:'other=value'},'POST');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toEqual(identity);
  });
  it('sets cookie on session login without returning token or profile in JSON', async () => {
    const {auth,login,setHeader,response}=controller();
    await expect(auth.createSession(dto,request(browserHeaders,'POST').req as unknown as Request,response)).resolves.toBeUndefined();
    expect(login).toHaveBeenCalledWith(dto);
    expect(setHeader).toHaveBeenCalledWith('Set-Cookie',expect.stringMatching(/^nexus_session=.+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=900$/));
  });
  it('rejects login CSRF before calling identity service', async () => {
    const {auth,login,setHeader,response}=controller();
    await expect(auth.createSession(dto,request({origin:'https://evil.example',[BROWSER_SESSION_HEADER]:'1'},'POST').req as unknown as Request,response)).rejects.toBeInstanceOf(ForbiddenException);
    expect(login).not.toHaveBeenCalled(); expect(setHeader).not.toHaveBeenCalled();
  });
  it('does not issue cookie after a failed login', async () => {
    const {auth,login,setHeader,response}=controller();
    login.mockRejectedValueOnce(new UnauthorizedException());
    await expect(auth.createSession(dto,request(browserHeaders,'POST').req as unknown as Request,response)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(setHeader).not.toHaveBeenCalled();
  });
  it('clears cookie without needing a live token but rejects logout CSRF', () => {
    const {auth,setHeader,response}=controller();
    expect(() => auth.clearSession(request({},'DELETE').req as unknown as Request,response)).toThrow(ForbiddenException);
    expect(setHeader).not.toHaveBeenCalled();
    auth.clearSession(request(browserHeaders,'DELETE').req as unknown as Request,response);
    expect(setHeader).toHaveBeenCalledWith('Set-Cookie','nexus_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
  });
});
