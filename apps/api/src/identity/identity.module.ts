import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';

import { PrismaModule } from '../prisma/prisma.module';
import { AuthController } from './auth/auth.controller';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { IdentityService } from './identity.service';
import { AuthenticationRateLimiter } from './auth/authentication-rate-limit';
import { AuthenticationRateLimitGuard } from './auth/authentication-rate-limit.guard';
import { createAccessTokenOptions } from './auth/access-token-policy';

@Module({
  imports: [
    PrismaModule,

    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        createAccessTokenOptions(configService.getOrThrow<unknown>('JWT_SECRET')),
    }),
  ],

  controllers: [AuthController, SettingsController],

  providers: [
    IdentityService,
    SettingsService,
    JwtAuthGuard,
    AuthenticationRateLimitGuard,
    { provide: AuthenticationRateLimiter, useFactory: () => new AuthenticationRateLimiter() },
  ],

  exports: [
    JwtModule,
    JwtAuthGuard,
  ],
})
export class IdentityModule {}