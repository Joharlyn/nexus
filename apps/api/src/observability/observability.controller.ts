import { BadRequestException, Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../identity/auth/jwt-auth.guard';
import { ObservabilityService } from './observability.service';

interface AuthenticatedRequest extends Request {
  user: { sub: string; email: string };
}

@UseGuards(JwtAuthGuard)
@Controller('observability')
export class ObservabilityController {
  constructor(private readonly observabilityService: ObservabilityService) {}

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  getSummary(@Req() request: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    if (Object.keys(query).some(key => key !== 'range')) {
      throw new BadRequestException('Only the range query parameter is supported.');
    }
    return this.observabilityService.getSummary(request.user.sub, query.range);
  }
}
