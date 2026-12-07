import { IsInt, Max, Min } from 'class-validator';

export class PublishWorkflowVersionDto {
  @IsInt()
  @Min(0)
  @Max(2147483647)
  expectedRevision!: number;
}
