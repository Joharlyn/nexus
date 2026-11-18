import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { PrismaModule } from '../prisma/prisma.module';

import { ExecutionController } from './execution.controller';
import { ExecutionQueueService } from './execution-queue.service';
import { ExecutionService } from './execution.service';

@Module({
  imports: [
    PrismaModule,
    IdentityModule,
  ],

  controllers: [
    ExecutionController,
  ],

  providers: [
    ExecutionService,
    ExecutionQueueService,
  ],
})
export class ExecutionModule {}