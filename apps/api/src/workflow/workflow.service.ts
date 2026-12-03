import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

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
import { CreateWorkflowDto } from './dto/create-workflow.dto';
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
          status: true,
          version: true,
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

    const definition =
      await this.normalizeDefinition(
        membership.workspaceId,
        dto,
      );

    await assertWorkflowCredentialAccess(this.prisma, membership, definition.nodes);
    return this.prisma.workflowVersion.update({
      where: {
        id: versionId,
      },
      data: {
        definition:
          definition as unknown as Prisma.InputJsonValue,
      },
      select: {
        id: true,
        version: true,
        status: true,
        schemaVersion: true,
        definition: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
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

  async remove(
    userId: string,
    workflowId: string,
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

    await this.prisma.workflow.delete({
      where: {
        id: workflowId,
      },
    });

    return {
      message: 'Workflow deleted successfully.',
    };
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
