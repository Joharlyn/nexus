import { ServiceUnavailableException } from '@nestjs/common';

/** A persisted, workspace-scoped execution ID permits recovery without replaying creation. */
export class ExecutionQueueOutcomeUnconfirmedException extends ServiceUnavailableException {
  constructor(readonly executionId: string) {
    super({ message: 'The execution queue outcome could not be confirmed.', executionId });
  }
}
