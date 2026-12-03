import { validateSync } from 'class-validator';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { isSupportedPassword } from './password-policy';

const validEmail = 'identity-qa@example.com';
const register = (password: string) => Object.assign(new RegisterDto(), {
  name: 'Identity QA', email: validEmail, workspaceName: 'Identity QA', password,
});
const login = (password: string) => Object.assign(new LoginDto(), { email: validEmail, password });

describe('bcrypt password byte policy', () => {
  it('accepts exact ASCII, accented and emoji byte boundaries', () => {
    for (const value of ['a'.repeat(72), 'é'.repeat(36), '😀'.repeat(18)]) {
      expect(Buffer.byteLength(value, 'utf8')).toBe(72);
      expect(isSupportedPassword(value)).toBe(true);
    }
  });
  it('rejects one extra byte and multibyte overflow', () => {
    for (const value of ['a'.repeat(73), 'é'.repeat(36) + 'a', '😀'.repeat(19)]) {
      expect(isSupportedPassword(value)).toBe(false);
    }
  });
  it('rejects short and non-string inputs without coercion', () => {
    for (const value of ['', 'a'.repeat(7), '😀'.repeat(7), null, undefined, 12345678, {}]) {
      expect(isSupportedPassword(value)).toBe(false);
    }
  });
  it('register DTO enforces character minimum and UTF-8 maximum', () => {
    expect(validateSync(register('😀'.repeat(18)))).toHaveLength(0);
    expect(validateSync(register('😀'.repeat(19))).some(e => e.property === 'password')).toBe(true);
    expect(validateSync(register('😀'.repeat(7))).some(e => e.property === 'password')).toBe(true);
  });
  it('login DTO enforces the same byte boundary', () => {
    expect(validateSync(login('é'.repeat(36)))).toHaveLength(0);
    expect(validateSync(login('é'.repeat(37))).some(e => e.property === 'password')).toBe(true);
    expect(validateSync(login('a'.repeat(73))).some(e => e.property === 'password')).toBe(true);
  });
});
