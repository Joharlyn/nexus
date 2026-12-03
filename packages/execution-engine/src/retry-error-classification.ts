/** Classification is independent of retry opt-in, attempt budget and delay. */
export type RetryFailure =
  | { kind: 'http'; statusCode: number }
  | { kind: 'timeout' } // Only a timeout actually triggered by the local request timer.
  | { kind: 'transport'; error: unknown }
  | { kind: 'configuration' | 'reference' | 'cancelled' | 'unknown' };

export type RetryFailureReason =
  | 'http_retryable' | 'http_not_retryable' | 'local_timeout'
  | 'transient_transport' | 'unclassified_transport'
  | 'configuration' | 'reference' | 'cancelled' | 'unknown';

export type RetryFailureClassification = {
  retryable: boolean;
  reason: RetryFailureReason;
  statusCode?: number;
  networkCode?: string;
};

const RETRYABLE_HTTP = new Set([408, 429, 500, 502, 503, 504]);
const TRANSIENT_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN',
  'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET',
]);

// Only inspect own data fields of actual errors. Do not call getters or parse messages.
function ownData(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

/** Node fetch often wraps a coded transport error in TypeError.cause. */
function transientTransportCode(error: unknown): string | undefined {
  try {
    const visited = new Set<object>();
    let current = error;
    for (let depth = 0; depth < 5; depth++) {
      if (!(current instanceof Error) || visited.has(current)) return undefined;
      visited.add(current);
      // Aggregate failures may mix permanent and transient causes; fail closed in V1.
      if (current instanceof AggregateError || current instanceof DOMException ||
          ownData(current, 'name') === 'AbortError' || ownData(current, 'name') === 'TimeoutError') return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(current, 'code');
      if (descriptor) {
        const code = ownData(current, 'code');
        return typeof code === 'string' && TRANSIENT_CODES.has(code) ? code : undefined;
      }
      current = ownData(current, 'cause');
    }
  } catch { /* Nonstandard error objects must not make classification throw. */ }
  return undefined;
}

/** Call only with failure provenance known by the HTTP adapter, not remote JSON. */
export function classifyRetryFailure(failure: RetryFailure): RetryFailureClassification {
  switch (failure.kind) {
    case 'http': {
      const statusCode = failure.statusCode;
      if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) {
        return { retryable: false, reason: 'unknown' };
      }
      const retryable = RETRYABLE_HTTP.has(statusCode);
      return { retryable, reason: retryable ? 'http_retryable' : 'http_not_retryable', statusCode };
    }
    case 'timeout': return { retryable: true, reason: 'local_timeout' };
    case 'transport': {
      const networkCode = transientTransportCode(failure.error);
      return networkCode
        ? { retryable: true, reason: 'transient_transport', networkCode }
        : { retryable: false, reason: 'unclassified_transport' };
    }
    case 'configuration': return { retryable: false, reason: 'configuration' };
    case 'reference': return { retryable: false, reason: 'reference' };
    case 'cancelled': return { retryable: false, reason: 'cancelled' };
    default: return { retryable: false, reason: 'unknown' };
  }
}
