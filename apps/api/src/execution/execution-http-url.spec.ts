import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { ExecutionQueueService } from './execution-queue.service';
import { ExecutionService } from './execution.service';

function fixture(path = '/products', extra: Record<string, unknown> = {}) {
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
  const prisma = {
    workspaceMember: { findFirst: async () => ({ workspaceId: 'workspace-1', role: 'OWNER' }) },
    workflow: { findFirst: async () => ({
      id: 'workflow-1', name: 'Workflow', workspaceId: 'workspace-1',
      versions: [{ id: 'version-1', version: 1, status: 'DRAFT', schemaVersion: 1, definition }],
    }) },
    workflowExecution: {
      create: async (args: { data: CreatedData }) => {
        writes.push(args.data);
        return { id: 'execution-1' };
      },
      findFirst: async () => ({ id: 'execution-1', status: 'PENDING' }),
    },
  };
  const queue = { enqueue: async (id: string) => { queued.push(id); } };
  const service = new ExecutionService(
    prisma as unknown as PrismaService,
    queue as unknown as ExecutionQueueService,
  );
  const execute = () => service.create('user-1', { workflowId: 'workflow-1', versionId: 'version-1' });
  return { execute, writes, queued };
}

describe('ExecutionService HTTP URL preparation', () => {
  it('preserves legacy static endpoints and enqueues the prepared execution', async () => {
    const { execute, writes, queued } = fixture();
    await execute();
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
