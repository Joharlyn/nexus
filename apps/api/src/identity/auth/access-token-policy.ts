import type { JwtModuleOptions, JwtVerifyOptions } from '@nestjs/jwt';

export const ACCESS_TOKEN_ISSUER = 'nexus-identity';
export const ACCESS_TOKEN_AUDIENCE = 'nexus-api';
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const MAX_ACCESS_TOKEN_LENGTH = 4096;

export function accessTokenVerifyOptions(): JwtVerifyOptions {
  return {
    algorithms: ['HS256'],
    issuer: ACCESS_TOKEN_ISSUER,
    audience: ACCESS_TOKEN_AUDIENCE,
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
    ignoreExpiration: false,
    ignoreNotBefore: false,
    clockTolerance: 0,
  };
}

export function createAccessTokenOptions(secret: unknown): JwtModuleOptions {
  if (typeof secret !== 'string' || !secret.trim() || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must contain at least 32 UTF-8 bytes. Use a randomly generated secret.');
  }
  return {
    secret,
    signOptions: {
      algorithm: 'HS256',
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    },
    verifyOptions: accessTokenVerifyOptions(),
  };
}

export interface AccessTokenIdentity {
  sub: string;
  email: string;
}

export function extractAccessToken(authorization: unknown): string | undefined {
  if (typeof authorization !== 'string' || authorization.length > MAX_ACCESS_TOKEN_LENGTH + 7) return;
  const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(authorization);
  return match && match[0] === authorization ? match[1] : undefined;
}

// Call only AFTER cryptographic verification. Types alone cannot validate JWT data.
export function readVerifiedAccessIdentity(payload: unknown, now = Math.floor(Date.now() / 1000)): AccessTokenIdentity | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  const { sub, email, iss, aud, iat, exp, nbf } = payload as Record<string, unknown>;
  if (iss !== ACCESS_TOKEN_ISSUER || aud !== ACCESS_TOKEN_AUDIENCE) return;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128 || /[^A-Za-z0-9_-]/.test(sub)) return;
  if (typeof email !== 'string' || email.length === 0 || email.length > 320 || /\s/u.test(email) || Array.from(email).some(character => { const code = character.charCodeAt(0); return code <= 0x1f || code === 0x7f; })) return;
  if (typeof iat !== 'number' || !Number.isSafeInteger(iat) || iat <= 0 || iat > now) return;
  if (typeof exp !== 'number' || !Number.isSafeInteger(exp) || exp <= now || exp <= iat || exp - iat > ACCESS_TOKEN_TTL_SECONDS) return;
  if (nbf !== undefined && (typeof nbf !== 'number' || !Number.isSafeInteger(nbf) || nbf > now || nbf >= exp)) return;
  // Only identity is propagated. Workspace membership and role are resolved by services.
  return { sub, email };
}
