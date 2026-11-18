import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Request } from 'express';

import { JwtAuthGuard } from '../identity/auth/jwt-auth.guard';
import { CreateExecutionDto } from './dto/create-execution.dto';
import { ExecutionService } from './execution.service';

interface AuthenticatedRequest extends Request {
  user: {
    sub: string;
    email: string;
  };
}

@UseGuards(JwtAuthGuard)
@Controller('executions')
export class ExecutionController {
  constructor(
    private readonly executionService: ExecutionService,
  ) {}

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateExecutionDto,
  ) {
    return this.executionService.create(
      request.user.sub,
      dto,
    );
  }

  @Get()
  findAll(
    @Req() request: AuthenticatedRequest,
  ) {
    return this.executionService.findAll(
      request.user.sub,
    );
  }

  @Get(':id')
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.executionService.findOne(
      request.user.sub,
      id,
    );
  }
}