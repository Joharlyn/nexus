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
import { ApiEndpointsService } from './api-endpoints.service';
import { CreateApiEndpointDto } from './dto/create-api-endpoint.dto';
import { UpdateApiEndpointDto } from './dto/update-api-endpoint.dto';

interface AuthenticatedRequest extends Request {
  user: {
    sub: string;
    email: string;
  };
}

@UseGuards(JwtAuthGuard)
@Controller('apis/:apiId/endpoints')
export class ApiEndpointsController {
  constructor(
    private readonly apiEndpointsService: ApiEndpointsService,
  ) {}

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Param('apiId') apiId: string,
    @Body() dto: CreateApiEndpointDto,
  ) {
    return this.apiEndpointsService.create(
      request.user.sub,
      apiId,
      dto,
    );
  }

  @Get()
  findAll(
    @Req() request: AuthenticatedRequest,
    @Param('apiId') apiId: string,
  ) {
    return this.apiEndpointsService.findAll(
      request.user.sub,
      apiId,
    );
  }

  @Get(':endpointId')
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('apiId') apiId: string,
    @Param('endpointId') endpointId: string,
  ) {
    return this.apiEndpointsService.findOne(
      request.user.sub,
      apiId,
      endpointId,
    );
  }

  @Patch(':endpointId')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('apiId') apiId: string,
    @Param('endpointId') endpointId: string,
    @Body() dto: UpdateApiEndpointDto,
  ) {
    return this.apiEndpointsService.update(
      request.user.sub,
      apiId,
      endpointId,
      dto,
    );
  }

  @Delete(':endpointId')
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('apiId') apiId: string,
    @Param('endpointId') endpointId: string,
  ) {
    return this.apiEndpointsService.remove(
      request.user.sub,
      apiId,
      endpointId,
    );
  }
}