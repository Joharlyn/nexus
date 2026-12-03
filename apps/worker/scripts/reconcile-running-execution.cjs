'use strict';
require('dotenv/config');
const { PrismaClient } = require('@nexus/database');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Queue } = require('bullmq');
const { EXECUTION_QUEUE_NAME } = require('@nexus/execution-engine');
const { createQueueObserver } = require('./pending-reconciliation.cjs');
const { inspectRunning, reconcileRunning } = require('./running-reconciliation.cjs');
async function main() {
  const args = process.argv.slice(2);
  if (!(args.length === 2 || args.length === 4) || args[0] !== '--id' || !/^[A-Za-z0-9_-]{1,128}$/.test(args[1]) || (args.length === 4 && (args[2] !== '--apply' || args[3] !== '--maintenance-confirmed'))) throw new Error('Usage: reconcile-running-execution.cjs --id ID [--apply --maintenance-confirmed]');
  const apply = args.length === 4;
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required.');
  const host = process.env.REDIS_HOST?.trim() || '127.0.0.1';
  const port = Number(process.env.REDIS_PORT || 6379);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid Redis port.');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 }) });
  const observer = createQueueObserver(Queue, EXECUTION_QUEUE_NAME, host, port);
  try {
    await db.$connect();
    const identity = await db.$queryRaw`SELECT current_database() AS name`;
    console.log(JSON.stringify({ mode: apply ? 'APPLY' : 'READ_ONLY', database: identity[0]?.name, queue: EXECUTION_QUEUE_NAME, redisHost: host, redisPort: port }));
    if (apply) {
      const decision = await reconcileRunning(db, observer.exists, args[1], {maintenanceConfirmed:true});
      console.log(JSON.stringify({ id: args[1], decision }));
      if (decision !== 'CLOSED') process.exitCode = 2;
    } else {
      const { decision, row } = await inspectRunning(db, observer.exists, args[1]);
      console.log(JSON.stringify({ id: args[1], decision, status: row?.status, createdAt: row?.createdAt, updatedAt: row?.updatedAt, startedAt: row?.startedAt, finishedAt: row?.finishedAt, steps: row?.steps.map(s => s.status) }, null, 2));
      if (decision === 'QUEUE_UNKNOWN') process.exitCode = 2;
    }
  } finally { try { await observer.close(); } finally { await db.$disconnect(); } }
}
main().catch(() => { console.error('Reconciliation could not be confirmed. Check arguments and service configuration; inspect the persisted state before retrying.'); process.exitCode = 1; });
