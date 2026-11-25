/** Declarative references to outputs of previously executed workflow nodes.
 * Parsing only: this module never reads execution data or evaluates code.
 */
export type DataReference = {
  nodeId: string;
  path: (string | number)[];
};

export type DataTemplateToken =
  | { kind: 'literal'; value: string }
  | { kind: 'reference'; reference: DataReference };

export class DataReferenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataReferenceError';
  }
}

const MAX_REFERENCE_LENGTH = 1024;
const MAX_PATH_DEPTH = 32;
const MAX_REFERENCES = 100;
const RESERVED = new Set(['__proto__', 'prototype', 'constructor']);

function fail(message: string): never {
  throw new DataReferenceError(message);
}

function assertSafeKey(key: string): void {
  if (RESERVED.has(key)) fail('A data reference uses a reserved property name.');
}

/** Parses the expression inside {{ ... }}. No general JavaScript syntax. */
export function parseDataReference(expression: string): DataReference {
  if (expression.length > MAX_REFERENCE_LENGTH) fail('Data reference is too long.');
  const value = expression.trim();
  const root = /^nodes\.([A-Za-z0-9_-]{1,128})\.output(?=$|\.|\[)/.exec(value);
  if (!root) fail('Expected a reference in the form nodes.<nodeId>.output.');
  const nodeId = root[1]!;
  assertSafeKey(nodeId);
  const path: (string | number)[] = [];
  let remaining = value.slice(root[0].length);
  while (remaining.length) {
    if (path.length >= MAX_PATH_DEPTH) fail('Data reference path is too deep.');
    const property = /^\.([A-Za-z_][A-Za-z0-9_-]*)/.exec(remaining);
    if (property) {
      const key = property[1]!;
      assertSafeKey(key);
      path.push(key);
      remaining = remaining.slice(property[0].length);
      continue;
    }
    const index = /^\[(0|[1-9][0-9]*)\]/.exec(remaining);
    if (index) {
      const number = Number(index[1]);
      if (!Number.isSafeInteger(number) || number > 4_294_967_294) {
        fail('Data reference array index is out of range.');
      }
      path.push(number);
      remaining = remaining.slice(index[0].length);
      continue;
    }
    // JSON-quoted property names support spaces, punctuation, and numeric object keys.
    const quoted = /^\[("(?:[^"\\\x00-\x1f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*")\]/.exec(remaining);
    if (quoted) {
      const key = JSON.parse(quoted[1]!) as string;
      assertSafeKey(key);
      path.push(key);
      remaining = remaining.slice(quoted[0].length);
      continue;
    }
    fail('Invalid data reference path. Use .property, [0], or ["property name"].');
  }
  return { nodeId, path };
}

// A closing delimiter inside a JSON-quoted property name is part of that name.
function findReferenceEnd(value: string, start: number): number {
  let quoted = false;
  for (let i = start; i < value.length; i++) {
    if (i - start > MAX_REFERENCE_LENGTH) fail('Data reference is too long.');
    const ch = value[i];
    if (quoted && ch === '\\') { i++; continue; }
    if (ch === '"') { quoted = !quoted; continue; }
    if (!quoted && value.startsWith('}}', i)) return i;
  }
  return -1;
}

/** Recognizes references and literal text. A backslash before {{ escapes the opener.
 * Call only in explicitly dynamic fields; legacy literal strings remain untouched.
 */
export function parseDataTemplate(value: string): DataTemplateToken[] {
  const tokens: DataTemplateToken[] = [];
  let literal = '';
  let count = 0;
  let cursor = 0;
  while (cursor < value.length) {
    if (value.startsWith('\\{{', cursor)) {
      literal += '{{';
      cursor += 3;
      continue;
    }
    if (!value.startsWith('{{', cursor)) {
      literal += value[cursor];
      cursor++;
      continue;
    }
    const end = findReferenceEnd(value, cursor + 2);
    if (end < 0) fail('Data reference is missing its closing }}.');
    if (++count > MAX_REFERENCES) fail('Too many references in one template.');
    const expression = value.slice(cursor + 2, end);
    if (literal.length) {
      tokens.push({ kind: 'literal', value: literal });
      literal = '';
    }
    tokens.push({ kind: 'reference', reference: parseDataReference(expression) });
    cursor = end + 2;
  }
  if (literal.length || tokens.length === 0) tokens.push({ kind: 'literal', value: literal });
  return tokens;
}
