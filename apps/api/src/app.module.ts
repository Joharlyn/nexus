import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { IdentityModule } from './identity/identity.module';
import { WorkspaceModule } from './workspace/workspace.module';
import { ApiRegistryModule } from './api-registry/api-registry.module';
import { WorkflowModule } from './workflow/workflow.module';
import { ExecutionModule } from './execution/execution.module';
import { ObservabilityModule } from './observability/observability.module';

@Module({
  imports: [IdentityModule, WorkspaceModule, ApiRegistryModule, WorkflowModule, ExecutionModule, ObservabilityModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
