import {
  IsEmail,
  IsByteLength,
  IsString,
  MinLength,
  MaxLength,
} from 'class-validator';

import { PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARACTERS } from '../password-policy';

export class RegisterDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsEmail()
  email: string;

  @IsString()
  @MinLength(PASSWORD_MIN_CHARACTERS)
  @IsByteLength(PASSWORD_MIN_CHARACTERS, PASSWORD_MAX_BYTES)
  password: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  workspaceName: string;
}