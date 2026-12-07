import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { ExecutionQueueService } from '../execution/execution-queue.service';
import { ExecutionService } from '../execution/execution.service';
import { WorkflowService } from './workflow.service';

type Node = { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> };
type Edge = { id: string; source: string; target: string; sourceHandle?: unknown };
type Definition = { nodes: Node[]; edges: Edge[] };
const node = (id: string, type: string, data: Record<string, unknown> = {}): Node => ({ id, type, position: { x: 0, y: 0 }, data });
const edge = (source: string, target: string, sourceHandle?: unknown): Edge => ({ id: `${source}-${target}`, source, target, ...(sourceHandle !== undefined && { sourceHandle }) });
const config = () => ({ left: { kind: 'reference', value: '{{nodes.start.output.started}}' }, operator: 'eq', right: { kind: 'literal', value: true } });
function definition(): Definition {
  return {
    nodes: [node('start', 'start'), node('check', 'condition', { label: ' Check ', conditionConfig: config() }),
      node('yes', 'httpRequest', { apiId: 'a', endpointId: 'ep' }), node('no', 'end'), node('end', 'end')],
    edges: [edge('start', 'check'), edge('check', 'yes', 'true'), edge('check', 'no', 'false'), edge('yes', 'end')],
  };
}
type Created = { definition: Definition; steps: { create: Array<{nodeId: string; nodeType: string; nodeLabel: string; sequence: number; method: string | null; url: string | null; status: string}> } };
function fixture(initial: Definition = definition()) {
  const writes: Definition[] = [];
  const executions: Created[] = [];
  const queued: string[] = [];
  let stored = initial;
  const prisma = {
    workspaceMember: { findFirst: async () => ({ workspaceId: 'w', role: 'OWNER' }) },
    workflow: { findFirst: async () => ({ id: 'wf', workspaceId: 'w', versions: [{ id: 'v', status: 'PUBLISHED', definition: stored }] }) },
    workflowVersion: {
      findFirst: async () => ({ id: 'v', status: 'DRAFT', version: 1, revision: 0 }),
      update: async (args: { data: { definition: Definition } }) => { stored = args.data.definition; writes.push(stored); return { definition: stored }; },
    },
    apiEndpoint: { findMany: async () => [{ id: 'ep', apiId: 'a', name: 'Get Product', method: 'GET', path: '/products', api: { name: 'Test', baseUrl: 'https://example.com' } }] },
    workflowExecution: {
      create: async (args: { data: Created }) => { executions.push(args.data); return { id: 'ex' }; },
      findFirst: async () => ({ id: 'ex', status: 'PENDING' }),
    },
  } as unknown as PrismaService;
  const queue = { enqueue: async (id: string) => { queued.push(id); } } as unknown as ExecutionQueueService;
  const workflows = new WorkflowService(prisma);
  const runs = new ExecutionService(prisma, queue);
  return { writes, executions, queued,
    save: (d: Definition) => workflows.updateDefinition('u', 'wf', 'v', { ...d, expectedRevision: 0 }),
    validate: (d: Definition) => workflows.validateDefinition('u', 'wf', 'v', d),
    run: () => runs.create('u', { workflowId: 'wf', versionId: 'v' }),
  };
}

describe('Conditional workflow backend integration', () => {
  it('saves a normalized condition and preserves both handles and authoritative HTTP metadata', async () => {
    const f = fixture(); await f.save(definition());
    expect(f.writes[0].nodes[1].data).toEqual({ label: 'Check', conditionConfig: config() });
    expect(f.writes[0].edges.map(e => e.sourceHandle)).toEqual([null, 'true', 'false', null]);
    expect(f.writes[0].nodes[2].data.method).toBe('GET');
  });
  it('allows saving an unconfigured condition draft but marks it invalid for execution', async () => {
    const f = fixture(); const d = definition(); d.nodes[1].data = {};
    await f.save(d);
    expect(f.writes[0].nodes[1].data).toEqual({ label: 'Condition' });
    expect((await f.validate(d)).valid).toBe(false);
  });
  it('rejects malformed supplied configuration before saving', async () => {
    const f = fixture(); const d = definition(); d.nodes[1].data.conditionConfig = { operator: 'eval' };
    await expect(f.save(d)).rejects.toBeInstanceOf(BadRequestException); expect(f.writes.length).toBe(0);
  });
  it('validates a complete condition without saving', async () => {
    const f = fixture(); expect(await f.validate(definition())).toEqual({ valid: true, issues: [] }); expect(f.writes.length).toBe(0);
  });
  it('allows a missing branch in a draft but rejects it during validation', async () => {
    const f = fixture(); const d = definition(); d.nodes = d.nodes.filter(n => n.id !== 'no'); d.edges = d.edges.filter(e => e.sourceHandle !== 'false');
    await f.save(d); const result = await f.validate(d);
    expect(result.valid).toBe(false); expect(result.issues[0].code).toBe('INVALID_CONDITIONAL_GRAPH');
  });
  it('rejects a downstream condition reference during validation', async () => {
    const f = fixture(); const d = definition(); d.nodes[1].data.conditionConfig = { ...config(), left: { kind: 'reference', value: '{{nodes.yes.output.body.id}}' } };
    expect((await f.validate(d)).valid).toBe(false);
  });
  it('rejects reserved handles on non-condition nodes', async () => {
    const f = fixture(); const d = definition(); d.edges[0].sourceHandle = 'true';
    expect((await f.validate(d)).valid).toBe(false);
  });
  it('rejects non-string source handles instead of silently normalizing them', async () => {
    const f = fixture(); const d = definition(); d.edges[1].sourceHandle = true;
    await expect(f.save(d)).rejects.toBeInstanceOf(BadRequestException); expect(f.writes.length).toBe(0);
  });
  it('queues the saved conditional graph with snapshot handles and metadata for every branch', async () => {
    const f = fixture(); await f.save(definition()); await f.run();
    expect(f.queued).toEqual(['ex']); expect(f.executions.length).toBe(1);
    const saved = f.executions[0]; expect(saved.definition.edges.map(e => e.sourceHandle)).toEqual([null, 'true', 'false', null]);
    expect(saved.definition.nodes[1].data.conditionConfig).toEqual(config());
    const steps = saved.steps.create;
    expect(steps.map(s => s.nodeId)).toEqual(['start', 'check', 'yes', 'no', 'end']);
    expect(steps[1]).toEqual({ nodeId: 'check', nodeType: 'condition', nodeLabel: 'Check', sequence: 2, method: null, url: null, status: 'PENDING' });
    expect(steps[2].url).toBe('https://example.com/products');
    expect(steps.every(s => s.status === 'PENDING')).toBe(true);
  });
  it('rejects missing branch before creating or enqueueing a run', async () => {
    const f = fixture(); const d = definition(); d.edges[2].sourceHandle = 'true'; await f.save(d);
    await expect(f.run()).rejects.toBeInstanceOf(BadRequestException); expect(f.executions.length).toBe(0); expect(f.queued.length).toBe(0);
  });
  it('rejects malformed stored conditions even when bypassing draft normalization', async () => {
    const d = definition(); d.nodes[1].data.conditionConfig = null; const f = fixture(d);
    await expect(f.run()).rejects.toBeInstanceOf(BadRequestException); expect(f.executions.length).toBe(0); expect(f.queued.length).toBe(0);
  });
  it('rejects unsupported stored node types before creating or enqueueing a run', async () => {
    const d = definition(); d.nodes[1].type = 'unknown'; const f = fixture(d);
    await expect(f.run()).rejects.toBeInstanceOf(BadRequestException); expect(f.executions.length).toBe(0); expect(f.queued.length).toBe(0);
  });
});
