import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { AbstractHttpAdapter } from '@nestjs/core';
import type { Request, Response } from 'express';
import { CredentialExceptionFilter, readExternalStatus } from './credentials/credential-exception.filter';
import { ExecutionQueueOutcomeUnconfirmedException } from './execution/execution-queue-outcome.exception';

const authMessages: Readonly<Record<number, string>> = Object.freeze({
  400: 'Invalid authentication request.',
  401: 'Invalid credentials or session.',
  403: 'Authentication request denied.',
  404: 'Resource not found.',
  409: 'Registration conflicts with an existing user.',
  413: 'Authentication request is too large.',
  415: 'Unsupported authentication request content type.',
  429: 'Too many authentication attempts. Try again later.',
  503: 'Authentication is temporarily unavailable.',
});
const genericMessages: Readonly<Record<number, string>> = Object.freeze({
  400: 'Invalid request.', 401: 'Authentication is required.', 403: 'Access denied.',
  404: 'Resource not found.', 409: 'Request conflict.', 413: 'Request is too large.',
  415: 'Unsupported request content type.', 429: 'Too many requests.',
  503: 'Service temporarily unavailable.',
});

/** HTTP error boundary. Never log raw exceptions at this boundary. */
@Catch()
export class ApiExceptionFilter extends CredentialExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);
  constructor(private readonly httpAdapter: AbstractHttpAdapter) { super(httpAdapter); }

  override catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') { super.catch(exception, host); return; }
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const path = (request.originalUrl || request.url || '').split('?', 1)[0];
    // Preserve the established credential response contract.
    if (/^\/credentials(?:\/|$)/i.test(path)) { super.catch(exception, host); return; }
    const auth = /^\/auth(?:\/|$)/i.test(path);
    const typed = exception instanceof HttpException;
    let status = typed ? exception.getStatus() : readExternalStatus(exception) ?? 500;
    if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;
    // Keep intentional non-sensitive domain 4xx diagnostics. Unknown exceptions,
    // sensitive auth requests, 404 URL echoes and server failures are projected.
    if (!auth && typed && status < 500 && status !== 404) {
      super.catch(exception, host); return;
    }
    if (this.httpAdapter.isHeadersSent(response)) { this.httpAdapter.end(response); return; }
    this.httpAdapter.setHeader(response, 'Cache-Control', 'no-store');
    if (status >= 500) this.logger.error(`HTTP server failure (${status}).`);
    if (!auth && status === 503 && exception instanceof ExecutionQueueOutcomeUnconfirmedException &&
        /^[A-Za-z0-9_-]{1,128}$/.test(exception.executionId)) {
      // Explicitly project only the safe recovery contract; no cause or stack.
      this.httpAdapter.reply(response, { message: 'The execution queue outcome could not be confirmed.',
        executionId: exception.executionId }, status);
      return;
    }
    const message = (auth ? authMessages[status] : genericMessages[status]) ??
      (auth ? 'Authentication request failed.' : status >= 500 ? 'Internal server error.' : 'Request failed.');
    this.httpAdapter.reply(response, { statusCode: status, message }, status);
  }
}
