import {
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';

import { Queue } from 'bullmq';

import {
  EXECUTION_JOB_NAME,
  EXECUTION_QUEUE_NAME,
  type ExecutionJobData,
} from '@nexus/execution-engine';

@Injectable()
export class ExecutionQueueService
  implements OnModuleDestroy
{
  private readonly queue:
    Queue<ExecutionJobData>;

  constructor() {
    const host =
      process.env.REDIS_HOST?.trim() ||
      '127.0.0.1';

    const port =
      this.readRedisPort(
        process.env.REDIS_PORT,
      );

    this.queue =
      new Queue<ExecutionJobData>(
        EXECUTION_QUEUE_NAME,
        {
          connection: {
            host,
            port,
          },
        },
      );
  }

  async enqueue(
    executionId: string,
  ): Promise<void> {
    await this.queue.add(
      EXECUTION_JOB_NAME,
      {
        executionId,
      },
      {
        jobId: executionId,

        // PostgreSQL is our permanent
        // execution history.
        removeOnComplete: true,
      },
    );
  }

  async onModuleDestroy() {
    await this.queue.close();
  }

  private readRedisPort(
    value: string | undefined,
  ) {
    if (!value) {
      return 6379;
    }

    const port =
      Number(value);

    if (
      !Number.isInteger(port) ||
      port <= 0 ||
      port > 65535
    ) {
      throw new Error(
        'REDIS_PORT must be a valid TCP port.',
      );
    }

    return port;
  }
}