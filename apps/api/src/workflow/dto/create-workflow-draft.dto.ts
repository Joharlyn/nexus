import { IsString, Length, Matches } from 'class-validator';

export class CreateWorkflowDraftDto {
  @IsString()
  @Length(1, 128)
  @Matches(/^[A-Za-z0-9_-]+$/)
  sourceVersionId!: string;
}
