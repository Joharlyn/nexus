import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Header,
  HttpCode,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { LoginDto } from '../dto/login.dto';
import { RegisterDto } from '../dto/register.dto';
import { IdentityService } from '../identity.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LimitAuthentication } from './authentication-rate-limit.guard';
import { allowsBrowserSessionRequest, BROWSER_SESSION_HEADER, readBrowserSessionPolicy, serializeSessionCookie } from './browser-session-policy';

interface AuthenticatedRequest extends Request {
  user: {
    sub: string;
    email: string;
  };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly identityService: IdentityService) {}

  @LimitAuthentication('register')
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.identityService.register(dto);
  }

  @Header('Cache-Control', 'no-store')
  @LimitAuthentication('login')
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.identityService.login(dto);
  }

  @LimitAuthentication('login')
  @Post('session')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async createSession(@Body() dto: LoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    const policy = readBrowserSessionPolicy();
    if (!allowsBrowserSessionRequest(policy, 'POST', request.headers.origin, request.headers[BROWSER_SESSION_HEADER])) {
      throw new ForbiddenException('Browser session request denied.');
    }
    const { accessToken } = await this.identityService.login(dto);
    response.setHeader('Set-Cookie', serializeSessionCookie(policy, accessToken));
  }

  // Clearing the browser cookie must work even if the token is already expired.
  @Delete('session')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  clearSession(@Req() request: Request, @Res({ passthrough: true }) response: Response): void {
    const policy = readBrowserSessionPolicy();
    if (!allowsBrowserSessionRequest(policy, 'DELETE', request.headers.origin, request.headers[BROWSER_SESSION_HEADER])) {
      throw new ForbiddenException('Browser session request denied.');
    }
    response.setHeader('Set-Cookie', serializeSessionCookie(policy));
  }

  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  @Get('me')
  getProfile(@Req() request: AuthenticatedRequest) {
    return this.identityService.getProfile(request.user.sub);
  }
}