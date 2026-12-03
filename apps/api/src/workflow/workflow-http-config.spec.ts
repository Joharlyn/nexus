import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { WorkflowService } from './workflow.service';

const configuration = {
  pathParameters: { id: '15' },
  queryParameters: [
    { key: 'select', value: 'title,price', enabled: true },
    { key: 'select', value: 'description', enabled: false },
  ],
  headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
  timeoutMs: 10_000,
};

function definition(extra: Record<string, unknown> = {}) {
  return {
    nodes: [
      { id: 'start', type: 'start', position: { x: 0, y: 0 }, data: { label: 'Start' } },
      {
        id: 'http', type: 'httpRequest', position: { x: 100, y: 0 },
        data: { apiId: 'api-1', endpointId: 'endpoint-1', ...extra },
      },
      { id: 'end', type: 'end', position: { x: 200, y: 0 }, data: { label: 'End' } },
    ],
    edges: [
      { id: 'edge-1', source: 'start', target: 'http' },
      { id: 'edge-2', source: 'http', target: 'end' },
    ],
  };
}

function fixture(method = 'GET') {
  const writes: unknown[] = [];
  const prisma = {
    workspaceMember: { findFirst: async () => ({ workspaceId: 'workspace-1', role: 'OWNER' }) },
    workflow: { findFirst: async () => ({ id: 'workflow-1' }) },
    workflowVersion: {
      findFirst: async () => ({ id: 'version-1', version: 1, status: 'DRAFT' }),
      update: async (args: { data: { definition: unknown } }) => {
        writes.push(args.data.definition);
        return { id: 'version-1', definition: args.data.definition };
      },
    },
    apiEndpoint: {
      findMany: async () => [{
        id: 'endpoint-1', apiId: 'api-1', name: 'Get Product',
        method, path: '/products/:id',
        api: { name: 'DummyJSON', baseUrl: 'https://dummyjson.com' },
      }],
    },
  };
  const service = new WorkflowService(prisma as unknown as PrismaService);
  return { service, writes };
}

function savedNode(writes: unknown[]) {
  const saved = writes[0] as { nodes: Array<{ data: Record<string, unknown> }> };
  return saved.nodes[1].data;
}

describe('WorkflowService HTTP request configuration', () => {
  it('persists normalized advanced configuration through registry hydration', async () => {
    const { service, writes } = fixture();
    await service.updateDefinition('user-1', 'workflow-1', 'version-1', definition({ requestConfig: configuration }));
    expect(writes).toHaveLength(1);
    expect(savedNode(writes).requestConfig).toEqual(configuration);
  });

  it('keeps legacy node definitions compatible without adding a configuration field', async () => {
    const { service, writes } = fixture();
    await service.updateDefinition('user-1', 'workflow-1', 'version-1', definition());
    expect(writes).toHaveLength(1);
    expect(savedNode(writes)).not.toHaveProperty('requestConfig');
  });

  it('uses authoritative registry metadata instead of client-supplied endpoint metadata', async () => {
    const { service, writes } = fixture();
    await service.updateDefinition('user-1', 'workflow-1', 'version-1', definition({
      requestConfig: configuration, method: 'DELETE', path: '/forged',
      baseUrl: 'https://example.com', label: 'Forged',
    }));
    expect(savedNode(writes)).toMatchObject({
      method: 'GET', path: '/products/:id', baseUrl: 'https://dummyjson.com',
      label: 'Get Product', requestConfig: configuration,
    });
  });

  it('preserves explicit JSON null and supplies defaults for partial configurations', async () => {
    const { service, writes } = fixture();
    await service.updateDefinition('user-1', 'workflow-1', 'version-1', definition({ requestConfig: { body: null } }));
    expect(savedNode(writes).requestConfig).toEqual({
      pathParameters: {}, queryParameters: [], headers: [], timeoutMs: 15_000, body: null,
    });
  });

  it('rejects invalid configuration before persistence', async () => {
    const { service, writes } = fixture();
    await expect(service.updateDefinition('user-1', 'workflow-1', 'version-1', definition({ requestConfig: { timeoutMs: -1 } })))
      .rejects.toThrow(BadRequestException);
    expect(writes).toHaveLength(0);
  });

  it('also rejects invalid configuration in the validation endpoint', async () => {
    const { service, writes } = fixture();
    await expect(service.validateDefinition('user-1', 'workflow-1', 'version-1', definition({
      requestConfig: { headers: [{ key: 'Authorization', value: 'example', enabled: false }] },
    }))).rejects.toThrow(BadRequestException);
    expect(writes).toHaveLength(0);
  });

  it('validates a configured graph without persisting it', async () => {
    const { service, writes } = fixture();
    const result = await service.validateDefinition('user-1', 'workflow-1', 'version-1', definition({ requestConfig: configuration }));
    expect(result.valid).toBe(true);
    expect(writes).toHaveLength(0);
  });

  it('allows saving incomplete path parameters in a draft but rejects execution readiness validation', async () => {
    const { service, writes } = fixture();
    const draft = definition({ requestConfig: { pathParameters: { id: '' } } });
    await service.updateDefinition('user-1', 'workflow-1', 'version-1', draft);
    expect(writes).toHaveLength(1);
    await expect(service.validateDefinition('user-1', 'workflow-1', 'version-1', draft)).rejects.toThrow(/Path parameter/);
    expect(writes).toHaveLength(1);
  });

  it('rejects legacy dynamic endpoints without required path parameters during validation', async () => {
    const { service, writes } = fixture();
    await expect(service.validateDefinition('user-1', 'workflow-1', 'version-1', definition())).rejects.toThrow(/Path parameter/);
    expect(writes).toHaveLength(0);
  });

  it('rejects a GET body during readiness validation', async () => {
    const { service, writes } = fixture();
    const draft = definition({ requestConfig: { pathParameters: { id: '15' }, body: null } });
    await expect(service.validateDefinition('user-1', 'workflow-1', 'version-1', draft)).rejects.toThrow(/GET requests/);
    expect(writes).toHaveLength(0);
  });

  it('persists explicit dynamic opt-in and validates ancestor references', async () => {
    const { service, writes } = fixture();
    const draft = definition({ requestConfig: { dynamicReferences: true, pathParameters: { id: '{{nodes.start.output.nodeId}}' } } });
    await service.updateDefinition('user-1', 'workflow-1', 'version-1', draft);
    expect(savedNode(writes).requestConfig).toMatchObject({ dynamicReferences: true });
    expect((await service.validateDefinition('user-1', 'workflow-1', 'version-1', draft)).valid).toBe(true);
  });

  it('rejects a downstream reference during readiness validation', async () => {
    const { service } = fixture();
    const draft = definition({ requestConfig: { dynamicReferences: true, pathParameters: { id: '{{nodes.end.output.nodeId}}' } } });
    await expect(service.validateDefinition('user-1', 'workflow-1', 'version-1', draft)).rejects.toThrow(/ancestor/);
  });
});


describe('WorkflowService retry policy integration', () => {
  it('normalizes and persists retry policy for GET drafts', async () => {
    const { service, writes } = fixture();
    await service.updateDefinition('user-1', 'workflow-1', 'version-1', definition({ requestConfig: { retryPolicy: { maxAttempts: 3 } } }));
    expect(savedNode(writes).requestConfig).toMatchObject({ retryPolicy: { maxAttempts: 3, backoff: 'exponential', initialDelayMs: 1000, maxDelayMs: 10000 } });
  });
  it('rejects retry opt-in on a non-GET registry endpoint despite forged client method', async () => {
    const { service, writes } = fixture('POST');
    await expect(service.updateDefinition('user-1', 'workflow-1', 'version-1', definition({ method: 'GET', requestConfig: { retryPolicy: { maxAttempts: 2 } } }))).rejects.toThrow(BadRequestException);
    expect(writes).toHaveLength(0);
  });
  it('rejects malformed retry policies before saving', async () => {
    const { service, writes } = fixture();
    await expect(service.updateDefinition('user-1', 'workflow-1', 'version-1', definition({ requestConfig: { retryPolicy: { maxAttempts: 5 } } }))).rejects.toThrow(BadRequestException);
    expect(writes).toHaveLength(0);
  });
});
