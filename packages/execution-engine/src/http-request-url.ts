import { HttpRequestConfigError, normalizeHttpRequestConfig } from './http-request-config';

const PARAMETER_NAME = '[A-Za-z_][A-Za-z0-9_-]{0,127}';
const PLACEHOLDER = new RegExp(`^(?::(${PARAMETER_NAME})|\\{(${PARAMETER_NAME})\\})$`);
const CONTROL = /[\x00-\x1f\x7f]/;
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;

function fail(message: string): never {
  throw new HttpRequestConfigError(message);
}

function parseEndpointPath(path: string): { segments: string[]; query: string } {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') ||
      path.includes('\\') || path.includes('#') || CONTROL.test(path)) {
    fail('Endpoint path must be a relative HTTP path beginning with a single slash, without a fragment.');
  }
  const queryIndex = path.indexOf('?');
  const pathname = queryIndex < 0 ? path : path.slice(0, queryIndex);
  const query = queryIndex < 0 ? '' : path.slice(queryIndex + 1);
  const segments = pathname.slice(1).split('/');
  for (const segment of segments) {
    if (DOT_SEGMENT.test(segment)) fail('Endpoint path cannot contain dot segments.');
    if (/[{}]/.test(segment) || segment.startsWith(':')) {
      if (!PLACEHOLDER.test(segment)) fail('Invalid path parameter placeholder. Use :name or {name} as a complete path segment.');
    }
  }
  return { segments, query };
}

/** Lists unique path parameters in the order they occur in the registered route. */
export function getHttpPathParameterNames(path: string): string[] {
  const { segments } = parseEndpointPath(path);
  const names = new Set<string>();
  for (const segment of segments) {
    const match = PLACEHOLDER.exec(segment);
    if (match) names.add(match[1] ?? match[2]);
  }
  return [...names];
}

/** Builds a request URL from server-owned endpoint metadata and validated node configuration.
 * This is syntactic validation only, not an SSRF protection mechanism.
 */
export function buildHttpRequestUrl(baseUrl: string, path: string, requestConfig?: unknown): string {
  const config = normalizeHttpRequestConfig(requestConfig);
  if (typeof baseUrl !== 'string' || !/^https?:\/\//i.test(baseUrl) ||
      baseUrl !== baseUrl.trim() || CONTROL.test(baseUrl) || /[\\?#]/.test(baseUrl)) {
    fail('API base URL must be an absolute HTTP or HTTPS URL without a query or fragment.');
  }
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return fail('API base URL is invalid.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname) {
    fail('API base URL must use HTTP or HTTPS and cannot include credentials.');
  }
  // URL parsing normalizes dot segments. Reject them before that normalization can hide them.
  const rawBasePath = baseUrl.replace(/^https?:\/\/[^/]+/i, '');
  if (rawBasePath.split('/').some(segment => DOT_SEGMENT.test(segment))) {
    fail('API base URL cannot contain dot segments.');
  }
  const { segments, query } = parseEndpointPath(path);
  const resolved = segments.map(segment => {
    const match = PLACEHOLDER.exec(segment);
    if (!match) return segment;
    const name = match[1] ?? match[2];
    const value = Object.prototype.hasOwnProperty.call(config.pathParameters, name)
      ? config.pathParameters[name] : undefined;
    if (value === undefined || value.trim() === '' || value === '.' || value === '..' || CONTROL.test(value)) {
      fail(`Path parameter "${name}" must have a valid non-empty value.`);
    }
    try {
      return encodeURIComponent(value);
    } catch {
      return fail(`Path parameter "${name}" contains invalid Unicode.`);
    }
  });
  const origin = url.origin;
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/${resolved.join('/')}`;
  url.search = query ? `?${query}` : '';
  for (const row of config.queryParameters) {
    if (row.enabled) url.searchParams.append(row.key, row.value);
  }
  if (url.origin !== origin) fail('The request URL cannot change the registered API origin.');
  return url.toString();
}
