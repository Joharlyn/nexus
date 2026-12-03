import 'dotenv/config';

import {
  Worker,
} from 'bullmq';

import {
  PrismaPg,
} from '@prisma/adapter-pg';

import {
  PrismaClient,
} from '@nexus/database';

import {
  EXECUTION_QUEUE_NAME,
  ExecutionEngine,
  type ExecutionJobData,
} from '@nexus/execution-engine';

import {
  PrismaExecutionStore,
} from './prisma-execution-store';

function readRedisPort(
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

async function bootstrap() {
  const connectionString =
    process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not defined for the worker.',
    );
  }

  const redisHost =
    process.env.REDIS_HOST?.trim() ||
    '127.0.0.1';

  const redisPort =
    readRedisPort(
      process.env.REDIS_PORT,
    );

  const adapter =
    new PrismaPg({
      connectionString,
    });

  const prisma =
    new PrismaClient({
      adapter,
    });

  await prisma.$connect();

  const store =
    new PrismaExecutionStore(
      prisma,
    );

  const engine =
    new ExecutionEngine(
      store,
    );

  const worker =
    new Worker<ExecutionJobData>(
      EXECUTION_QUEUE_NAME,

      async (job) => {
        const executionId =
          job.data.executionId;

        if (
          !executionId ||
          typeof executionId !==
            'string'
        ) {
          throw new Error(
            'Execution job does not contain a valid executionId.',
          );
        }

        console.log(
          `[Nexus Worker] Processing execution ${executionId}`,
        );

        await engine.run(
          executionId,
        );

        return {
          executionId,
        };
      },

      {
        connection: {
          host:
            redisHost,

          port:
            redisPort,
        },

        /*
         * We can process several independent
         * workflows concurrently without
         * blocking the API process.
         */
        concurrency:
          4,
      },
    );

  worker.on(
    'completed',
    (job) => {
      console.log(
        `[Nexus Worker] Job ${job.id} completed.`,
      );
    },
  );

  worker.on(
    'failed',
    (
      job,
      _error,
    ) => {
      // Raw errors can include driver arguments or request data. Keep only the job ID.
      console.error(`[Nexus Worker] Job ${job?.id ?? 'unknown'} failed.`);
    },
  );

  worker.on(
    'error',
    (_error) => {
      console.error('[Nexus Worker] BullMQ worker error.');
    },
  );

  console.log(
    '[Nexus Worker] Started successfully.',
  );

  console.log(
    `[Nexus Worker] Redis: ${redisHost}:${redisPort}`,
  );

  console.log(
    `[Nexus Worker] Queue: ${EXECUTION_QUEUE_NAME}`,
  );

  let shuttingDown =
    false;

  async function shutdown(
    signal: string,
  ) {
    if (shuttingDown) {
      return;
    }

    shuttingDown =
      true;

    console.log(
      `[Nexus Worker] ${signal} received. Shutting down...`,
    );

    await worker.close();

    await prisma.$disconnect();

    console.log(
      '[Nexus Worker] Shutdown complete.',
    );
  }

  process.on(
    'SIGINT',
    () => {
      void shutdown(
        'SIGINT',
      ).then(
        () => {
          process.exitCode =
            0;
        },
      );
    },
  );

  process.on(
    'SIGTERM',
    () => {
      void shutdown(
        'SIGTERM',
      ).then(
        () => {
          process.exitCode =
            0;
        },
      );
    },
  );
}

void bootstrap().catch(
  (_error: unknown) => {
    console.error('[Nexus Worker] Failed to start. Check server configuration and dependencies.');

    process.exitCode =
      1;
  },
);