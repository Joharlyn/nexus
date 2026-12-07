import { buildHttpRequestOptions, buildHttpRequestUrl, normalizeEndpointRequestConfig, type HttpTransport, type CredentialSecret } from '@nexus/execution-engine';
import { buildCredentialHeader, credentialSensitiveVariants, containsCredentialValue } from '@nexus/execution-engine/credential-persistence';
import { MAX_DECODED_RESPONSE_BYTES, OutboundPolicyError } from '@nexus/secure-http';

export const MAX_ENDPOINT_PREVIEW_BYTES = 64 * 1024;
export const ENDPOINT_TEST_GLOBAL_LIMIT = 8;
export const ENDPOINT_TEST_WORKSPACE_LIMIT = 2;

export class EndpointTestAdmission {
  private readonly users = new Set<string>();
  private readonly workspaces = new Map<string, number>();

  acquire(userId: string): (() => void) | undefined {
    if (this.users.has(userId) || this.users.size >= ENDPOINT_TEST_GLOBAL_LIMIT) return;
    this.users.add(userId);
    let released = false;
    return () => { if (!released) { released = true; this.users.delete(userId); } };
  }

  acquireWorkspace(workspaceId: string): (() => void) | undefined {
    const count = this.workspaces.get(workspaceId) ?? 0;
    if (count >= ENDPOINT_TEST_WORKSPACE_LIMIT) return;
    this.workspaces.set(workspaceId, count + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = (this.workspaces.get(workspaceId) ?? 1) - 1;
      if (remaining === 0) this.workspaces.delete(workspaceId);
      else this.workspaces.set(workspaceId, remaining);
    };
  }
}

export type PreparedEndpointTest = {
  url: string;
  method: string;
  options: ReturnType<typeof buildHttpRequestOptions>;
};

export function prepareEndpointTest(baseUrl: string, method: string, path: string, config: unknown): PreparedEndpointTest {
  const normalized = normalizeEndpointRequestConfig(method, path, config);
  return { url: buildHttpRequestUrl(baseUrl, path, normalized), method,
    options: buildHttpRequestOptions(method, normalized) };
}

type Failure = 'BLOCKED' | 'TIMEOUT' | 'TRANSPORT_ERROR';
export type EndpointTestResult =
  | { outcome: 'HTTP_RESPONSE'; status: number; durationMs: number; bodyKind: 'json' | 'text' | 'empty' | 'omitted'; body: string | null; truncated: boolean }
  | { outcome: Failure; status: null; durationMs: number; bodyKind: 'empty'; body: null; truncated: false };

/** Return only an inert preview if known-value checks can complete safely.
 * Inspect the entire bounded response BEFORE truncation. For JSON, reserialize
 * only the checked parsed value (never the original escaped/duplicate keys).
 * Invalid UTF-8, malformed JSON, excess structure or a known value => omit.
 */
function checkedCredentialPreview(bytes: Uint8Array, json: boolean, sensitive: readonly string[]): Uint8Array | undefined {
  try {
    const text = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    const contains = (value: string) => containsCredentialValue(value, sensitive);
    if (contains(text)) return;
    if (!json) return bytes;
    const value: unknown = JSON.parse(text);
    const stack: Array<{value:unknown;depth:number}> = [{value,depth:0}];
    let visited = 0;
    while (stack.length) {
      const item = stack.pop()!;
      if (++visited > 16384 || item.depth > 64) return;
      if (item.value === null) continue;
      if (typeof item.value === 'object') {
        const entries = Object.entries(item.value);
        if (visited + stack.length + entries.length > 16384) return;
        for (const [key, child] of entries) {
          if (contains(key)) return;
          stack.push({value:child,depth:item.depth+1});
        }
      } else if (typeof item.value === 'string' || typeof item.value === 'number' || typeof item.value === 'boolean') {
        if (contains(String(item.value))) return;
      } else {
        return; // Unexpected non-JSON value: omit the credentialed preview.
      }
    }
    const normalized = JSON.stringify(value);
    if (contains(normalized)) return;
    const output = new TextEncoder().encode(normalized);
    if (output.byteLength > MAX_DECODED_RESPONSE_BYTES) return;
    return output;
  } catch { return; }
}

/** One transport invocation. No workflow context, persistence, retries or raw diagnostic data.
 * JSON is returned as inert UTF-8 preview text. Credentialed JSON is checked and reserialized within fixed budgets.
 */
export async function executeEndpointTest(request: PreparedEndpointTest, transport: HttpTransport, credential?: CredentialSecret): Promise<EndpointTestResult> {
  const start = performance.now();
  const duration = () => Math.max(0, Math.round(performance.now() - start));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), request.options.timeoutMs);
  try {
    const headers = new Headers(request.options.headers);
    let sensitive: readonly string[] | undefined;
    if (credential !== undefined) {
      const authentication = buildCredentialHeader(credential);
      if (headers.has(authentication.name)) throw new Error('Conflicting credential header.');
      headers.set(authentication.name, authentication.value);
      sensitive = credentialSensitiveVariants(authentication.sensitive);
    }
    const response = await transport(request.url, {
      method: request.method, headers, body: request.options.body,
      redirect: 'error', signal: abort.signal,
    });
    // The shared transport bounds encoded and decoded bytes before delivering them.
    // Read to completion even for binary responses to retain its resource guarantees.
    const bytes = new Uint8Array(await response.arrayBuffer());
    abort.signal.throwIfAborted();
    if (!Number.isInteger(response.status) || response.status < 200 || response.status > 599 ||
        bytes.byteLength > MAX_DECODED_RESPONSE_BYTES) throw new Error('Invalid transport response.');
    const mime = (response.headers.get('content-type') ?? '').split(';', 1)[0]!.trim().toLowerCase();
    const bodyKind = bytes.byteLength === 0 ? 'empty' : mime === 'application/json' || /^application\/[a-z0-9!#$&^_.+-]+\+json$/.test(mime) ? 'json' : mime.startsWith('text/') ? 'text' : 'omitted';
    const visible = bodyKind === 'json' || bodyKind === 'text';
    const preview = visible && sensitive !== undefined ? checkedCredentialPreview(bytes, bodyKind === 'json', sensitive) : bytes;
    if (preview === undefined) return {outcome:'HTTP_RESPONSE',status:response.status,durationMs:duration(),bodyKind:'omitted',body:null,truncated:false};
    const truncated = visible && preview.byteLength > MAX_ENDPOINT_PREVIEW_BYTES;
    // Streaming decode discards an incomplete trailing UTF-8 sequence when truncated.
    const body = visible ? new TextDecoder().decode(preview.subarray(0, MAX_ENDPOINT_PREVIEW_BYTES), {stream: truncated}) : null;
    return { outcome: 'HTTP_RESPONSE', status: response.status, durationMs: duration(), bodyKind, body, truncated };
  } catch (error) {
    const outcome: Failure = abort.signal.aborted ? 'TIMEOUT' : error instanceof OutboundPolicyError ? 'BLOCKED' : 'TRANSPORT_ERROR';
    return { outcome, status: null, durationMs: duration(), bodyKind: 'empty', body: null, truncated: false };
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}
