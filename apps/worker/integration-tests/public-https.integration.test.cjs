'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSecureHttpTransport } = require('../dist/secure-http-transport.js');
const { readOutboundPolicy } = require('../dist/outbound-network-policy.js');
// External network diagnostic, explicitly invoked separately. No credentials or private data.
const transport = createSecureHttpTransport(readOutboundPolicy('production', undefined));
const init = () => ({ method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15000) });
function hasCode(error, code) {
  for (let i = 0; error && i < 6; i++, error = error.cause) if (error.code === code) return true;
  return false;
}
test('real public DNS and HTTPS: DummyJSON returns product JSON with validated certificate', { timeout: 20000 }, async () => {
  const response = await transport('https://dummyjson.com/products?limit=1', init());
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.ok(Array.isArray(payload.products));
  assert.equal(payload.products.length, 1);
  console.log('Public DNS and HTTPS validated: DummyJSON HTTP 200, one product.');
});
test('real HTTPS certificate hostname mismatch is rejected, not mistaken for a DNS or connectivity error', { timeout: 20000 }, async () => {
  await assert.rejects(async () => {
    const response = await transport('https://wrong.host.badssl.com/', init());
    await response.body?.cancel();
  }, error => {
    assert.ok(hasCode(error, 'ERR_TLS_CERT_ALTNAME_INVALID'), 'Expected TLS hostname verification failure, not an unrelated network error.');
    return true;
  });
  console.log('TLS hostname mismatch rejected with ERR_TLS_CERT_ALTNAME_INVALID.');
});
