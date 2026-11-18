import { IsArray } from 'class-validator';

export class UpdateWorkflowDefinitionDto {
  @IsArray()
  nodes!: unknown[];

  @IsArray()
  edges!: unknown[];
}