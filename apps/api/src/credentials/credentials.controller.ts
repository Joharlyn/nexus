import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../identity/auth/jwt-auth.guard';
import { CredentialsService } from './credentials.service';

type AuthenticatedRequest = Request & { user: { sub: string; email: string } };

@UseGuards(JwtAuthGuard)
@Controller('credentials')
export class CredentialsController {
  constructor(private readonly credentials: CredentialsService) {}

  // Body is intentionally unknown: shared exact-shape validators reject unknown
  // fields with static messages rather than class-validator echoing secret data.
  @Post()
  @Header('Cache-Control', 'no-store')
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.credentials.create(request.user.sub, body);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  findAll(@Req() request: AuthenticatedRequest, @Query('apiId') apiId?: unknown) {
    return this.credentials.findAll(request.user.sub, apiId);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  findOne(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.credentials.findOne(request.user.sub, id);
  }

  @Patch(':id/secret')
  @Header('Cache-Control', 'no-store')
  replaceSecret(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.credentials.replaceSecret(request.user.sub, id, body);
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  remove(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.credentials.remove(request.user.sub, id);
  }
}
