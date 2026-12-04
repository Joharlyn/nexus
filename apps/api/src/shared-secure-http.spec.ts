import { OutboundPolicyError as EnginePolicyError, type HttpTransport } from '@nexus/execution-engine';
import { createSecureHttpTransport, readOutboundPolicy, OutboundPolicyError, MAX_ENCODED_RESPONSE_BYTES, MAX_DECODED_RESPONSE_BYTES } from '@nexus/secure-http';

describe('Shared server-only secure HTTP package', () => {
  it('uses the engine error identity and the same fixed response budgets', () => {
    expect(OutboundPolicyError).toBe(EnginePolicyError);
    expect(MAX_ENCODED_RESPONSE_BYTES).toBe(1024 * 1024);
    expect(MAX_DECODED_RESPONSE_BYTES).toBe(2 * 1024 * 1024);
  });

  it('is consumable as an engine transport and denies loopback without resolving DNS', async () => {
    let resolutions = 0;
    const transport: HttpTransport = createSecureHttpTransport(readOutboundPolicy('production', undefined), async () => {
      resolutions++;
      throw new Error('Resolver must not run.');
    });
    await expect(transport('http://127.0.0.1:4100/', {
      method: 'GET', redirect: 'error', signal: new AbortController().signal,
    })).rejects.toBeInstanceOf(EnginePolicyError);
    expect(resolutions).toBe(0);
    expect(() => readOutboundPolicy('production', 'true')).toThrow();
  });
});
