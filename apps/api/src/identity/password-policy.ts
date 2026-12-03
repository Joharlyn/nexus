// bcrypt only processes the first 72 UTF-8 bytes. Never silently truncate.
export const PASSWORD_MIN_CHARACTERS = 8;
export const PASSWORD_MAX_BYTES = 72;

export function isSupportedPassword(value: unknown): value is string {
  return typeof value === 'string' &&
    Buffer.byteLength(value, 'utf8') <= PASSWORD_MAX_BYTES &&
    Array.from(value).length >= PASSWORD_MIN_CHARACTERS;
}
