import type {
  ExecutionStore,
  JsonObject,
  JsonValue,
  StepFailureUpdate,
  StepSuccessUpdate,
  StoredExecution,
  RetryAttemptRecord,
} from '@nexus/execution-engine';

import { persistRetryAttempt, RetryAttemptPersistenceError } from '@nexus/execution-engine';

import {
  Prisma,
  PrismaClient,
} from '@nexus/database';

export class PrismaExecutionStore
  implements ExecutionStore
{
  constructor(
    private readonly prisma:
      PrismaClient,
  ) {}

  async findExecution(
    executionId: string,
  ): Promise<StoredExecution | null> {
    const execution =
      await this.prisma.workflowExecution.findUnique({
        where: {
          id:
            executionId,
        },

        select: {
          id: true,
          status: true,
          definition: true,

          steps: {
            orderBy: {
              sequence:
                'asc',
            },

            select: {
              id: true,
              nodeId: true,
              nodeType: true,
              nodeLabel: true,
              sequence: true,
              method: true,
              url: true,
            },
          },
        },
      });

    if (!execution) {
      return null;
    }

    return {
      id:
        execution.id,

      status:
        execution.status,

      definition:
        execution.definition as
          JsonValue,

      steps:
        execution.steps,
    };
  }

  async markExecutionRunning(
    executionId: string,
    startedAt: Date,
  ): Promise<void> {
    await this.prisma.workflowExecution.update({
      where: {
        id:
          executionId,
      },

      data: {
        status:
          'RUNNING',

        startedAt,

        error:
          null,
      },
    });
  }

  async markStepRunning(
    stepId: string,
    startedAt: Date,
    input: JsonObject,
  ): Promise<void> {
    await this.prisma.workflowExecutionStep.update({
      where: {
        id:
          stepId,
      },

      data: {
        status:
          'RUNNING',

        startedAt,

        input:
          input as
            Prisma.InputJsonValue,

        error:
          null,
      },
    });
  }

  async markStepRequestUrl(stepId: string, url: string): Promise<void> {
    await this.prisma.workflowExecutionStep.update({ where: { id: stepId }, data: { url } });
  }

  async recordStepRetryAttempt(stepId: string, record: RetryAttemptRecord): Promise<void> {
    await persistRetryAttempt({
      read: async () => {
        const step = await this.prisma.workflowExecutionStep.findUnique({
          where: { id: stepId },
          select: { status: true, nodeType: true, retryAttempts: true },
        });
        if (!step || step.status !== 'RUNNING' || step.nodeType !== 'httpRequest') {
          throw new RetryAttemptPersistenceError('Retry attempts require a running HTTP step.');
        }
        return step.retryAttempts;
      },
      compareAndSet: async (previous, next) => {
        const updated = await this.prisma.workflowExecutionStep.updateMany({
          where: {
            id: stepId,
            status: 'RUNNING',
            nodeType: 'httpRequest',
            retryAttempts: { equals: previous === null ? Prisma.DbNull : previous as Prisma.InputJsonValue },
          },
          data: { retryAttempts: next as Prisma.InputJsonValue },
        });
        return updated.count === 1;
      },
    }, record);
  }

  async markStepSucceeded(
    stepId: string,
    update:
      StepSuccessUpdate,
  ): Promise<void> {
    await this.prisma.workflowExecutionStep.update({
      where: {
        id:
          stepId,
      },

      data: {
        status:
          'SUCCESS',

        output:
          update.output as
            Prisma.InputJsonValue,

        statusCode:
          update.statusCode,

        finishedAt:
          update.finishedAt,

        durationMs:
          update.durationMs,
      },
    });
  }

  async markStepFailed(
    stepId: string,
    update:
      StepFailureUpdate,
  ): Promise<void> {
    await this.prisma.workflowExecutionStep.update({
      where: {
        id:
          stepId,
      },

      data: {
        status:
          'FAILED',

        statusCode:
          update.statusCode,

        ...(update.output !==
          undefined && {
          output:
            update.output as
              Prisma.InputJsonValue,
        }),

        error:
          update.error,

        finishedAt:
          update.finishedAt,

        durationMs:
          update.durationMs,
      },
    });
  }

  async markStepSkipped(
    stepId: string,
    finishedAt: Date,
    reason: 'CONDITION_BRANCH_NOT_SELECTED',
  ): Promise<void> {
    // A normal branch omission is not an error and never produces a context output.
    await this.prisma.workflowExecutionStep.update({
      where: { id: stepId },
      data: { status: 'SKIPPED', finishedAt, durationMs: 0, error: null, output: { reason } },
    });
  }

  async markPendingStepsSkipped(
    executionId: string,
    finishedAt: Date,
  ): Promise<void> {
    await this.prisma.workflowExecutionStep.updateMany({
      where: {
        executionId,

        status:
          'PENDING',
      },

      data: {
        status:
          'SKIPPED',

        finishedAt,

        durationMs:
          0,
      },
    });
  }

  async markExecutionCompleted(
    executionId: string,
    output: JsonObject,
    finishedAt: Date,
    durationMs: number,
  ): Promise<void> {
    await this.prisma.workflowExecution.update({
      where: {
        id:
          executionId,
      },

      data: {
        status:
          'COMPLETED',

        output:
          output as
            Prisma.InputJsonValue,

        error:
          null,

        finishedAt,

        durationMs,
      },
    });
  }

  async markExecutionFailed(
    executionId: string,
    error: string,
    finishedAt: Date,
    durationMs: number,
  ): Promise<void> {
    await this.prisma.workflowExecution.update({
      where: {
        id:
          executionId,
      },

      data: {
        status:
          'FAILED',

        error,

        finishedAt,

        durationMs,
      },
    });
  }
}