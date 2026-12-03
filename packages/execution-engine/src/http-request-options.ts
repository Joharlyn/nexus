import { HttpRequestConfigError, normalizeHttpRequestConfig, validateHttpRetryPolicy } from './http-request-config';

export function buildHttpRequestOptions(method: string, requestConfig: unknown) {
  const config = normalizeHttpRequestConfig(requestConfig);
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    throw new HttpRequestConfigError('Unsupported HTTP method.');
  }
  validateHttpRetryPolicy(method, config.retryPolicy);
  const hasBody = Object.prototype.hasOwnProperty.call(config, 'body');
  if (method === 'GET' && hasBody) {
    throw new HttpRequestConfigError('GET requests cannot contain a JSON body. Remove the body before running.');
  }
  const headers = new Headers({ Accept: 'application/json, text/plain;q=0.9, */*;q=0.8' });
  for (const row of config.headers) {
    if (row.enabled) headers.set(row.key, row.value);
  }
  if (hasBody && !headers.has('content-type')) headers.set('Content-Type', 'application/json');
  return {
    timeoutMs: config.timeoutMs,
    headers,
    body: hasBody ? JSON.stringify(config.body) : undefined,
  };
}
