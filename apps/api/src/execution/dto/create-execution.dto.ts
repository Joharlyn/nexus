import {
  IsNotEmpty,
  IsString,
} from 'class-validator';

export class CreateExecutionDto {
  @IsString()
  @IsNotEmpty()
  workflowId!: string;

  @IsString()
  @IsNotEmpty()
  versionId!: string;
}