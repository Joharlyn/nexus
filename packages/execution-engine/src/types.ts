import type { CredentialSecret } from './credential-config';
import type { RetryAttemptRecord } from './retry-engine';

export type JsonPrimitive =
  | string
  | number
  | boolean
  | null;

export type JsonValue =
  | JsonPrimitive
  | JsonObject
  | JsonValue[];

export type JsonObject = {
  [key: string]: JsonValue;
};

export type ExecutableStep = {
  id: string;
  nodeId: string;
  nodeType: string;
  nodeLabel: string | null;
  sequence: number;
  method: string | null;
  url: string | null;
};

export type StoredExecution = {
  id: string;
  status: string;
  definition: JsonValue;
  steps: ExecutableStep[];
};

export type StepSuccessUpdate = {
  output: JsonValue;
  statusCode: number | null;
  finishedAt: Date;
  durationMs: number;
};

export type StepFailureUpdate = {
  statusCode: number | null;
  output?: JsonValue;
  error: string;
  finishedAt: Date;
  durationMs: number;
};

export interface ExecutionStore {
  /** Server-only capability. Resolve against current owner, API and destination before each HTTP attempt. */
  resolveCredential?(lookup: { executionId: string; credentialId: string; apiId: string; destination: string }): Promise<CredentialSecret>;

  findExecution(
    executionId: string,
  ): Promise<StoredExecution | null>;

  /** Atomically claim only a PENDING execution; false means no ownership was acquired. */
  tryClaimExecution(
    executionId: string,
    startedAt: Date,
  ): Promise<boolean>;

  markStepRunning(
    stepId: string,
    startedAt: Date,
    input: JsonObject,
  ): Promise<void>;

  markStepRequestUrl(stepId: string, url: string): Promise<void>;

  /** Optional for existing stores; retry-enabled execution must require this capability. */
  recordStepRetryAttempt?(stepId: string, record: RetryAttemptRecord): Promise<void>;

  markStepSucceeded(
    stepId: string,
    update: StepSuccessUpdate,
  ): Promise<void>;

  markStepFailed(
    stepId: string,
    update: StepFailureUpdate,
  ): Promise<void>;

  markStepSkipped(
    stepId: string,
    finishedAt: Date,
    reason: 'CONDITION_BRANCH_NOT_SELECTED',
  ): Promise<void>;

  markPendingStepsSkipped(
    executionId: string,
    finishedAt: Date,
  ): Promise<void>;

  markExecutionCompleted(
    executionId: string,
    output: JsonObject,
    finishedAt: Date,
    durationMs: number,
  ): Promise<void>;

  markExecutionFailed(
    executionId: string,
    error: string,
    finishedAt: Date,
    durationMs: number,
  ): Promise<void>;
}