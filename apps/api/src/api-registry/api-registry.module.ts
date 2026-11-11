import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ApiEndpointsController } from './api-endpoints.controller';
import { ApiEndpointsService } from './api-endpoints.service';
import { ApiRegistryController } from './api-registry.controller';
import { ApiRegistryService } from './api-registry.service';

@Module({
  imports: [
    PrismaModule,
    IdentityModule,
  ],
  controllers: [
    ApiRegistryController,
    ApiEndpointsController,
  ],
  providers: [
    ApiRegistryService,
    ApiEndpointsService,
  ],
})
export class ApiRegistryModule {}