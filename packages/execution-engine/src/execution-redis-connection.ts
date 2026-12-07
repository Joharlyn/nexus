/** Resolve only the shared Redis address; callers own their connection policies. */
export function readExecutionRedisConnection(
  hostValue: string | undefined,
  portValue: string | undefined,
): { host: string; port: number } {
  const host = hostValue?.trim() || '127.0.0.1';
  const port = Number(portValue || 6379);

  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('REDIS_PORT must be a valid TCP port.');
  }

  return { host, port };
}
