import { Resolver } from 'node:dns/promises';
import { request as httpRequest, type IncomingMessage, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { isIP } from 'node:net';
import { Transform, pipeline } from 'node:stream';
import { createGunzip, createInflate, createBrotliDecompress } from 'node:zlib';
import { planOutboundDestination, validateResolvedAddresses, OutboundPolicyError,
  type OutboundPolicy, type ResolvedAddress } from './outbound-network-policy';

type Resolve = (hostname: string, signal: AbortSignal) => Promise<unknown>;
type Transport = (url: string, init: RequestInit) => Promise<Response>;
const safeError = (cause?: unknown) => new Error('HTTP transport failed.', { cause });

// Explicit A and AAAA resolution. Only authoritative no-data is tolerated for one family.
// Abort cancels both queries, and no request is initiated after cancellation.
async function resolvePublicHost(hostname: string, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  const resolver = new Resolver();
  const cancel = () => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const family = async (version: 4 | 6) => {
      try {
        const addresses = await (version === 4 ? resolver.resolve4(hostname) : resolver.resolve6(hostname));
        return addresses.map(address => ({ address, family: version }));
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENODATA') return [];
        throw error;
      }
    };
    const results = await Promise.all([family(4), family(6)]);
    signal.throwIfAborted();
    return results.flat();
  } finally {
    signal.removeEventListener('abort', cancel);
    resolver.cancel();
  }
}

// Also bounds a custom resolver that does not honour cancellation. Its eventual
// settlement is observed but cannot initiate a connection.
async function resolveBounded(resolve: Resolve, hostname: string, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  return new Promise((fulfill, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => { signal.throwIfAborted(); return resolve(hostname, signal); })
      .then(fulfill, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

// Fixed server-side V1 budgets. Never trust remote Content-Length or let
// workflow configuration increase these limits. Counts exclude HTTP framing.
export const MAX_ENCODED_RESPONSE_BYTES = 1024 * 1024;
export const MAX_DECODED_RESPONSE_BYTES = 2 * 1024 * 1024;

function limitBytes(maximum: number, message: string): Transform {
  let received = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.byteLength;
      if (received > maximum) {
        callback(new Error(message));
        return;
      }
      callback(null, chunk);
    },
  });
}

function adaptResponse(res: IncomingMessage): Response {
  const status = res.statusCode ?? 0;
  if ([301, 302, 303, 307, 308].includes(status)) throw new OutboundPolicyError();
  if (status < 200 || status > 599) throw safeError();
  const headers = new Headers();
  for (let i = 0; i < res.rawHeaders.length; i += 2) headers.append(res.rawHeaders[i]!, res.rawHeaders[i + 1]!);
  const meta = { status, statusText: res.statusMessage ?? '', headers };
  if ([204, 205, 304].includes(status)) { res.destroy(); return new Response(null, meta); }
  const encoding = (headers.get('content-encoding') ?? 'identity').trim().toLowerCase();
  const encoded = limitBytes(MAX_ENCODED_RESPONSE_BYTES, 'HTTP response exceeds encoded byte limit.');
  const decoded = limitBytes(MAX_DECODED_RESPONSE_BYTES, 'HTTP response exceeds decoded byte limit.');
  const decoder = encoding === 'identity' ? undefined
    : encoding === 'gzip' || encoding === 'x-gzip' ? createGunzip()
    : encoding === 'deflate' ? createInflate() : encoding === 'br' ? createBrotliDecompress() : undefined;
  if (encoding !== 'identity' && !decoder) throw safeError();
  // Pipeline tears down the socket, decoder and both limits on overflow,
  // cancellation or stream failure. No oversized chunk is forwarded.
  const streams = decoder ? [res, encoded, decoder, decoded] : [res, encoded, decoded];
  pipeline(streams, () => { /* the response consumer observes the stream error */ });
  // Pull only on consumer demand. A pending iterator read may settle after
  // cancellation; never enqueue or error a Web Stream that has been cancelled.
  const iterator = decoded[Symbol.asyncIterator]();
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (cancelled) return;
        if (next.done) controller.close();
        else controller.enqueue(new Uint8Array(next.value));
      } catch (error) {
        if (!cancelled) controller.error(error);
      }
    },
    cancel() {
      cancelled = true;
      // The existing pipeline propagates destruction upstream, including the socket.
      decoded.destroy();
    },
  }, { highWaterMark: 0 });
  return new Response(body, meta);
}

function requestPinned(url: URL, address: ResolvedAddress, init: RequestInit, signal: AbortSignal): Promise<Response> {
  const headers = new Headers(init.headers);
  // Never let workflow headers control routing, framing or proxy credentials.
  for (const name of ['host','connection','content-length','transfer-encoding','upgrade','expect','trailer','te','keep-alive','proxy-authorization','proxy-connection']) {
    if (headers.has(name)) throw new OutboundPolicyError();
  }
  headers.set('host', url.host);
  headers.set('accept-encoding', 'identity');
  headers.set('connection', 'close');
  const body = init.body;
  if (body != null && typeof body !== 'string') throw new OutboundPolicyError();
  if (body != null) headers.set('content-length', String(Buffer.byteLength(body)));
  const options: RequestOptions = {
    protocol: url.protocol, hostname: address.address, family: address.family,
    port: url.port || (url.protocol === 'https:' ? 443 : 80),
    path: url.pathname + url.search, method: init.method ?? 'GET',
    headers: Object.fromEntries(headers.entries()), agent: false, signal,
    // Numeric address must bypass DNS. If a future runtime calls lookup, fail closed.
    lookup: (_host, _options, callback) => callback(new OutboundPolicyError(), '', 0),
  };
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const onResponse = (res: IncomingMessage) => {
      // Avoid unhandled errors even if response construction is rejected.
      res.on('error', () => {});
      try { resolve(adaptResponse(res)); }
      catch (error) { res.destroy(); reject(error); }
    };
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const req = url.protocol === 'https:' ? httpsRequest({ ...options,
      // SNI for DNS names; verify certificates against the ORIGINAL name/IP.
      servername: isIP(hostname) ? '' : hostname,
      rejectUnauthorized: true, checkServerIdentity: (_name, cert) => checkServerIdentity(hostname, cert),
    }, onResponse) : httpRequest(options, onResponse);
    req.on('error', reject);
    req.on('upgrade', (_res, socket) => { socket.destroy(); reject(new OutboundPolicyError()); });
    req.end(body ?? undefined);
  });
}

/** Server-only transport. Resolve and validate on every HTTP attempt. No global proxy,
 * pooling, redirects, automatic retry or secondary DNS lookup. */
export function createSecureHttpTransport(policy: OutboundPolicy, resolve: Resolve = resolvePublicHost): Transport {
  const immutablePolicy = Object.freeze({ allowLocalMock: policy.allowLocalMock === true });
  return async (raw, init) => {
    const signal = init.signal;
    if (!signal || init.redirect !== 'error' || !['GET','POST','PUT','PATCH','DELETE'].includes(init.method ?? 'GET')) throw new OutboundPolicyError();
    signal.throwIfAborted();
    const plan = planOutboundDestination(raw, immutablePolicy);
    try {
      const addresses = plan.literal ? [plan.literal] : validateResolvedAddresses(await resolveBounded(resolve, plan.hostname, signal));
      signal.throwIfAborted();
      // Prefer IPv4 for V1 connectivity; no implicit fallback or replay. Every
      // returned address was validated, including any not selected here.
      const chosen = addresses.find(address => address.family === 4) ?? addresses[0]!;
      return await requestPinned(new URL(plan.url), chosen, init, signal);
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      if (error instanceof OutboundPolicyError) throw error;
      throw safeError(error);
    }
  };
}
