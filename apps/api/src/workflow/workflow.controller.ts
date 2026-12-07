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
import { PublishWorkflowVersionDto } from './dto/publish-workflow-version.dto';
import { CreateWorkflowDraftDto } from './dto/create-workflow-draft.dto';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { SaveWorkflowDefinitionDto } from './dto/save-workflow-definition.dto';
import { UpdateWorkflowDefinitionDto } from './dto/update-workflow-definition.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { WorkflowService } from './workflow.service';

interface AuthenticatedRequest extends Request {
  user: {
    sub: string;
    email: string;
  };
}

@UseGuards(JwtAuthGuard)
@Controller('workflows')
export class WorkflowController {
  constructor(
    private readonly workflowService: WorkflowService,
  ) {}

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateWorkflowDto,
  ) {
    return this.workflowService.create(
      request.user.sub,
      dto,
    );
  }

  @Get()
  findAll(
    @Req() request: AuthenticatedRequest,
  ) {
    return this.workflowService.findAll(
      request.user.sub,
    );
  }

  @Get(':id')
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.workflowService.findOne(
      request.user.sub,
      id,
    );
  }

  @Post(
    ':workflowId/versions/:versionId/validate',
  )
  validateDefinition(
    @Req() request: AuthenticatedRequest,
    @Param('workflowId')
    workflowId: string,
    @Param('versionId')
    versionId: string,
    @Body()
    dto: UpdateWorkflowDefinitionDto,
  ) {
    return this.workflowService.validateDefinition(
      request.user.sub,
      workflowId,
      versionId,
      dto,
    );
  }

  @Patch(
    ':workflowId/versions/:versionId/definition',
  )
  updateDefinition(
    @Req() request: AuthenticatedRequest,
    @Param('workflowId')
    workflowId: string,
    @Param('versionId')
    versionId: string,
    @Body()
    dto: SaveWorkflowDefinitionDto,
  ) {
    return this.workflowService.updateDefinition(
      request.user.sub,
      workflowId,
      versionId,
      dto,
    );
  }

  @Post(':workflowId/versions/:versionId/publish')
  publishVersion(
    @Req() request: AuthenticatedRequest,
    @Param('workflowId') workflowId: string,
    @Param('versionId') versionId: string,
    @Body() dto: PublishWorkflowVersionDto,
  ) {
    return this.workflowService.publishVersion(request.user.sub, workflowId, versionId, dto);
  }

  @Post(':workflowId/versions')
  createDraft(
    @Req() request: AuthenticatedRequest,
    @Param('workflowId') workflowId: string,
    @Body() dto: CreateWorkflowDraftDto,
  ) {
    return this.workflowService.createDraft(request.user.sub, workflowId, dto);
  }

  @Patch(':id')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWorkflowDto,
  ) {
    return this.workflowService.update(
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
    return this.workflowService.remove(
      request.user.sub,
      id,
    );
  }
}