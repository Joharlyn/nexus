import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ApiRegistryController } from './api-registry.controller';
import { ApiRegistryService } from './api-registry.service';

@Module({
  imports: [
    PrismaModule,
    IdentityModule,
  ],

  controllers: [ApiRegistryController],

  providers: [ApiRegistryService],
})
export class ApiRegistryModule {}