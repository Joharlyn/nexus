import { IsInt, Max, Min } from 'class-validator';
import { UpdateWorkflowDefinitionDto } from './update-workflow-definition.dto';

export class SaveWorkflowDefinitionDto extends UpdateWorkflowDefinitionDto {
  @IsInt()
  @Min(0)
  @Max(2147483646)
  expectedRevision!: number;
}
