import { IsEmail, IsString, MinLength, IsByteLength } from 'class-validator';

import { PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARACTERS } from '../password-policy';

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(PASSWORD_MIN_CHARACTERS)
  @IsByteLength(PASSWORD_MIN_CHARACTERS, PASSWORD_MAX_BYTES)
  password: string;
}