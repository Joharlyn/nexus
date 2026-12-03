import type { Server } from 'node:http';

export const API_LISTEN_HOST = '127.0.0.1';
export const HTTP_RECEIVE_LIMITS = Object.freeze({
  requestTimeout: 30_000,
  headersTimeout: 10_000,
  keepAliveTimeout: 5_000,
});

export function readApiPort(value: string | undefined): number {
  if (value === undefined) return 3001;
  if (!/^[1-9][0-9]{0,4}$/.test(value)) throw new Error('PORT must be an integer from 1 to 65535.');
  const port = Number(value);
  if (port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  return port;
}

export function configureHttpServerLimits(server: Server): void {
  server.requestTimeout = HTTP_RECEIVE_LIMITS.requestTimeout;
  server.headersTimeout = HTTP_RECEIVE_LIMITS.headersTimeout;
  server.keepAliveTimeout = HTTP_RECEIVE_LIMITS.keepAliveTimeout;
}
