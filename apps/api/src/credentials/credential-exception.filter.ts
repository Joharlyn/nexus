import { ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { AbstractHttpAdapter, BaseExceptionFilter } from '@nestjs/core';
import type { Request, Response } from 'express';

// http-errors may define status/statusCode on the error prototype rather than
// on the individual instance. Read data descriptors without invoking getters.
export function readExternalStatus(exception: unknown): number | undefined {
  if (!exception || typeof exception !== 'object') return undefined;
  function readField(field: string): number | null | undefined {
    let current: object | null = exception as object;
    for (let depth = 0; current !== null && depth < 8; depth++) {
      const descriptor = Object.getOwnPropertyDescriptor(current, field);
      if (descriptor) {
        const value = descriptor.value;
        return 'value' in descriptor && typeof value === 'number' &&
          Number.isInteger(value) && value >= 400 && value <= 599 ? value : null;
      }
      current = Object.getPrototypeOf(current) as object | null;
    }
    return current === null ? undefined : null;
  }
  try {
    const code = readField('statusCode');
    const status = readField('status');
    if (code === null || status === null ||
        (code !== undefined && status !== undefined && code !== status)) return undefined;
    return code ?? status;
  } catch {
    return undefined;
  }
}

/** Credential endpoints are write-only: do not reflect parser excerpts, DTO values,
 * raw database exceptions, stacks or request URLs in error responses or logs. */
@Catch()
export class CredentialExceptionFilter extends BaseExceptionFilter {
  constructor(private readonly adapter: AbstractHttpAdapter) { super(adapter); }

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') { super.catch(exception, host); return; }
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const path = (request.originalUrl || request.url || '').split('?', 1)[0];
    if (!/^\/credentials(?:\/|$)/i.test(path)) { super.catch(exception, host); return; }
    const response = http.getResponse<Response>();
    // Nest may pass through an Express http-errors object for parser failures (e.g. 413).
    let status = exception instanceof HttpException ? exception.getStatus()
      : readExternalStatus(exception) ?? 500;
    if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;
    const messages: Record<number, string> = {
      400: 'Invalid credential request.', 401: 'Authentication is required.',
      403: 'Workspace owner access is required.', 404: 'Credential or API not found.',
      409: 'Credential conflict. Refresh and try again.', 413: 'Credential request is too large.',
      415: 'Unsupported credential request content type.', 429: 'Too many requests.',
      503: 'Credential service is unavailable.',
    };
    if (this.adapter.isHeadersSent(response)) { this.adapter.end(response); return; }
    this.adapter.setHeader(response, 'Cache-Control', 'no-store');
    this.adapter.reply(response, { statusCode: status, message: messages[status] ?? 'Credential request failed.' }, status);
  }
}
