import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { ExecutionQueueService } from './execution-queue.service';
import { ExecutionService } from './execution.service';

type Status = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
type QueueScenario = {
  queueFailure?: boolean;
  statusAfterEnqueue?: Status;
  transactionFailure?: boolean;
  stepFailure?: boolean;
};

function fixture(path = '/products', extra: Record<string, unknown> = {}, scenario: QueueScenario = {}, versionStatus: string = 'PUBLISHED') {
  const definition = {
    nodes: [
      { id: 'start', type: 'start', position: { x: 0, y: 0 }, data: { label: 'Start' } },
      { id: 'http', type: 'httpRequest', position: { x: 100, y: 0 }, data: {
        label: 'Get products', apiId: 'api-1', endpointId: 'endpoint-1',
        method: 'GET', baseUrl: 'https://dummyjson.com', path, ...extra,
      } },
      { id: 'end', type: 'end', position: { x: 200, y: 0 }, data: { label: 'End' } },
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'http' },
      { id: 'e2', source: 'http', target: 'end' },
    ],
  };
  type CreatedData = {
    definition: typeof definition;
    steps: { create: Array<{ nodeId: string; url: string | null; method: string | null; sequence: number; status: string }> };
  };
  const writes: CreatedData[] = [];
  const queued: string[] = [];
  let status: Status = 'PENDING';
  let transactionCalls = 0;
  const executionUpdates: unknown[] = [];
  const stepUpdates: unknown[] = [];
  const prisma = {
    workspaceMember: { findFirst: async () => ({ workspaceId: 'workspace-1', role: 'OWNER' }) },
    workflow: { findFirst: async () => ({
      id: 'workflow-1', name: 'Workflow', workspaceId: 'workspace-1',
      versions: [{ id: 'version-1', version: 1, status: versionStatus, schemaVersion: 1, definition }],
    }) },
    workflowExecution: {
      create: async (args: { data: CreatedData }) => {
        writes.push(args.data);
        return { id: 'execution-1' };
      },
      findFirst: async () => ({ id: 'execution-1', status }),
    },
    $transaction: async (callback: (tx: {
      workflowExecution: { updateMany: (args: unknown) => Promise<{ count: number }> };
      workflowExecutionStep: { updateMany: (args: unknown) => Promise<{ count: number }> };
    }) => Promise<void>) => {
      transactionCalls++;
      if (scenario.transactionFailure) throw new Error('private database diagnostic');
      const before = status;
      try {
        await callback({
          workflowExecution: { updateMany: async (args) => {
            executionUpdates.push(args);
            if (status !== 'PENDING') return { count: 0 };
            status = 'FAILED';
            return { count: 1 };
          } },
          workflowExecutionStep: { updateMany: async (args) => {
            stepUpdates.push(args);
            if (scenario.stepFailure) throw new Error('private step diagnostic');
            return { count: 3 };
          } },
        });
      } catch (error) { status = before; throw error; }
    },
  };
  const queue = { enqueue: async (id: string) => {
    queued.push(id);
    status = scenario.statusAfterEnqueue ?? status;
    if (scenario.queueFailure) throw new Error('private Redis diagnostic');
  } };
  const service = new ExecutionService(
    prisma as unknown as PrismaService,
    queue as unknown as ExecutionQueueService,
  );
  const execute = () => service.create('user-1', { workflowId: 'workflow-1', versionId: 'version-1' });
  return { execute, writes, queued, executionUpdates, stepUpdates, transactionCalls: () => transactionCalls, status: () => status };
}

describe('ExecutionService HTTP URL preparation', () => {
  it('rejects draft or unknown status before creating execution or enqueueing', async () => {
    for (const versionStatus of ['DRAFT', 'UNKNOWN']) {
      const { execute, writes, queued, transactionCalls, executionUpdates, stepUpdates } = fixture('/products', {}, {}, versionStatus);
      await expect(execute()).rejects.toBeInstanceOf(ConflictException);
      expect(writes).toHaveLength(0);
      expect(queued).toHaveLength(0);
      expect(transactionCalls()).toBe(0);
      expect(executionUpdates).toHaveLength(0);
      expect(stepUpdates).toHaveLength(0);
    }
  });
  it('preserves legacy static endpoints and enqueues the prepared execution', async () => {
    const { execute, writes, queued, transactionCalls } = fixture();
    await execute();
    expect(transactionCalls()).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].steps.create).toEqual([
      expect.objectContaining({ nodeId: 'start', sequence: 1, url: null, status: 'PENDING' }),
      expect.objectContaining({ nodeId: 'http', sequence: 2, method: 'GET', url: 'https://dummyjson.com/products' }),
      expect.objectContaining({ nodeId: 'end', sequence: 3, url: null }),
    ]);
    expect(queued).toEqual(['execution-1']);
  });

  it('resolves colon path parameters before persisting steps', async () => {
    const { execute, writes } = fixture('/products/:id', { requestConfig: { pathParameters: { id: '15' } } });
    await execute();
    expect(writes[0].steps.create[1].url).toBe('https://dummyjson.com/products/15');
  });

  it('resolves brace parameters and preserves the configuration in the execution snapshot', async () => {
    const requestConfig = {
      pathParameters: { id: 'a/b' },
      queryParameters: [{ key: 'select', value: 'title,price', enabled: true }],
      headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
      timeoutMs: 10_000,
    };
    const { execute, writes } = fixture('/products/{id}', { requestConfig });
    await execute();
    expect(writes[0].steps.create[1].url).toBe('https://dummyjson.com/products/a%2Fb?select=title%2Cprice');
    expect(writes[0].definition.nodes[1].data).toMatchObject({ requestConfig });
  });

  it('preserves base path and existing query, repeated keys and disabled rows', async () => {
    const { execute, writes } = fixture('/products?limit=5', {
      baseUrl: 'https://example.com/api/v1',
      requestConfig: { queryParameters: [
        { key: 'tag', value: 'a', enabled: true },
        { key: 'tag', value: 'b', enabled: true },
        { key: 'skip', value: '2', enabled: false },
      ] },
    });
    await execute();
    expect(writes[0].steps.create[1].url).toBe('https://example.com/api/v1/products?limit=5&tag=a&tag=b');
  });

  it('rejects missing required path parameters without creating or queueing an execution', async () => {
    const { execute, writes, queued } = fixture('/products/:id');
    await expect(execute()).rejects.toBeInstanceOf(BadRequestException);
    await expect(execute()).rejects.toThrow(/HTTP Request node http:.*id/);
    expect(writes).toHaveLength(0);
    expect(queued).toHaveLength(0);
  });

  it('rejects invalid base protocols without creating or queueing an execution', async () => {
    const { execute, writes, queued } = fixture('/products', { baseUrl: 'ftp://example.com' });
    await expect(execute()).rejects.toBeInstanceOf(BadRequestException);
    expect(writes).toHaveLength(0);
    expect(queued).toHaveLength(0);
  });

  it('rejects malformed stored configuration before creating or queueing an execution', async () => {
    const { execute, writes, queued } = fixture('/products', { requestConfig: { timeoutMs: -1 } });
    await expect(execute()).rejects.toBeInstanceOf(BadRequestException);
    expect(writes).toHaveLength(0);
    expect(queued).toHaveLength(0);
  });

  it('rejects GET with a JSON body before creating or queueing execution', async () => {
    const { execute, writes, queued } = fixture('/products', { requestConfig: { body: null } });
    await expect(execute()).rejects.toThrow(/GET requests/);
    expect(writes).toHaveLength(0);
    expect(queued).toHaveLength(0);
  });

  it('accepts POST JSON body and preserves it in the snapshot', async () => {
    const { execute, writes, queued } = fixture('/products/add', { method: 'POST', requestConfig: { body: { title: 'Nexus' } } });
    await execute();
    expect(writes[0].definition.nodes[1].data).toMatchObject({ requestConfig: { body: { title: 'Nexus' } } });
    expect(queued).toEqual(['execution-1']);
  });

  it('defers dynamic URL and preserves the opted-in snapshot before queueing', async () => {
    const requestConfig = { dynamicReferences: true, pathParameters: { id: '{{nodes.start.output.nodeId}}' } };
    const { execute, writes, queued } = fixture('/products/:id', { requestConfig });
    await execute();
    expect(writes[0].steps.create[1].url).toBeNull();
    expect(writes[0].definition.nodes[1].data).toMatchObject({ requestConfig });
    expect(queued).toEqual(['execution-1']);
  });

  it('rejects a downstream reference before creating or queueing execution', async () => {
    const { execute, writes, queued } = fixture('/products/:id', { requestConfig: { dynamicReferences: true, pathParameters: { id: '{{nodes.end.output.nodeId}}' } } });
    await expect(execute()).rejects.toThrow(/ancestor/);
    expect(writes).toHaveLength(0);
    expect(queued).toHaveLength(0);
  });
});


describe('ExecutionService retry readiness', () => {
  it('retains retry policy in the queued snapshot', async () => {
    const retryPolicy = { maxAttempts: 2, backoff: 'fixed', initialDelayMs: 250, maxDelayMs: 1000 };
    const { execute, writes, queued } = fixture('/products', { requestConfig: { retryPolicy } });
    await execute();
    expect(writes[0].definition.nodes[1].data).toMatchObject({ requestConfig: { retryPolicy } });
    expect(queued).toEqual(['execution-1']);
  });
  it('rejects non-GET retries before creating or queueing', async () => {
    const { execute, writes, queued } = fixture('/products', { method: 'POST', requestConfig: { retryPolicy: { maxAttempts: 2 } } });
    await expect(execute()).rejects.toThrow(BadRequestException);
    expect(writes).toHaveLength(0);
    expect(queued).toHaveLength(0);
  });
  it('rejects malformed retry policies before creating or queueing', async () => {
    const { execute, writes, queued } = fixture('/products', { requestConfig: { retryPolicy: { maxAttempts: 0 } } });
    await expect(execute()).rejects.toThrow(BadRequestException);
    expect(writes).toHaveLength(0);
    expect(queued).toHaveLength(0);
  });
});


describe('ExecutionService enqueue compensation', () => {
  it('atomically closes an unclaimed execution and its pending steps with safe diagnostics', async () => {
    const f = fixture('/products', {}, { queueFailure: true });
    await expect(f.execute()).resolves.toEqual({ id: 'execution-1', status: 'FAILED' });
    expect(f.transactionCalls()).toBe(1);
    expect(f.queued).toEqual(['execution-1']);
    expect(f.executionUpdates).toEqual([{
      where: { id: 'execution-1', workspaceId: 'workspace-1', status: 'PENDING' },
      data: { status: 'FAILED', error: 'Execution could not be confirmed in the queue before processing.', finishedAt: expect.any(Date), durationMs: 0 },
    }]);
    const finishedAt = (f.executionUpdates[0] as { data: { finishedAt: Date } }).data.finishedAt;
    expect(f.stepUpdates).toEqual([{
      where: { executionId: 'execution-1', status: 'PENDING' },
      data: { status: 'SKIPPED', finishedAt, durationMs: 0 },
    }]);
  });

  it.each(['RUNNING', 'COMPLETED', 'FAILED'] as const)('preserves a %s execution when compensation loses the claim race', async (status) => {
    const f = fixture('/products', {}, { queueFailure: true, statusAfterEnqueue: status });
    await expect(f.execute()).resolves.toEqual({ id: 'execution-1', status });
    expect(f.transactionCalls()).toBe(1);
    expect(f.executionUpdates).toHaveLength(1);
    expect(f.stepUpdates).toHaveLength(0);
    expect(f.queued).toHaveLength(1);
  });

  it('reports a safe 503 with the existing ID if the compensation database is unavailable', async () => {
    const f = fixture('/products', {}, { queueFailure: true, transactionFailure: true });
    const error = await f.execute().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getResponse()).toEqual({
      message: 'The execution queue outcome could not be confirmed.', executionId: 'execution-1',
    });
    expect(f.queued).toHaveLength(1);
    expect(f.stepUpdates).toHaveLength(0);
  });

  it('requests both writes inside one transaction and reports an unknown outcome if step persistence fails', async () => {
    const f = fixture('/products', {}, { queueFailure: true, stepFailure: true });
    await expect(f.execute()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(f.transactionCalls()).toBe(1);
    expect(f.executionUpdates).toHaveLength(1);
    expect(f.stepUpdates).toHaveLength(1);
    expect(f.status()).toBe('PENDING'); // simulated rollback, not a real PostgreSQL test
    expect(f.queued).toHaveLength(1);
  });
  it('rejects missing membership before accessing executions or enqueueing', async () => {
    const prisma = {
      workspaceMember: { findFirst: jest.fn().mockResolvedValue(null) },
      workflow: { findFirst: jest.fn() },
      workflowExecution: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
    };
    const queue = { enqueue: jest.fn() };
    const service = new ExecutionService(prisma as unknown as PrismaService, queue as unknown as ExecutionQueueService);
    const userId = 'user-without-workspace';
    await expect(service.create(userId, { workflowId: 'workflow-1', versionId: 'version-1' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.findAll(userId)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.findOne(userId, 'execution-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.workflow.findFirst).not.toHaveBeenCalled();
    expect(prisma.workflowExecution.findFirst).not.toHaveBeenCalled();
    expect(prisma.workflowExecution.findMany).not.toHaveBeenCalled();
    expect(prisma.workflowExecution.create).not.toHaveBeenCalled();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });
});
