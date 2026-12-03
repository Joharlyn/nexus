import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import {
  accessTokenVerifyOptions,
  extractAccessToken,
  readVerifiedAccessIdentity,
} from './access-token-policy';
import type { AccessTokenIdentity } from './access-token-policy';
import { allowsBrowserSessionRequest, readBrowserSessionPolicy, readSessionCookie, BROWSER_SESSION_HEADER } from './browser-session-policy';

type AuthenticatedRequest = Request & { user?: AccessTokenIdentity };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    delete request.user;
    let token = extractAccessToken(request.headers.authorization);
    if (request.headers.cookie !== undefined) {
      const policy = readBrowserSessionPolicy();
      const cookie = readSessionCookie(request.headers.cookie, policy);
      if (cookie.present) {
        // Never choose between two identities or fall back after malformed cookie auth.
        if (request.headers.authorization !== undefined || !cookie.token) {
          throw new UnauthorizedException('Authentication required.');
        }
        if (!allowsBrowserSessionRequest(policy, request.method, request.headers.origin, request.headers[BROWSER_SESSION_HEADER])) {
          throw new ForbiddenException('Browser session request denied.');
        }
        token = cookie.token;
      }
    }
    if (!token) throw new UnauthorizedException('Authentication required.');

    try {
      const payload = await this.jwtService.verifyAsync<Record<string, unknown>>(
        token, accessTokenVerifyOptions(),
      );
      const identity = readVerifiedAccessIdentity(payload);
      if (!identity) throw new UnauthorizedException();
      request.user = identity;
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token.');
    }
  }
}
