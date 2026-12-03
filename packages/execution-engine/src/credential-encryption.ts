/** Server-side subpath only. Never import this module from frontend code. */
import { normalizeCredentialReference, normalizeCredentialScope, normalizeCredentialSecret,
  type CredentialKind, type CredentialScope, type CredentialSecret } from './credential-config';

export type CredentialEncryptionBinding = CredentialScope & { credentialId: string; kind: CredentialKind };
export type CredentialEnvelope = { version: 1; algorithm: 'A256GCM'; nonce: string; ciphertext: string; tag: string };
export class CredentialEncryptionError extends Error {
  constructor(message: string) { super(message); this.name = 'CredentialEncryptionError'; }
}
const MAX_CIPHERTEXT = 16384;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
function fail(message: string): never { throw new CredentialEncryptionError(message); }
function encode64(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
}
function decode64(value: unknown, max: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || value.length === 0 || value.length > Math.ceil(max / 3) * 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return fail('Invalid encrypted credential encoding.');
  }
  const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
  if (bytes.length > max || encode64(bytes) !== value) return fail('Invalid encrypted credential encoding.');
  return bytes;
}
function exactRecord(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    return fail('Invalid credential encryption data.');
  }
  const own = Reflect.ownKeys(value);
  if (own.length !== keys.length || own.some(k => typeof k !== 'string' || !keys.includes(k) ||
      !Object.getOwnPropertyDescriptor(value, k)?.enumerable ||
      !('value' in Object.getOwnPropertyDescriptor(value, k)!))) return fail('Invalid credential encryption data.');
  return value as Record<string, unknown>;
}
function binding(value: unknown, allowLocalTestHttp: boolean): CredentialEncryptionBinding {
  const r = exactRecord(value, ['credentialId', 'workspaceId', 'apiId', 'origin', 'kind']);
  const ref = normalizeCredentialReference({ credentialId: r.credentialId });
  const scope = normalizeCredentialScope({ workspaceId: r.workspaceId, apiId: r.apiId, origin: r.origin }, allowLocalTestHttp);
  if (r.kind !== 'apiKey' && r.kind !== 'bearerToken' && r.kind !== 'basicAuth') return fail('Invalid credential kind.');
  return { ...scope, ...ref, kind: r.kind };
}
function aad(b: CredentialEncryptionBinding): Uint8Array<ArrayBuffer> {
  return encoder.encode(JSON.stringify(['nexus:credential', 1, 'A256GCM', b.credentialId, b.workspaceId, b.apiId, b.origin, b.kind]));
}
/** Read a canonical padded Base64 32-byte master key supplied by server configuration. No defaults. */
export async function importCredentialMasterKey(value: unknown): Promise<CryptoKey> {
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  try {
    bytes = decode64(value, 32);
    if (bytes.length !== 32) throw new Error();
    return await globalThis.crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  } catch { return fail('Credential master key is missing or invalid.'); }
  finally { bytes?.fill(0); }
}
/** Local test HTTP requires explicit server configuration and must never be enabled in production. */
export function allowCredentialLocalTestHttp(environment: unknown, flag: unknown): boolean {
  if (flag === undefined || flag === '' || flag === 'false') return false;
  if (flag === 'true' && (environment === 'development' || environment === 'test')) return true;
  return fail('Invalid credential local test HTTP configuration.');
}
function checkKey(key: CryptoKey): void {
  if (!key || key.type !== 'secret' || key.extractable || key.algorithm.name !== 'AES-GCM' ||
      (key.algorithm as AesKeyAlgorithm).length !== 256 || !key.usages.includes('encrypt') || !key.usages.includes('decrypt')) {
    fail('Invalid credential encryption key.');
  }
}
export async function encryptCredential(key: CryptoKey, scope: unknown, secret: unknown,
  allowLocalTestHttp = false): Promise<CredentialEnvelope> {
  let plaintext: Uint8Array<ArrayBuffer> | undefined;
  try {
    checkKey(key);
    const b = binding(scope, allowLocalTestHttp);
    const normalized = normalizeCredentialSecret(secret);
    if (b.kind !== normalized.kind) throw new Error();
    plaintext = encoder.encode(JSON.stringify(normalized));
    if (plaintext.length > MAX_CIPHERTEXT) throw new Error();
    const nonce = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const sealed = new Uint8Array(await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: aad(b), tagLength: 128 }, key, plaintext));
    return { version: 1, algorithm: 'A256GCM', nonce: encode64(nonce),
      ciphertext: encode64(sealed.subarray(0, -16)), tag: encode64(sealed.subarray(-16)) };
  } catch { return fail('Credential encryption failed.'); }
  finally { plaintext?.fill(0); }
}
export async function decryptCredential(key: CryptoKey, scope: unknown, envelope: unknown,
  allowLocalTestHttp = false): Promise<CredentialSecret> {
  let plaintext: Uint8Array<ArrayBuffer> | undefined;
  try {
    checkKey(key);
    const b = binding(scope, allowLocalTestHttp);
    const r = exactRecord(envelope, ['version', 'algorithm', 'nonce', 'ciphertext', 'tag']);
    if (r.version !== 1 || r.algorithm !== 'A256GCM') throw new Error();
    const nonce = decode64(r.nonce, 12), tag = decode64(r.tag, 16), ciphertext = decode64(r.ciphertext, MAX_CIPHERTEXT);
    if (nonce.length !== 12 || tag.length !== 16) throw new Error();
    const sealed = new Uint8Array(ciphertext.length + tag.length);
    sealed.set(ciphertext); sealed.set(tag, ciphertext.length);
    plaintext = new Uint8Array(await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: aad(b), tagLength: 128 }, key, sealed));
    const secret = normalizeCredentialSecret(JSON.parse(decoder.decode(plaintext)));
    if (secret.kind !== b.kind) throw new Error();
    return secret;
  } catch { return fail('Credential decryption failed.'); }
  finally { plaintext?.fill(0); }
}
