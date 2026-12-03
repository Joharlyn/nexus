import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { EXECUTION_QUEUE_NAME, type ExecutionJobData } from '@nexus/execution-engine';
import { BoundedExecutionProducer } from './bounded-execution-producer';

@Injectable()
export class ExecutionQueueService implements OnModuleDestroy {
  private readonly queue: Queue<ExecutionJobData>;
  private readonly producer: BoundedExecutionProducer;
  private readonly logger = new Logger(ExecutionQueueService.name);
  private lastWarningAt = -Infinity;

  constructor() {
    const host = process.env.REDIS_HOST?.trim() || '127.0.0.1';
    const port = this.readRedisPort(process.env.REDIS_PORT);
    this.queue = new Queue<ExecutionJobData>(EXECUTION_QUEUE_NAME, {
      connection: {
        host,
        port,
        // Producer only. The worker retains its independent blocking connection.
        enableOfflineQueue: false,
        maxRetriesPerRequest: 0,
        autoResendUnfulfilledCommands: false,
        connectTimeout: 3_000,
        commandTimeout: 4_000,
      },
    });
    this.queue.on('error', () => {
      const now = Date.now();
      if (now - this.lastWarningAt >= 60_000) {
        this.lastWarningAt = now;
        this.logger.warn('Execution queue connection error.');
      }
    });
    this.producer = new BoundedExecutionProducer(this.queue);
  }

  async enqueue(executionId: string): Promise<void> {
    await this.producer.enqueue(executionId);
  }

  async onModuleDestroy() {
    this.producer.stop();
    await this.queue.close();
  }

  private readRedisPort(value: string | undefined) {
    if (!value) return 6379;
    const port = Number(value);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error('REDIS_PORT must be a valid TCP port.');
    }
    return port;
  }
}
