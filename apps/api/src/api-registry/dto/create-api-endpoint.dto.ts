import {
  Allow,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  Matches,
} from 'class-validator';

import { HttpMethod } from '@nexus/database';

export class CreateApiEndpointDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsEnum(HttpMethod)
  method: HttpMethod;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  @Matches(/^\//, {
    message: 'path must start with /',
  })
  path: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
  // Validated against the shared static contract and registered method/path by the service.
  @Allow()
  requestConfig?: unknown;
}
