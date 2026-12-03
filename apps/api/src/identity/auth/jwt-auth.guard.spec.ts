import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';
import {
  ACCESS_TOKEN_ISSUER, ACCESS_TOKEN_AUDIENCE, ACCESS_TOKEN_TTL_SECONDS,
  createAccessTokenOptions, extractAccessToken, readVerifiedAccessIdentity,
} from './access-token-policy';

const secret = 'synthetic-jwt-guard-fixture-key-only-2026';
const jwt = new JwtService(createAccessTokenOptions(secret));
const guard = new JwtAuthGuard(jwt);
const user = { sub: 'user-a', email: 'fixture@example.test' };
const claims = () => {
  const iat = Math.floor(Date.now() / 1000);
  return { ...user, iss: ACCESS_TOKEN_ISSUER, aud: ACCESS_TOKEN_AUDIENCE, iat, exp: iat + ACCESS_TOKEN_TTL_SECONDS };
};
// Synthetic tokens only: construct signed malformed claims that sign() might refuse.
function signed(payload: unknown): string {
  const h = Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${signature}`;
}
function requestContext(authorization: unknown) {
  const req: { headers: { authorization: unknown }; user?: unknown } = { headers: { authorization } };
  const context = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
  return { req, context };
}
async function denied(token: string) {
  const { req, context } = requestContext(`Bearer ${token}`);
  req.user = {sub:'stale'};
  await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  expect(req.user).toBeUndefined();
}

describe('JWT access token security', () => {
  it('issues and verifies HS256 access tokens with a 15 minute lifetime', async () => {
    const token = await jwt.signAsync(user);
    const decoded = jwt.decode(token);
    expect(decoded).toMatchObject({ ...user, iss: ACCESS_TOKEN_ISSUER, aud: ACCESS_TOKEN_AUDIENCE });
    expect(decoded.exp - decoded.iat).toBe(900);
    expect(JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()).alg).toBe('HS256');
    const {req,context} = requestContext(`Bearer ${token}`);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toEqual(user);
  });
  it('rejects missing, short or blank signing secrets without echoing them', () => {
    for (const value of [undefined, null, 42, 'short', ' '.repeat(40)]) {
      expect(() => createAccessTokenOptions(value)).toThrow('JWT_SECRET must contain at least 32 UTF-8 bytes.');
    }
    expect(createAccessTokenOptions('a'.repeat(32)).secret).toBe('a'.repeat(32));
  });
  it('rejects malformed and oversized authorization headers', async () => {
    for (const value of [undefined, ['Bearer a.b.c'], 'Basic a.b.c', 'Bearer a.b.c extra', 'Bearer a.b.c\n', 'Bearer  a.b.c', 'Bearer a.b.', `Bearer ${'a'.repeat(4096)}.b.c`]) {
      const {context} = requestContext(value);
      expect(extractAccessToken(value)).toBeUndefined();
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    }
    expect(extractAccessToken('bearer a.b.c')).toBe('a.b.c');
  });
  it('rejects a wrong signature and a modified signed payload', async () => {
    const wrong = new JwtService(createAccessTokenOptions('another-synthetic-key-not-the-same-2026'));
    await denied(wrong.sign(user));
    const [h,,s] = jwt.sign(user).split('.');
    await denied(`${h}.${Buffer.from(JSON.stringify({...claims(),sub:'other'})).toString('base64url')}.${s}`);
  });
  it('rejects a different HMAC algorithm even with the correct key', async () => {
    await denied(jwt.sign(user,{algorithm:'HS384'}));
  });
  it('rejects missing or wrong issuer and audience, including audience arrays', async () => {
    for (const patch of [{iss:undefined},{iss:'other'},{aud:undefined},{aud:'other'},{aud:[ACCESS_TOKEN_AUDIENCE,'other']}]) await denied(signed({...claims(),...patch}));
  });
  it('rejects missing, blank, non-string and invalid subjects', async () => {
    for (const sub of [undefined,null,123,'',' ', 'user a', 'user\n', 'a'.repeat(129)]) await denied(signed({...claims(),sub}));
  });
  it('rejects invalid email identity fields', async () => {
    for (const email of [undefined,null,123,'',' ', 'a b', 'a'.repeat(321)]) await denied(signed({...claims(),email}));
  });
  it('rejects missing, expired, noninteger and excessive expiration', async () => {
    const c = claims();
    for (const exp of [undefined,c.iat-1,c.iat,c.iat+900.5,c.iat+901,'123']) await denied(signed({...c,exp}));
  });
  it('rejects missing, malformed or future issued-at claims', async () => {
    const c = claims();
    for (const iat of [undefined,0,c.iat+60,c.iat-0.5,'123']) await denied(signed({...c,iat}));
  });
  it('rejects a future not-before claim', async () => {
    const c=claims(); await denied(signed({...c,nbf:c.iat+60}));
  });
  it('propagates only verified identity and not workspace or role claims', async () => {
    const {req,context} = requestContext(`Bearer ${signed({...claims(),role:'OWNER',workspaceId:'other'})}`);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toEqual(user);
    expect(readVerifiedAccessIdentity(null)).toBeUndefined();
  });
});
