import { HttpRequestConfigError, normalizeHttpRequestConfig, type HttpRequestConfig } from './http-request-config';
import { buildHttpRequestOptions } from './http-request-options';
import { getHttpPathParameterNames } from './http-request-url';

export const MAX_ENDPOINT_TIMEOUT_MS = 30_000;
export const MAX_ENDPOINT_CONFIG_BYTES = 65_536;
export type EndpointRequestConfig = Omit<HttpRequestConfig, 'dynamicReferences' | 'retryPolicy' | 'credentialReference'>;

function fail(): never {
  throw new HttpRequestConfigError('Invalid standalone endpoint request configuration.');
}

function rejectTemplateOpeners(value: unknown): void {
  if (typeof value === 'string' && value.includes('{{')) fail();
  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key.includes('{{')) fail();
      rejectTemplateOpeners(item);
    }
  }
}

/** Static, non-secret defaults only. Missing path values are allowed in saved drafts. */
export function normalizeEndpointRequestConfig(method: string, path: string, value: unknown): EndpointRequestConfig {
  try {
    if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value))) fail();
    const allowed = new Set(['pathParameters', 'queryParameters', 'headers', 'body', 'timeoutMs']);
    if (value !== undefined && Object.keys(value).some(key => !allowed.has(key))) fail();
    const config = normalizeHttpRequestConfig(value);
    if (config.timeoutMs > MAX_ENDPOINT_TIMEOUT_MS) fail();
    const names = new Set(getHttpPathParameterNames(path));
    if (Object.keys(config.pathParameters).some(key => !names.has(key))) fail();
    buildHttpRequestOptions(method, config);
    if (new TextEncoder().encode(JSON.stringify(config)).byteLength > MAX_ENDPOINT_CONFIG_BYTES) fail();
    rejectTemplateOpeners(config);
    return config;
  } catch {
    return fail();
  }
}
