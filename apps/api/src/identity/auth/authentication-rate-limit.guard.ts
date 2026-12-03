import { applyDecorators, HttpException, HttpStatus, Injectable, ServiceUnavailableException, SetMetadata, UseGuards } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AuthenticationRateLimiter } from './authentication-rate-limit';
import type { AuthenticationScope } from './authentication-rate-limit';

const AUTH_RATE_SCOPE = 'nexus:authentication-rate-scope';

@Injectable()
export class AuthenticationRateLimitGuard implements CanActivate {
  constructor(private readonly limiter: AuthenticationRateLimiter, private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const scope = this.reflector.get<AuthenticationScope>(AUTH_RATE_SCOPE, context.getHandler());
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const address = request.socket.remoteAddress;
    if (!address || (scope !== 'login' && scope !== 'register')) {
      throw new ServiceUnavailableException('Authentication is temporarily unavailable.');
    }
    const body: unknown = request.body;
    const email = body && typeof body === 'object' && Object.hasOwn(body, 'email')
      ? (body as Record<string, unknown>).email : undefined;
    let decision: ReturnType<AuthenticationRateLimiter['reserve']>;
    try {
      // No X-Forwarded-For, Forwarded or user-asserted identity is trusted.
      decision = this.limiter.reserve(scope, address, email);
    } catch {
      throw new ServiceUnavailableException('Authentication is temporarily unavailable.');
    }
    if (!decision.allowed) {
      response.setHeader('Retry-After', String(decision.retryAfter));
      throw new HttpException('Too many authentication attempts. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}

export function LimitAuthentication(scope: AuthenticationScope) {
  return applyDecorators(SetMetadata(AUTH_RATE_SCOPE, scope), UseGuards(AuthenticationRateLimitGuard));
}
