const test = require('node:test');
const assert = require('node:assert/strict');
const { getWorkflowResponseError } = require('../src/components/workflow/workflow-response-error.ts');

const json = (value, status = 400) => Response.json(value, { status });
const fallback = 'Unable to save workflow.';

test('workflow response error preserves a domain string exactly', async () => {
  assert.equal(await getWorkflowResponseError(json({ message: 'Draft changed.' }), fallback), 'Draft changed.');
});

test('workflow response error joins validation messages in order', async () => {
  assert.equal(await getWorkflowResponseError(json({ message: ['Name required.', 'Invalid graph.'] }), fallback), 'Name required. Invalid graph.');
});

test('workflow response error falls back for missing or unsupported message values', async () => {
  for (const body of [null, {}, { message: null }, { message: 42 }, { message: {} }, 'text']) {
    assert.equal(await getWorkflowResponseError(json(body), fallback), fallback);
  }
});

test('workflow response error falls back for non-JSON responses', async () => {
  assert.equal(await getWorkflowResponseError(new Response('<html>Error</html>', { status: 502 }), fallback), fallback);
});

test('workflow response error falls back for an already consumed response', async () => {
  const response = json({ message: 'Already read' });
  await response.json();
  assert.equal(await getWorkflowResponseError(response, fallback), fallback);
});

test('workflow response error preserves the existing empty message semantics', async () => {
  for (const message of ['', []]) {
    assert.equal(await getWorkflowResponseError(json({ message }), fallback), '');
  }
});

test('workflow response error preserves the caller-specific status fallback', async () => {
  const response = new Response(null, { status: 503 });
  const message = `Unable to create execution (HTTP ${response.status}).`;
  assert.equal(await getWorkflowResponseError(response, message), message);
});

test('workflow response error reads the body once and never reads other fields', async () => {
  let reads = 0;
  const response = { async json() { reads++; return { message: 'Safe domain message', get detail() { throw new Error('Unexpected field access'); } }; } };
  assert.equal(await getWorkflowResponseError(response, fallback), 'Safe domain message');
  assert.equal(reads, 1);
});
