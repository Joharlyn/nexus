import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  Matches,
} from 'class-validator';

import { HttpMethod } from '../../generated/prisma/client';

export class UpdateApiEndpointDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsEnum(HttpMethod)
  method?: HttpMethod;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  @Matches(/^\//, {
    message: 'path must start with /',
  })
  path?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}