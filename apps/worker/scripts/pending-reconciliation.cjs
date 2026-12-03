'use strict';
const { setTimeout: sleep } = require('node:timers/promises');
const MIN_AGE_MS = 10 * 60 * 1000;
const OBSERVATION_INTERVAL_MS = 1000;
const FAILURE = 'Execution was closed during reconciliation because its queue job could not be found. No automatic replay was performed.';
const SELECT = { id: true, workspaceId: true, status: true, createdAt: true, updatedAt: true, startedAt: true, finishedAt: true,
  steps: { select: { id: true, status: true, startedAt: true, finishedAt: true } } };
const untouchedStep = { status: 'PENDING', startedAt: null, finishedAt: null };
const untouched = s => s.status === 'PENDING' && s.startedAt === null && s.finishedAt === null;
function assertId(id) { if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid execution ID.'); }
async function inspectPending(db, queueExists, id, now = new Date()) {
  assertId(id);
  const row = await db.workflowExecution.findUnique({ where: { id }, select: SELECT });
  if (!row) return { decision: 'NOT_FOUND', row: null };
  if (row.status === 'RUNNING') return { decision: 'RUNNING_REQUIRES_REVIEW', row };
  if (row.status !== 'PENDING') return { decision: 'TERMINAL', row };
  if (row.startedAt !== null || row.finishedAt !== null || !row.steps.length || !row.steps.every(untouched)) return { decision: 'INCONSISTENT_PENDING_REQUIRES_REVIEW', row };
  if (now.getTime() - Math.max(row.createdAt.getTime(), row.updatedAt.getTime()) < MIN_AGE_MS) return { decision: 'TOO_RECENT', row };
  try {
    const exists = await queueExists(id);
    return { decision: exists === true ? 'QUEUE_JOB_PRESENT' : exists === false ? 'CANDIDATE' : 'QUEUE_UNKNOWN', row };
  } catch { return { decision: 'QUEUE_UNKNOWN', row }; }
}
// This is an explicit maintenance action, never a scheduled replay. A queue read is not a distributed lock.
async function reconcilePending(db, queueExists, id, { wait = sleep, clock = () => new Date() } = {}) {
  const first = await inspectPending(db, queueExists, id, clock());
  if (first.decision !== 'CANDIDATE') return first.decision;
  await wait(OBSERVATION_INTERVAL_MS);
  const second = await inspectPending(db, queueExists, id, clock());
  if (second.decision !== 'CANDIDATE') return second.decision;
  const row = second.row;
  if (first.row.updatedAt.getTime() !== row.updatedAt.getTime() || first.row.createdAt.getTime() !== row.createdAt.getTime() || first.row.workspaceId !== row.workspaceId || first.row.steps.length !== row.steps.length || first.row.steps.some(s => !row.steps.some(t => t.id === s.id))) return 'CHANGED';
  const finishedAt = clock();
  return db.$transaction(async tx => {
    const changed = await tx.workflowExecution.updateMany({ where: { id, workspaceId: row.workspaceId, status: 'PENDING', startedAt: null, finishedAt: null, createdAt: row.createdAt, updatedAt: row.updatedAt,
      steps: { every: untouchedStep } }, data: { status: 'FAILED', error: FAILURE, finishedAt, durationMs: 0 } });
    if (changed.count === 0) return 'CHANGED';
    if (changed.count !== 1) throw new Error('Unexpected reconciliation count.');
    const steps = await tx.workflowExecutionStep.updateMany({ where: { executionId: id, id: { in: row.steps.map(s => s.id) }, ...untouchedStep }, data: { status: 'SKIPPED', finishedAt, durationMs: 0 } });
    if (steps.count !== row.steps.length) throw new Error('Reconciliation step count changed; transaction must roll back.');
    return 'CLOSED';
  });
}
function bounded(operation, ms = 5000) {
  let timer;
  return Promise.race([Promise.resolve().then(operation), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Queue observation timed out.')), ms); })]).finally(() => clearTimeout(timer));
}
// Queue metadata updates disabled. Inspect only the deterministic job hash, not job payloads.
function createQueueObserver(Queue, name, host, port) {
  const queue = new Queue(name, { prefix: 'bull', skipMetasUpdate: true, connection: { host, port, enableOfflineQueue: false, maxRetriesPerRequest: 0, autoResendUnfulfilledCommands: false, connectTimeout: 3000, commandTimeout: 4000 } });
  queue.on('error', () => {});
  return { exists: id => bounded(async () => {
    assertId(id);
    // BullMQ v6 exposes the Redis connection on its concrete backend.
    const client = await queue.getBackend().client;
    const exists = await client.exists(queue.toKey(id));
    if (exists !== 0 && exists !== 1) throw new Error('Unknown queue observation.');
    return exists === 1;
  }), close: () => queue.close() };
}
module.exports = { MIN_AGE_MS, FAILURE, inspectPending, reconcilePending, createQueueObserver, bounded };
