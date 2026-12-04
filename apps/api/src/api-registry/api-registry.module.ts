import { Module } from '@nestjs/common';
import { createSecureHttpTransport, readOutboundPolicy } from '@nexus/secure-http';
import { EndpointTestService, ENDPOINT_TEST_TRANSPORT } from './endpoint-test.service';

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
    EndpointTestService,
    { provide: ENDPOINT_TEST_TRANSPORT, useFactory: () => createSecureHttpTransport(readOutboundPolicy(
      process.env.NODE_ENV, process.env.NEXUS_ALLOW_LOCAL_TEST_HTTP,
    )) },
  ],
})
export class ApiRegistryModule {}
