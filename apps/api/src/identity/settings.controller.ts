import { Body, Controller, Header, HttpCode, Patch, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { UpdateDisplayNameDto } from './dto/update-display-name.dto';
import { SettingsService } from './settings.service';

type AuthenticatedRequest = Request & { user: { sub: string; email: string } };

@Controller('settings')
@UseGuards(JwtAuthGuard)
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Patch('account')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async updateAccount(@Req() request: AuthenticatedRequest, @Body() dto: UpdateDisplayNameDto): Promise<void> {
    await this.settings.updateAccount(request.user.sub, dto.name);
  }

  @Patch('workspace')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async updateWorkspace(@Req() request: AuthenticatedRequest, @Body() dto: UpdateDisplayNameDto): Promise<void> {
    await this.settings.updateWorkspace(request.user.sub, dto.name);
  }
}
