import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { PrismaModule } from '../prisma/prisma.module';
import { WorkflowController } from './workflow.controller';
import { WorkflowService } from './workflow.service';

@Module({
  imports: [
    PrismaModule,
    IdentityModule,
  ],
  controllers: [
    WorkflowController,
  ],
  providers: [
    WorkflowService,
  ],
  exports: [
    WorkflowService,
  ],
})
export class WorkflowModule {}