import {
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateApiDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsUrl({
    require_protocol: true,
    protocols: ['http', 'https'],
  })
  baseUrl: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}