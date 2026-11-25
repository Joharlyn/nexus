import { ExecutionContext } from './execution-context';
import { parseDataTemplate } from './data-reference';
import { HttpRequestConfigError, normalizeHttpRequestConfig } from './http-request-config';
import { buildHttpRequestUrl, getHttpPathParameterNames } from './http-request-url';
import { buildHttpRequestOptions } from './http-request-options';
import type { JsonValue } from './types';

/** Validate known fields and references before queueing. Dynamic URL is unknown until runtime. */
export function validateHttpRequestForExecution(baseUrl: string, path: string, method: string,
  requestConfig: unknown, nodeId: string, context: ExecutionContext): string | null {
  const config = normalizeHttpRequestConfig(requestConfig);
  buildHttpRequestOptions(method, config);
  if (config.dynamicReferences !== true) return buildHttpRequestUrl(baseUrl, path, config);
  const inspect = (value: string, field: string): string => {
    try {
      return parseDataTemplate(value).map(token => {
        if (token.kind === 'literal') return token.value;
        if (!context.isAncestor(token.reference.nodeId, nodeId)) {
          throw new HttpRequestConfigError(`Node ${token.reference.nodeId} is not an ancestor of node ${nodeId}.`);
        }
        return 'nexus-value';
      }).join('');
    } catch (error) {
      throw new HttpRequestConfigError(`${field}: ${error instanceof Error ? error.message : 'Invalid data reference.'}`);
    }
  };
  for (const name of getHttpPathParameterNames(path)) {
    if (!Object.prototype.hasOwnProperty.call(config.pathParameters, name)) {
      throw new HttpRequestConfigError(`Path parameter "${name}" must have a valid non-empty value.`);
    }
    config.pathParameters[name] = inspect(config.pathParameters[name]!, `pathParameters.${name}`);
  }
  config.queryParameters = config.queryParameters.map((row, index) => row.enabled
    ? { ...row, value: inspect(row.value, `queryParameters[${index}].value`) } : row);
  config.headers.forEach((row, index) => { if (row.enabled) inspect(row.value, `headers[${index}].value`); });
  const inspectBody = (value: JsonValue, field: string): void => {
    if (typeof value === 'string') { inspect(value, field); return; }
    if (Array.isArray(value)) value.forEach((item, i) => inspectBody(item, `${field}[${i}]`));
    else if (value !== null && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) inspectBody(item, `${field}[${JSON.stringify(key)}]`);
    }
  };
  if (Object.prototype.hasOwnProperty.call(config, 'body')) inspectBody(config.body!, 'body');
  // Validate route/origin/encoding with non-secret placeholders; never persist the placeholder URL.
  buildHttpRequestUrl(baseUrl, path, config);
  return null;
}
