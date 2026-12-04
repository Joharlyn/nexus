import { Allow, IsBoolean, IsString, Matches, ValidateIf } from 'class-validator';

export class TestApiEndpointDto {
  // Omitted = saved defaults; an object replaces them for this request only.
  @Allow()
  requestConfig?: unknown;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  confirmMutation?: boolean;

  // Omitted = no upstream authentication. Never accept an inline secret.
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  credentialId?: string;
}
