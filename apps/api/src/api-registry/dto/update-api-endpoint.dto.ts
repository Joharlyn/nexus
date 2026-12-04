import {
  Allow,
  IsEnum,
  ValidateIf,
  IsString,
  MaxLength,
  MinLength,
  Matches,
} from 'class-validator';

import { HttpMethod } from '@nexus/database';

export class UpdateApiEndpointDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsEnum(HttpMethod)
  method?: HttpMethod;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  @Matches(/^\//, {
    message: 'path must start with /',
  })
  path?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(500)
  description?: string;
  // Validated against the shared static contract and registered method/path by the service.
  @Allow()
  requestConfig?: unknown;
}
