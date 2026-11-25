import { DataReferenceResolver } from './data-reference-resolver';
import { HttpRequestConfigError, normalizeHttpRequestConfig } from './http-request-config';
import { buildHttpRequestUrl, getHttpPathParameterNames } from './http-request-url';
import type { HttpRequestConfig } from './http-request-config';

/** Resolve only URL parameter values in an explicitly dynamic request.
 * The stored configuration remains unchanged. Headers and body are not resolved here.
 * Callers must opt in to this function; legacy URLs continue using the static builder.
 */
export function resolveDynamicHttpUrlConfig(
  path: string,
  requestConfig: unknown,
  consumerNodeId: string,
  resolver: DataReferenceResolver,
): HttpRequestConfig {
  const config = normalizeHttpRequestConfig(requestConfig);
  const resolve = (value: string, field: string): string => {
    try {
      const result = resolver.resolveText(consumerNodeId, value);
      // Enforce the existing per-value bound before allocating an encoded copy.
      if (result.length > 8192) throw new HttpRequestConfigError('Resolved value exceeds 8192 characters.');
      // URLSearchParams would silently replace unpaired surrogates. Reject instead.
      encodeURIComponent(result);
      return result;
    } catch (error) {
      const message = error instanceof URIError ? 'Value contains invalid Unicode.' :
        error instanceof Error ? error.message : 'Unable to resolve parameter.';
      throw new HttpRequestConfigError(`${field}: ${message}`);
    }
  };
  for (const name of getHttpPathParameterNames(path)) {
    if (!Object.prototype.hasOwnProperty.call(config.pathParameters, name)) {
      throw new HttpRequestConfigError(`Path parameter "${name}" must have a valid non-empty value.`);
    }
    config.pathParameters[name] = resolve(config.pathParameters[name]!, `pathParameters.${name}`);
  }
  config.queryParameters = config.queryParameters.map((row, index) => row.enabled
    ? { ...row, value: resolve(row.value, `queryParameters[${index}].value`) }
    : row);
  // Dynamic output is untrusted, just like user input. Reapply size and shape limits.
  return normalizeHttpRequestConfig(config);
}

/** Resolve once, then reuse the same static encoding and origin checks as legacy requests. */
export function buildDynamicHttpRequestUrl(
  baseUrl: string,
  path: string,
  requestConfig: unknown,
  consumerNodeId: string,
  resolver: DataReferenceResolver,
): string {
  return buildHttpRequestUrl(baseUrl, path,
    resolveDynamicHttpUrlConfig(path, requestConfig, consumerNodeId, resolver));
}
