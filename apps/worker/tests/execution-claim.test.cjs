const test = require('node:test');
const assert = require('node:assert/strict');
const { PrismaExecutionStore } = require('../dist/prisma-execution-store.js');

test('Prisma claim performs a single conditional update and returns true for one row', async () => {
  const startedAt = new Date('2026-12-03T18:00:00Z'); const queries = [];
  const store = new PrismaExecutionStore({ workflowExecution: { updateMany: async q => { queries.push(q); return { count: 1 }; } } });
  assert.equal(await store.tryClaimExecution('run', startedAt), true);
  assert.deepEqual(queries, [{ where: { id: 'run', status: 'PENDING' }, data: { status: 'RUNNING', startedAt, error: null } }]);
});

test('Prisma claim returns false for a nonmatching row', async () => {
  const store = new PrismaExecutionStore({ workflowExecution: { updateMany: async () => ({ count: 0 }) } });
  assert.equal(await store.tryClaimExecution('run', new Date()), false);
});

test('Prisma claim propagates database failure', async () => {
  const error = new Error('synthetic database outage');
  const store = new PrismaExecutionStore({ workflowExecution: { updateMany: async () => { throw error; } } });
  await assert.rejects(store.tryClaimExecution('run', new Date()), error);
});
