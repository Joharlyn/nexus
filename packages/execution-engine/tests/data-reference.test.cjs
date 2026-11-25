const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDataReference, parseDataTemplate, DataReferenceError } = require('../dist/data-reference.js');
const ref = (nodeId, path) => ({ kind: 'reference', reference: { nodeId, path } });
const literal = (value) => ({ kind: 'literal', value });

test('parses references to node output and nested JSON values', () => {
  assert.deepEqual(parseDataReference(' nodes.httpRequest-abc.output.body.id '), { nodeId: 'httpRequest-abc', path: ['body', 'id'] });
});
test('allows the entire output and body', () => {
  assert.deepEqual(parseDataReference('nodes.a.output'), { nodeId: 'a', path: [] });
  assert.deepEqual(parseDataReference('nodes.a.output.body'), { nodeId: 'a', path: ['body'] });
});
test('distinguishes array indexes from numeric object keys', () => {
  assert.deepEqual(parseDataReference('nodes.a.output.body.products[0]["0"]'), { nodeId: 'a', path: ['body', 'products', 0, '0'] });
});
test('supports JSON-quoted keys with punctuation and escaped quotes', () => {
  assert.deepEqual(parseDataReference('nodes.a.output.headers["content-type"]["a.b"]["a\\\"b"]'), { nodeId: 'a', path: ['headers', 'content-type', 'a.b', 'a"b'] });
});
test('retains exact single-reference templates without literal tokens', () => {
  assert.deepEqual(parseDataTemplate('{{ nodes.a.output.body.id }}'), [ref('a', ['body', 'id'])]);
});
test('parses multiple references and preserves surrounding whitespace', () => {
  assert.deepEqual(parseDataTemplate('ID={{nodes.a.output.body.id}} / {{nodes.b.output.body.name}} '), [literal('ID='), ref('a', ['body', 'id']), literal(' / '), ref('b', ['body', 'name']), literal(' ')]);
});
test('preserves literal text and empty strings', () => {
  assert.deepEqual(parseDataTemplate('hello }}'), [literal('hello }}')]);
  assert.deepEqual(parseDataTemplate(''), [literal('')]);
});
test('escaped openers remain literal', () => {
  assert.deepEqual(parseDataTemplate('\\{{ nodes.a.output }}'), [literal('{{ nodes.a.output }}')]);
});
test('rejects arbitrary expressions and unsupported roots', () => {
  for (const expression of ['process.env', 'nodes.a.input', 'nodes.a.output.body()', 'nodes.a.output + 1', 'nodes.a.output[foo]', 'nodes.a.output?.id', 'nodes.a.output["x"]()', 'nodes.a.output.body;alert(1)']) {
    assert.throws(() => parseDataReference(expression), DataReferenceError);
  }
});
test('rejects reserved keys even when quoted or escaped', () => {
  for (const expression of ['nodes.a.output.__proto__', 'nodes.a.output["constructor"]', 'nodes.a.output["\\u0070rototype"]', 'nodes.__proto__.output']) {
    assert.throws(() => parseDataReference(expression), /reserved/);
  }
});
test('rejects malformed delimiters and incomplete paths', () => {
  for (const value of ['{{', '{{nodes.a.output', '{{}}', '{{nodes.a.output.}}', '{{nodes.a.output[0}}', '{{{{nodes.a.output}}']) assert.throws(() => parseDataTemplate(value), DataReferenceError);
});
test('rejects invalid indexes', () => {
  for (const index of ['-1', '01', '1.5', '4294967295', '9007199254740993']) assert.throws(() => parseDataReference(`nodes.a.output[${index}]`), DataReferenceError);
});
test('bounds reference length, depth, and template reference count', () => {
  assert.throws(() => parseDataReference('nodes.a.output.' + 'a'.repeat(1024)), /too long/);
  assert.throws(() => parseDataReference('nodes.a.output' + '.a'.repeat(33)), /too deep/);
  assert.throws(() => parseDataTemplate('{{nodes.a.output}}'.repeat(101)), /Too many/);
});

test('recognizes closing delimiters inside quoted keys', () => {
  assert.deepEqual(parseDataTemplate('{{nodes.a.output["x}}y"]}}'), [ref('a', ['x}}y'])]);
});
