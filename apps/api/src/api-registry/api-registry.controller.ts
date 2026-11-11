import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';

import { JwtAuthGuard } from '../identity/auth/jwt-auth.guard';
import { ApiRegistryService } from './api-registry.service';
import { CreateApiDto } from './dto/create-api.dto';
import { UpdateApiDto } from './dto/update-api.dto';

interface AuthenticatedRequest extends Request {
  user: {
    sub: string;
    email: string;
  };
}

@UseGuards(JwtAuthGuard)
@Controller('apis')
export class ApiRegistryController {
  constructor(
    private readonly apiRegistryService: ApiRegistryService,
  ) {}

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateApiDto,
  ) {
    return this.apiRegistryService.create(
      request.user.sub,
      dto,
    );
  }

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.apiRegistryService.findAll(
      request.user.sub,
    );
  }

  @Get(':id')
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.apiRegistryService.findOne(
      request.user.sub,
      id,
    );
  }

  @Patch(':id')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateApiDto,
  ) {
    return this.apiRegistryService.update(
      request.user.sub,
      id,
      dto,
    );
  }

  @Delete(':id')
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.apiRegistryService.remove(
      request.user.sub,
      id,
    );
  }
}