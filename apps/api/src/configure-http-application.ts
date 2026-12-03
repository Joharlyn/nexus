import { BadRequestException, HttpException, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Express, Request, Response, NextFunction } from 'express';
import type { Server } from 'node:http';
import { configureHttpServerLimits } from './http-server-policy';
import { ApiExceptionFilter } from './api-exception.filter';
import { readExternalStatus } from './credentials/credential-exception.filter';
import { BROWSER_SESSION_HEADER, readBrowserSessionPolicy } from './identity/auth/browser-session-policy';

/** Shared by the production bootstrap and HTTP integration tests. */
export function configureHttpApplication(app: INestApplication): void {
  app.useGlobalFilters(new ApiExceptionFilter(app.get(HttpAdapterHost).httpAdapter));

  const browserPolicy = readBrowserSessionPolicy();
  const express = app.getHttpAdapter().getInstance() as Express;
  express.disable('x-powered-by');
  // Never trust client-supplied forwarding headers in the local deployment.
  express.set('trust proxy', false);
  configureHttpServerLimits(app.getHttpServer() as Server);
  // Authenticated API responses must not be stored by shared or browser caches.
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    // This API serves data, not interactive HTML; the web app has a separate policy.
    response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    next();
  });
  app.enableCors({
    origin: browserPolicy.origin,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', BROWSER_SESSION_HEADER],
  });

  // Install the adapter's normal parsers before the error middleware. Nest's
  // Express adapter skips its default registration when these parsers are present.
  // Intercept parser exceptions before Nest converts SyntaxError into a 400.
  app.getHttpAdapter().registerParserMiddleware(undefined, false);
  express.use((error: unknown, _request: Request, _response: Response, next: NextFunction) => {
    const status = readExternalStatus(error) ?? 500;
    const message = status === 400 ? 'Invalid request body.'
      : status === 413 ? 'Request is too large.'
      : status === 415 ? 'Unsupported request content type.'
      : status >= 500 ? 'Internal server error.' : 'Request failed.';
    // Do not attach the original exception, request data or parser excerpt.
    next(new HttpException({ statusCode: status, message }, status));
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      validationError: { target: false, value: false },
      // Unknown property names and validator messages can contain submitted data.
      exceptionFactory: () => new BadRequestException({ statusCode: 400, message: 'Invalid request.' }),
    }),
  );
}
