import 'dotenv/config';
import { readOutboundPolicy, createSecureHttpTransport } from '@nexus/secure-http';
import { runExecutionJob } from './execution-job-boundary';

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
  readExecutionRedisConnection,
  ExecutionEngine,
  type ExecutionJobData,
} from '@nexus/execution-engine';

import {
  PrismaExecutionStore,
} from './prisma-execution-store';

async function bootstrap() {
  const transport = createSecureHttpTransport(readOutboundPolicy(
    process.env.NODE_ENV, process.env.NEXUS_ALLOW_LOCAL_TEST_HTTP,
  ));
  const connectionString =
    process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not defined for the worker.',
    );
  }

  const redisConnection = readExecutionRedisConnection(
    process.env.REDIS_HOST,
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
      transport,
    );

  const worker =
    new Worker<ExecutionJobData>(
      EXECUTION_QUEUE_NAME,

      async (job) => {
        console.log('[Nexus Worker] Processing execution.');
        return runExecutionJob(engine, job.data?.executionId);
      },

      {
        connection: redisConnection,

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
    () => {
      console.log('[Nexus Worker] Job completed.');
    },
  );

  worker.on(
    'failed',
    (
      _job,
      _error,
    ) => {
      // Do not log raw exceptions or unvalidated job identifiers.
      console.error('[Nexus Worker] Job failed.');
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
    '[Nexus Worker] Redis connection configured.',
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
        () => {
          console.error('[Nexus Worker] Shutdown failed.');
          process.exitCode = 1;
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
        () => {
          console.error('[Nexus Worker] Shutdown failed.');
          process.exitCode = 1;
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