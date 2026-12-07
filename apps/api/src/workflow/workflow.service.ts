import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '@nexus/database';
import {
  HttpRequestConfigError,
  ConditionConfigError,
  normalizeConditionConfig,
  type ConditionConfig,
  normalizeHttpRequestConfig,
  validateHttpRetryPolicy,
  ExecutionContext,
  validateHttpRequestForExecution,
  type HttpRequestConfig,
} from '@nexus/execution-engine';
import { assertWorkflowCredentialAccess } from '../credentials/credential-workflow-access';
import { PrismaService } from '../prisma/prisma.service';
import { PublishWorkflowVersionDto } from './dto/publish-workflow-version.dto';
import { CreateWorkflowDraftDto } from './dto/create-workflow-draft.dto';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { SaveWorkflowDefinitionDto } from './dto/save-workflow-definition.dto';
import { UpdateWorkflowDefinitionDto } from './dto/update-workflow-definition.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { validateWorkflowGraph } from './workflow-graph-validator';

type JsonObject = {
  [key: string]: unknown;
};

type WorkflowPosition = {
  x: number;
  y: number;
};

type NormalizedStartNode = {
  id: string;
  type: 'start';
  position: WorkflowPosition;
  data: {
    label: string;
  };
};

type NormalizedEndNode = {
  id: string;
  type: 'end';
  position: WorkflowPosition;
  data: {
    label: string;
  };
};

type NormalizedHttpRequestNode = {
  id: string;
  type: 'httpRequest';
  position: WorkflowPosition;
  data: {
    apiId: string;
    endpointId: string;
    label?: string;
    apiName?: string;
    method?: string;
    path?: string;
    baseUrl?: string;
    requestConfig?: HttpRequestConfig;
  };
};

type NormalizedConditionNode = {
  id: string;
  type: 'condition';
  position: WorkflowPosition;
  data: { label: string; conditionConfig?: ConditionConfig };
};

type NormalizedWorkflowNode =
  | NormalizedStartNode
  | NormalizedEndNode
  | NormalizedHttpRequestNode
  | NormalizedConditionNode;

type NormalizedWorkflowEdge = {
  id: string;
  source: string;
  target: string;
  type: string;
  sourceHandle: string | null;
  targetHandle: string | null;
};

const lifecycleVersionSelect = {
  id: true, version: true, status: true, schemaVersion: true, revision: true,
  definition: true, publishedAt: true, createdAt: true, updatedAt: true,
} as const;

@Injectable()
export class WorkflowService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateWorkflowDto) {
    const membership = await this.getMembership(userId);

    return this.prisma.workflow.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        workspaceId: membership.workspaceId,
        createdById: userId,

        versions: {
          create: {
            version: 1,
            schemaVersion: 1,
            definition: {
              nodes: [],
              edges: [],
            },
            createdById: userId,
          },
        },
      },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,

        versions: {
          where: {
            version: 1,
          },
          select: {
            id: true,
            version: true,
            status: true,
            schemaVersion: true,
            revision: true,
            definition: true,
            publishedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });
  }

  async findAll(userId: string) {
    const membership = await this.getMembership(userId);

    return this.prisma.workflow.findMany({
      where: {
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,

        versions: {
          orderBy: {
            version: 'desc',
          },
          take: 1,
          select: {
            id: true,
            version: true,
            status: true,
            schemaVersion: true,
            revision: true,
            publishedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        },

        _count: {
          select: {
            versions: true,
          },
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });
  }

  async findOne(userId: string, workflowId: string) {
    const membership = await this.getMembership(userId);

    const workflow = await this.prisma.workflow.findFirst({
      where: {
        id: workflowId,
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,

        versions: {
          orderBy: {
            version: 'desc',
          },
          select: {
            id: true,
            version: true,
            status: true,
            schemaVersion: true,
            revision: true,
            definition: true,
            publishedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!workflow) {
      throw new NotFoundException('Workflow not found.');
    }

    return workflow;
  }

  async validateDefinition(
    userId: string,
    workflowId: string,
    versionId: string,
    dto: UpdateWorkflowDefinitionDto,
  ) {
    const membership = await this.getMembership(userId);

    const workflow = await this.prisma.workflow.findFirst({
      where: {
        id: workflowId,
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
      },
    });

    if (!workflow) {
      throw new NotFoundException('Workflow not found.');
    }

    const version =
      await this.prisma.workflowVersion.findFirst({
        where: {
          id: versionId,
          workflowId,
        },
        select: {
          id: true,
          version: true,
          status: true,
        },
      });

    if (!version) {
      throw new NotFoundException(
        'Workflow version not found.',
      );
    }

    const definition =
      await this.normalizeDefinition(
        membership.workspaceId,
        dto,
      );

    await assertWorkflowCredentialAccess(this.prisma, membership, definition.nodes);
    const validation = validateWorkflowGraph(definition.nodes, definition.edges);
    if (validation.valid) this.validateExecutableHttpNodes(definition.nodes, definition.edges);
    return validation;
  }

  async updateDefinition(
    userId: string,
    workflowId: string,
    versionId: string,
    dto: SaveWorkflowDefinitionDto,
  ) {
    const membership = await this.getMembership(userId);

    const workflow = await this.prisma.workflow.findFirst({
      where: {
        id: workflowId,
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
      },
    });

    if (!workflow) {
      throw new NotFoundException('Workflow not found.');
    }

    const version =
      await this.prisma.workflowVersion.findFirst({
        where: {
          id: versionId,
          workflowId,
        },
        select: {
          id: true,
          status: true,
          version: true,
          revision: true,
        },
      });

    if (!version) {
      throw new NotFoundException(
        'Workflow version not found.',
      );
    }

    if (version.status !== 'DRAFT') {
      throw new ConflictException(
        'Published workflow versions cannot be edited.',
      );
    }

    if (!Number.isInteger(dto.expectedRevision) || dto.expectedRevision < 0 || dto.expectedRevision > 2147483646) {
      throw new BadRequestException('Invalid workflow revision.');
    }
    if (version.revision !== dto.expectedRevision) {
      throw new ConflictException('Workflow draft changed. Reload before saving.');
    }

    const definition =
      await this.normalizeDefinition(
        membership.workspaceId,
        dto,
      );

    await assertWorkflowCredentialAccess(this.prisma, membership, definition.nodes);
    try {
      return await this.prisma.workflowVersion.update({
        where: {
          id: versionId,
          workflowId,
          status: 'DRAFT',
          revision: dto.expectedRevision,
        },
        data: {
          revision: { increment: 1 },
          definition:
            definition as unknown as Prisma.InputJsonValue,
        },
        select: {
          id: true,
          version: true,
          status: true,
          schemaVersion: true,
          revision: true,
          definition: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('Workflow draft changed. Reload before saving.');
      }
      throw error;
    }
  }

  async update(
    userId: string,
    workflowId: string,
    dto: UpdateWorkflowDto,
  ) {
    const membership = await this.getMembership(userId);

    const existingWorkflow =
      await this.prisma.workflow.findFirst({
        where: {
          id: workflowId,
          workspaceId: membership.workspaceId,
        },
        select: {
          id: true,
        },
      });

    if (!existingWorkflow) {
      throw new NotFoundException('Workflow not found.');
    }

    return this.prisma.workflow.update({
      where: {
        id: workflowId,
      },
      data: {
        ...(dto.name !== undefined && {
          name: dto.name.trim(),
        }),

        ...(dto.description !== undefined && {
          description:
            dto.description.trim() || null,
        }),
      },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async publishVersion(userId: string, workflowId: string, versionId: string, dto: PublishWorkflowVersionDto) {
    const membership = await this.getMembership(userId);
    if (!Number.isInteger(dto.expectedRevision) || dto.expectedRevision < 0 || dto.expectedRevision > 2147483647) {
      throw new BadRequestException('Invalid workflow revision.');
    }
    const version = await this.readLifecycleVersion(membership.workspaceId, workflowId, versionId);
    if (version.status !== 'DRAFT' || version.revision !== dto.expectedRevision) {
      throw new ConflictException('Workflow draft changed or was published. Reload before publishing.');
    }
    const saved = this.readSavedGraph(version.schemaVersion, version.definition);
    const normalized = await this.normalizeDefinition(membership.workspaceId, saved);
    await assertWorkflowCredentialAccess(this.prisma, membership, normalized.nodes);
    if (!isDeepStrictEqual(version.definition, normalized)) {
      throw new ConflictException('Saved definition differs from current registry metadata or format. Resave before publishing.');
    }
    const validation = validateWorkflowGraph(normalized.nodes, normalized.edges);
    if (!validation.valid) {
      throw new BadRequestException({ message: 'The saved workflow is not ready for publication.', issues: validation.issues });
    }
    this.validateExecutableHttpNodes(normalized.nodes, normalized.edges);
    // The definition is never replaced here. Revision and status protect the exact saved graph.
    return this.withLifecycleLock(membership.workspaceId, workflowId, async tx => {
      return tx.workflowVersion.update({
        where: { id: versionId, workflowId, status: 'DRAFT', revision: dto.expectedRevision },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
        select: lifecycleVersionSelect,
      });
    });
  }

  async createDraft(userId: string, workflowId: string, dto: CreateWorkflowDraftDto) {
    const membership = await this.getMembership(userId);
    if (typeof dto.sourceVersionId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(dto.sourceVersionId)) {
      throw new BadRequestException('Invalid source version.');
    }
    const source = await this.readLifecycleVersion(membership.workspaceId, workflowId, dto.sourceVersionId);
    if (source.status !== 'PUBLISHED') throw new ConflictException('Choose a published source version.');
    const saved = this.readSavedGraph(source.schemaVersion, source.definition);
    const normalized = await this.normalizeDefinition(membership.workspaceId, saved);
    // Check both current registry scope and original frozen credential destination.
    await assertWorkflowCredentialAccess(this.prisma, membership, normalized.nodes);
    await assertWorkflowCredentialAccess(this.prisma, membership, saved.nodes as NormalizedWorkflowNode[]);
    return this.withLifecycleLock(membership.workspaceId, workflowId, async tx => {
      const existing = await tx.workflowVersion.findFirst({ where: { workflowId, status: 'DRAFT' }, select: { id: true } });
      if (existing) throw new ConflictException('This workflow already has a draft.');
      const latest = await tx.workflowVersion.findFirst({ where: { workflowId }, orderBy: { version: 'desc' }, select: { version: true } });
      if (!latest || latest.version >= 2147483647) throw new ConflictException('Cannot allocate a new workflow version.');
      return tx.workflowVersion.create({
        data: {
          workflowId, createdById: userId, version: latest.version + 1,
          status: 'DRAFT', revision: 0, schemaVersion: source.schemaVersion,
          definition: source.definition as Prisma.InputJsonValue,
        },
        select: lifecycleVersionSelect,
      });
    });
  }

  async remove(userId: string, workflowId: string) {
    const membership = await this.getMembership(userId);
    return this.withLifecycleLock(membership.workspaceId, workflowId, async tx => {
      const published = await tx.workflowVersion.findFirst({ where: { workflowId, status: 'PUBLISHED' }, select: { id: true } });
      const history = await tx.workflowExecution.findFirst({
        where: { OR: [{ workflowId }, { workflowVersion: { is: { workflowId } } }] }, select: { id: true },
      });
      if (published || history) throw new ConflictException('Workflows with publications or execution history cannot be deleted.');
      await tx.workflow.delete({ where: { id: workflowId } });
      return { message: 'Workflow deleted successfully.' };
    });
  }

  private async readLifecycleVersion(workspaceId: string, workflowId: string, versionId: string) {
    const version = await this.prisma.workflowVersion.findFirst({
      where: { id: versionId, workflowId, workflow: { workspaceId } },
      select: lifecycleVersionSelect,
    });
    if (!version) throw new NotFoundException('Workflow version not found.');
    return version;
  }

  private readSavedGraph(schemaVersion: number, definition: Prisma.JsonValue): UpdateWorkflowDefinitionDto {
    if (schemaVersion !== 1 || !this.isRecord(definition) || !Array.isArray(definition.nodes) || !Array.isArray(definition.edges)) {
      throw new BadRequestException('Unsupported or invalid saved workflow definition.');
    }
    return { nodes: definition.nodes, edges: definition.edges };
  }

  private async withLifecycleLock<T>(workspaceId: string, workflowId: string, action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async tx => {
        // A parent row lock serializes publish/copy/delete and conflicts with FK key-share
        // locks taken by execution inserts. The subsequent reads see committed rows.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Workflow" WHERE id = ${workflowId} AND "workspaceId" = ${workspaceId} FOR UPDATE
        `;
        if (locked.length !== 1) throw new NotFoundException('Workflow not found.');
        return action(tx);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2025', 'P2034'].includes(error.code)) {
        throw new ConflictException('Workflow lifecycle changed. Reload before continuing.');
      }
      throw error;
    }
  }

  private async normalizeDefinition(
    workspaceId: string,
    dto: UpdateWorkflowDefinitionDto,
  ) {
    const nodes = dto.nodes.map(
      (node, index) =>
        this.normalizeNode(node, index),
    );

    const edges = dto.edges.map(
      (edge, index) =>
        this.normalizeEdge(edge, index),
    );

    const nodeIds = new Set<string>();

    for (const node of nodes) {
      if (nodeIds.has(node.id)) {
        throw new BadRequestException(
          `Duplicate workflow node id: ${node.id}.`,
        );
      }

      nodeIds.add(node.id);
    }

    const startNodes = nodes.filter(
      (node) => node.type === 'start',
    );

    if (startNodes.length > 1) {
      throw new BadRequestException(
        'A workflow can contain only one Start node.',
      );
    }

    const endNodeIds = new Set(
      nodes
        .filter((node) => node.type === 'end')
        .map((node) => node.id),
    );

    const edgeIds = new Set<string>();

    for (const edge of edges) {
      if (edgeIds.has(edge.id)) {
        throw new BadRequestException(
          `Duplicate workflow edge id: ${edge.id}.`,
        );
      }

      edgeIds.add(edge.id);

      if (!nodeIds.has(edge.source)) {
        throw new BadRequestException(
          `Edge ${edge.id} references an unknown source node.`,
        );
      }

      if (!nodeIds.has(edge.target)) {
        throw new BadRequestException(
          `Edge ${edge.id} references an unknown target node.`,
        );
      }

      if (edge.source === edge.target) {
        throw new BadRequestException(
          'A workflow node cannot connect to itself.',
        );
      }

      if (
        startNodes.length === 1 &&
        edge.target === startNodes[0].id
      ) {
        throw new BadRequestException(
          'The Start node cannot receive incoming connections.',
        );
      }

      if (endNodeIds.has(edge.source)) {
        throw new BadRequestException(
          'End nodes cannot have outgoing connections.',
        );
      }
    }

    const hydratedNodes =
      await this.hydrateHttpRequestNodes(
        workspaceId,
        nodes,
      );

    return {
      nodes: hydratedNodes,
      edges,
    };
  }

  private async hydrateHttpRequestNodes(
    workspaceId: string,
    nodes: NormalizedWorkflowNode[],
  ): Promise<NormalizedWorkflowNode[]> {
    const httpNodes = nodes.filter(
      (
        node,
      ): node is NormalizedHttpRequestNode =>
        node.type === 'httpRequest',
    );

    if (httpNodes.length === 0) {
      return nodes;
    }

    const endpointIds = [
      ...new Set(
        httpNodes.map(
          (node) => node.data.endpointId,
        ),
      ),
    ];

    const endpoints =
      await this.prisma.apiEndpoint.findMany({
        where: {
          id: {
            in: endpointIds,
          },
          api: {
            workspaceId,
          },
        },
        select: {
          id: true,
          apiId: true,
          name: true,
          method: true,
          path: true,

          api: {
            select: {
              name: true,
              baseUrl: true,
            },
          },
        },
      });

    const endpointsById = new Map(
      endpoints.map((endpoint) => [
        endpoint.id,
        endpoint,
      ]),
    );

    return nodes.map((node) => {
      if (node.type !== 'httpRequest') {
        return node;
      }

      const endpoint =
        endpointsById.get(
          node.data.endpointId,
        );

      if (!endpoint) {
        throw new BadRequestException(
          `HTTP Request node ${node.id} references an endpoint that does not exist in this workspace.`,
        );
      }

      if (
        endpoint.apiId !== node.data.apiId
      ) {
        throw new BadRequestException(
          `HTTP Request node ${node.id} references an endpoint that does not belong to the selected API.`,
        );
      }

      // The registry, not client-supplied metadata, determines the allowed method.
      try { validateHttpRetryPolicy(endpoint.method, node.data.requestConfig?.retryPolicy); }
      catch (error) {
        if (error instanceof HttpRequestConfigError) {
          throw new BadRequestException(`HTTP Request node ${node.id}: ${error.message}`);
        }
        throw error;
      }

      return {
        ...node,
        data: {
          apiId: endpoint.apiId,
          endpointId: endpoint.id,
          label: endpoint.name,
          apiName: endpoint.api.name,
          method: endpoint.method,
          path: endpoint.path,
          baseUrl: endpoint.api.baseUrl,
          ...(node.data.requestConfig !== undefined && {
            requestConfig: node.data.requestConfig,
          }),
        },
      };
    });
  }

  private normalizeNode(
    value: unknown,
    index: number,
  ): NormalizedWorkflowNode {
    if (!this.isRecord(value)) {
      throw new BadRequestException(
        `Workflow node at index ${index} is invalid.`,
      );
    }

    const id = value.id;
    const type = value.type;
    const position = value.position;
    const data = value.data;

    if (
      typeof id !== 'string' ||
      id.trim().length === 0
    ) {
      throw new BadRequestException(
        `Workflow node at index ${index} must have a valid id.`,
      );
    }

    if (
      type !== 'start' &&
      type !== 'httpRequest' &&
      type !== 'condition' &&
      type !== 'end'
    ) {
      throw new BadRequestException(
        `Unsupported workflow node type: ${String(type)}.`,
      );
    }

    if (!this.isRecord(position)) {
      throw new BadRequestException(
        `Workflow node ${id} must have a valid position.`,
      );
    }

    const x = position.x;
    const y = position.y;

    if (
      typeof x !== 'number' ||
      !Number.isFinite(x) ||
      typeof y !== 'number' ||
      !Number.isFinite(y)
    ) {
      throw new BadRequestException(
        `Workflow node ${id} must have numeric x and y coordinates.`,
      );
    }

    if (!this.isRecord(data)) {
      throw new BadRequestException(
        `Workflow node ${id} must contain a data object.`,
      );
    }

    if (type === 'start') {
      return {
        id: id.trim(),
        type: 'start',
        position: {
          x,
          y,
        },
        data: {
          label:
            typeof data.label === 'string' &&
            data.label.trim().length > 0
              ? data.label.trim()
              : 'Start',
        },
      };
    }

    if (type === 'end') {
      return {
        id: id.trim(),
        type: 'end',
        position: {
          x,
          y,
        },
        data: {
          label:
            typeof data.label === 'string' &&
            data.label.trim().length > 0
              ? data.label.trim()
              : 'End',
        },
      };
    }

    if (type === 'condition') {
      // Unconfigured nodes may be saved as drafts. Supplied configs must be valid.
      let conditionConfig: ConditionConfig | undefined;
      if (data.conditionConfig !== undefined) {
        try {
          conditionConfig = normalizeConditionConfig(data.conditionConfig);
        } catch (error) {
          if (error instanceof ConditionConfigError) {
            throw new BadRequestException(`Condition node ${id}: ${error.message}`);
          }
          throw error;
        }
      }
      return {
        id: id.trim(), type: 'condition', position: { x, y },
        data: {
          label: typeof data.label === 'string' && data.label.trim()
            ? data.label.trim() : 'Condition',
          ...(conditionConfig !== undefined && { conditionConfig }),
        },
      };
    }

    const apiId = data.apiId;
    const endpointId = data.endpointId;

    if (
      typeof apiId !== 'string' ||
      apiId.trim().length === 0
    ) {
      throw new BadRequestException(
        `HTTP Request node ${id} must reference an API.`,
      );
    }

    if (
      typeof endpointId !== 'string' ||
      endpointId.trim().length === 0
    ) {
      throw new BadRequestException(
        `HTTP Request node ${id} must reference an endpoint.`,
      );
    }

    return {
      id: id.trim(),
      type: 'httpRequest',
      position: {
        x,
        y,
      },
      data: {
        apiId: apiId.trim(),
        endpointId: endpointId.trim(),
        ...(data.requestConfig !== undefined && {
          requestConfig: this.normalizeNodeRequestConfig(id.trim(), data.requestConfig),
        }),
      },
    };
  }

  private validateExecutableHttpNodes(nodes: NormalizedWorkflowNode[], edges: NormalizedWorkflowEdge[]): void {
    const context = new ExecutionContext({ nodes, edges });
    for (const node of nodes) {
      if (node.type !== 'httpRequest') continue;
      const { baseUrl, path, method, requestConfig } = node.data;
      try {
        if (!baseUrl || !path || !method) {
          throw new HttpRequestConfigError('Endpoint metadata is incomplete.');
        }
        validateHttpRequestForExecution(baseUrl, path, method, requestConfig, node.id, context);
      } catch (error) {
        if (error instanceof HttpRequestConfigError) {
          throw new BadRequestException(
            `HTTP Request node ${node.id}: ${error.message}`,
          );
        }
        throw error;
      }
    }
  }

  private normalizeNodeRequestConfig(
    nodeId: string,
    value: unknown,
  ): HttpRequestConfig {
    try {
      return normalizeHttpRequestConfig(value);
    } catch (error) {
      if (error instanceof HttpRequestConfigError) {
        throw new BadRequestException(
          `HTTP Request node ${nodeId}: ${error.message}`,
        );
      }
      throw error;
    }
  }

  private normalizeEdge(
    value: unknown,
    index: number,
  ): NormalizedWorkflowEdge {
    if (!this.isRecord(value)) {
      throw new BadRequestException(
        `Workflow edge at index ${index} is invalid.`,
      );
    }

    const id = value.id;
    const source = value.source;
    const target = value.target;

    if (
      typeof id !== 'string' ||
      id.trim().length === 0
    ) {
      throw new BadRequestException(
        `Workflow edge at index ${index} must have a valid id.`,
      );
    }

    if (
      typeof source !== 'string' ||
      source.trim().length === 0
    ) {
      throw new BadRequestException(
        `Workflow edge ${id} must have a valid source.`,
      );
    }

    if (
      typeof target !== 'string' ||
      target.trim().length === 0
    ) {
      throw new BadRequestException(
        `Workflow edge ${id} must have a valid target.`,
      );
    }

    if (value.sourceHandle != null && typeof value.sourceHandle !== 'string') {
      throw new BadRequestException(`Workflow edge ${id} has an invalid sourceHandle.`);
    }

    return {
      id: id.trim(),
      source: source.trim(),
      target: target.trim(),

      type:
        typeof value.type === 'string'
          ? value.type
          : 'smoothstep',

      sourceHandle:
        typeof value.sourceHandle === 'string'
          ? value.sourceHandle
          : null,

      targetHandle:
        typeof value.targetHandle === 'string'
          ? value.targetHandle
          : null,
    };
  }

  private isRecord(
    value: unknown,
  ): value is JsonObject {
    return (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value)
    );
  }

  private async getMembership(userId: string) {
    const membership =
      await this.prisma.workspaceMember.findFirst({
        where: {
          userId,
        },
        select: {
          workspaceId: true,
          role: true,
        },
      });

    if (!membership) {
      throw new ForbiddenException(
        'The authenticated user does not belong to a workspace.',
      );
    }

    return membership;
  }
}
