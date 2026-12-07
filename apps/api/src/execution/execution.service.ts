import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { ExecutionQueueOutcomeUnconfirmedException } from './execution-queue-outcome.exception';

import {
  Prisma,
} from '@nexus/database';
import { ExecutionContext, validateHttpRequestForExecution, HttpRequestConfigError } from '@nexus/execution-engine';

import { assertWorkflowCredentialAccess } from '../credentials/credential-workflow-access';
import { PrismaService } from '../prisma/prisma.service';
import { validateWorkflowGraph } from '../workflow/workflow-graph-validator';

import { CreateExecutionDto } from './dto/create-execution.dto';
import { ExecutionQueueService } from './execution-queue.service';

type JsonObject = {
  [key: string]: unknown;
};

type ExecutionNode = {
  id: string;

  type: string;

  position: {
    x: number;
    y: number;
  };

  data: JsonObject;
};

type ExecutionEdge = {
  id: string;

  source: string;
  target: string;

  type?: string;

  sourceHandle?: string | null;
  targetHandle?: string | null;
};

type ExecutionDefinition = {
  nodes: ExecutionNode[];
  edges: ExecutionEdge[];
};

type StepMetadata = {
  nodeId: string;
  nodeType: string;
  nodeLabel: string | null;

  sequence: number;

  method: string | null;
  url: string | null;
};

@Injectable()
export class ExecutionService {
  constructor(
    private readonly prisma:
      PrismaService,

    private readonly executionQueue:
      ExecutionQueueService,
  ) {}

  async create(
    userId: string,
    dto: CreateExecutionDto,
  ) {
    const membership =
      await this.getMembership(
        userId,
      );

    const workflow =
      await this.prisma.workflow.findFirst({
        where: {
          id: dto.workflowId,

          workspaceId:
            membership.workspaceId,
        },

        select: {
          id: true,
          name: true,
          workspaceId: true,

          versions: {
            where: {
              id: dto.versionId,
            },

            take: 1,

            select: {
              id: true,
              version: true,
              status: true,
              schemaVersion: true,
              definition: true,
            },
          },
        },
      });

    if (!workflow) {
      throw new NotFoundException(
        'Workflow not found.',
      );
    }

    const version =
      workflow.versions[0];

    if (!version) {
      throw new NotFoundException(
        'Workflow version not found.',
      );
    }

    if (version.status !== 'PUBLISHED') {
      throw new ConflictException('Publish this workflow version before running it.');
    }

    const definition =
      this.parseDefinition(
        version.definition,
      );

    const validation =
      validateWorkflowGraph(
        definition.nodes,
        definition.edges,
      );

    if (!validation.valid) {
      throw new BadRequestException({
        message:
          'The workflow is not valid and cannot be executed.',

        issues:
          validation.issues,
      });
    }

    await assertWorkflowCredentialAccess(this.prisma, membership, definition.nodes);
    const context = new ExecutionContext(definition);

    const orderedNodes =
      this.topologicalSort(
        definition,
      );

    const steps =
      orderedNodes.map(
        (node, index) =>
          this.buildStepMetadata(node, index + 1, context),
      );

    const definitionSnapshot:
      Prisma.InputJsonValue = {
      nodes:
        definition.nodes.map(
          (node) => ({
            id:
              node.id,

            type:
              node.type,

            position: {
              x:
                node.position.x,

              y:
                node.position.y,
            },

            data:
              node.data as
                Prisma.InputJsonObject,
          }),
        ),

      edges:
        definition.edges.map(
          (edge) => ({
            id:
              edge.id,

            source:
              edge.source,

            target:
              edge.target,

            type:
              edge.type ??
              'smoothstep',

            sourceHandle:
              edge.sourceHandle ??
              null,

            targetHandle:
              edge.targetHandle ??
              null,
          }),
        ),
    };

    const createdExecution =
      await this.prisma.workflowExecution.create({
        data: {
          workflowId:
            workflow.id,

          workflowVersionId:
            version.id,

          workspaceId:
            membership.workspaceId,

          triggeredById:
            userId,

          status:
            'PENDING',

          definition:
            definitionSnapshot,

          steps: {
            create:
              steps.map(
                (step) => ({
                  nodeId:
                    step.nodeId,

                  nodeType:
                    step.nodeType,

                  nodeLabel:
                    step.nodeLabel,

                  sequence:
                    step.sequence,

                  status:
                    'PENDING',

                  method:
                    step.method,

                  url:
                    step.url,
                }),
              ),
          },
        },

        select: {
          id: true,
        },
      });

    try {
      await this.executionQueue.enqueue(
        createdExecution.id,
      );
    } catch {
      // A queue error is not proof that Redis rejected the job. The worker's
      // atomic claim and this compensation compete on the same PENDING row.
      const finishedAt = new Date();
      try {
        await this.prisma.$transaction(async (tx) => {
          const changed = await tx.workflowExecution.updateMany({
            where: {
              id: createdExecution.id,
              workspaceId: membership.workspaceId,
              status: 'PENDING',
            },
            data: {
              status: 'FAILED',
              error: 'Execution could not be confirmed in the queue before processing.',
              finishedAt,
              durationMs: 0,
            },
          });
          if (changed.count === 0) return;
          if (changed.count !== 1) throw new Error('Invalid compensation count.');

          await tx.workflowExecutionStep.updateMany({
            where: { executionId: createdExecution.id, status: 'PENDING' },
            data: { status: 'SKIPPED', finishedAt, durationMs: 0 },
          });
        });
      } catch {
        // The database outcome may itself be ambiguous. Never invite a blind
        // repeat of the creation request or expose raw infrastructure errors.
        throw new ExecutionQueueOutcomeUnconfirmedException(createdExecution.id);
      }
      // Return the scoped persisted resource, whether compensation won or the
      // worker already claimed it. A late job cannot claim a FAILED record.
    }

    /*
     * Important:
     *
     * We do NOT run the workflow here anymore.
     *
     * The request only creates the execution,
     * sends its ID to BullMQ and returns the
     * current database state.
     */
    return this.findOne(
      userId,
      createdExecution.id,
    );
  }

  async findAll(
    userId: string,
  ) {
    const membership =
      await this.getMembership(
        userId,
      );

    return this.prisma.workflowExecution.findMany({
      where: {
        workspaceId:
          membership.workspaceId,
      },

      select: {
        id: true,
        status: true,

        workflowId: true,
        workflowVersionId: true,

        error: true,

        startedAt: true,
        finishedAt: true,
        durationMs: true,

        createdAt: true,
        updatedAt: true,

        workflow: {
          select: {
            id: true,
            name: true,
            description: true,
          },
        },

        workflowVersion: {
          select: {
            id: true,
            version: true,
            status: true,
            schemaVersion: true,
          },
        },

        _count: {
          select: {
            steps: true,
          },
        },
      },

      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async findOne(
    userId: string,
    executionId: string,
  ) {
    const membership =
      await this.getMembership(
        userId,
      );

    const execution =
      await this.prisma.workflowExecution.findFirst({
        where: {
          id:
            executionId,

          workspaceId:
            membership.workspaceId,
        },

        select: {
          id: true,
          status: true,

          workflowId: true,

          workflowVersionId:
            true,

          workspaceId: true,
          triggeredById: true,

          definition: true,

          input: true,
          output: true,
          error: true,

          startedAt: true,
          finishedAt: true,
          durationMs: true,

          createdAt: true,
          updatedAt: true,

          workflow: {
            select: {
              id: true,
              name: true,
              description: true,
            },
          },

          workflowVersion: {
            select: {
              id: true,
              version: true,
              status: true,
              schemaVersion: true,
            },
          },

          steps: {
            orderBy: {
              sequence: 'asc',
            },

            select: {
              id: true,

              nodeId: true,
              nodeType: true,
              nodeLabel: true,
              sequence: true,

              status: true,

              method: true,
              url: true,
              statusCode: true,
              retryAttempts: true,

              input: true,
              output: true,
              error: true,

              startedAt: true,
              finishedAt: true,
              durationMs: true,

              createdAt: true,
              updatedAt: true,
            },
          },
        },
      });

    if (!execution) {
      throw new NotFoundException(
        'Execution not found.',
      );
    }

    return execution;
  }

  private parseDefinition(
    value: Prisma.JsonValue,
  ): ExecutionDefinition {
    if (
      !this.isRecord(value)
    ) {
      throw new BadRequestException(
        'The workflow definition is invalid.',
      );
    }

    const rawNodes =
      value.nodes;

    const rawEdges =
      value.edges;

    if (
      !Array.isArray(
        rawNodes,
      ) ||
      !Array.isArray(
        rawEdges,
      )
    ) {
      throw new BadRequestException(
        'The workflow definition must contain nodes and edges.',
      );
    }

    return {
      nodes:
        rawNodes.map(
          (
            node,
            index,
          ) =>
            this.parseNode(
              node,
              index,
            ),
        ),

      edges:
        rawEdges.map(
          (
            edge,
            index,
          ) =>
            this.parseEdge(
              edge,
              index,
            ),
        ),
    };
  }

  private parseNode(
    value: unknown,
    index: number,
  ): ExecutionNode {
    if (
      !this.isRecord(value)
    ) {
      throw new BadRequestException(
        `Workflow node at index ${index} is invalid.`,
      );
    }

    if (
      typeof value.id !==
        'string' ||
      typeof value.type !==
        'string' ||
      !this.isRecord(
        value.position,
      ) ||
      !this.isRecord(
        value.data,
      )
    ) {
      throw new BadRequestException(
        `Workflow node at index ${index} is invalid.`,
      );
    }

    if (!['start', 'httpRequest', 'condition', 'end'].includes(value.type)) {
      throw new BadRequestException(`Unsupported workflow node type: ${value.type}.`);
    }

    const x =
      value.position.x;

    const y =
      value.position.y;

    if (
      typeof x !==
        'number' ||
      !Number.isFinite(x) ||
      typeof y !==
        'number' ||
      !Number.isFinite(y)
    ) {
      throw new BadRequestException(
        `Workflow node ${value.id} has an invalid position.`,
      );
    }

    return {
      id:
        value.id,

      type:
        value.type,

      position: {
        x,
        y,
      },

      data:
        value.data,
    };
  }

  private parseEdge(
    value: unknown,
    index: number,
  ): ExecutionEdge {
    if (
      !this.isRecord(value)
    ) {
      throw new BadRequestException(
        `Workflow edge at index ${index} is invalid.`,
      );
    }

    if (
      typeof value.id !==
        'string' ||
      typeof value.source !==
        'string' ||
      typeof value.target !==
        'string'
    ) {
      throw new BadRequestException(
        `Workflow edge at index ${index} is invalid.`,
      );
    }

    if (value.sourceHandle != null && typeof value.sourceHandle !== 'string') {
      throw new BadRequestException(`Workflow edge ${value.id} has an invalid sourceHandle.`);
    }

    return {
      id:
        value.id,

      source:
        value.source,

      target:
        value.target,

      type:
        typeof value.type ===
          'string'
          ? value.type
          : 'smoothstep',

      sourceHandle:
        typeof value.sourceHandle ===
          'string'
          ? value.sourceHandle
          : null,

      targetHandle:
        typeof value.targetHandle ===
          'string'
          ? value.targetHandle
          : null,
    };
  }

  private topologicalSort(
    definition:
      ExecutionDefinition,
  ): ExecutionNode[] {
    const nodesById =
      new Map(
        definition.nodes.map(
          (node) => [
            node.id,
            node,
          ],
        ),
      );

    const indegree =
      new Map<
        string,
        number
      >();

    const outgoing =
      new Map<
        string,
        string[]
      >();

    for (
      const node of
      definition.nodes
    ) {
      indegree.set(
        node.id,
        0,
      );

      outgoing.set(
        node.id,
        [],
      );
    }

    for (
      const edge of
      definition.edges
    ) {
      outgoing
        .get(
          edge.source,
        )
        ?.push(
          edge.target,
        );

      indegree.set(
        edge.target,

        (indegree.get(
          edge.target,
        ) ?? 0) + 1,
      );
    }

    const queue =
      definition.nodes
        .filter(
          (node) =>
            (indegree.get(
              node.id,
            ) ?? 0) === 0,
        )
        .map(
          (node) =>
            node.id,
        );

    const ordered:
      ExecutionNode[] =
      [];

    while (
      queue.length > 0
    ) {
      const nodeId =
        queue.shift();

      if (!nodeId) {
        continue;
      }

      const node =
        nodesById.get(
          nodeId,
        );

      if (!node) {
        continue;
      }

      ordered.push(
        node,
      );

      for (
        const targetId of
        outgoing.get(
          nodeId,
        ) ?? []
      ) {
        const nextIndegree =
          (indegree.get(
            targetId,
          ) ?? 0) - 1;

        indegree.set(
          targetId,
          nextIndegree,
        );

        if (
          nextIndegree === 0
        ) {
          queue.push(
            targetId,
          );
        }
      }
    }

    if (
      ordered.length !==
      definition.nodes.length
    ) {
      throw new BadRequestException(
        'The workflow cannot be ordered for execution.',
      );
    }

    return ordered;
  }

  private buildStepMetadata(
    node: ExecutionNode,
    sequence: number,
    context: ExecutionContext,
  ): StepMetadata {
    const label =
      typeof node.data.label ===
        'string' &&
      node.data.label.trim()
        .length > 0
        ? node.data.label.trim()
        : null;

    if (
      node.type !==
      'httpRequest'
    ) {
      return {
        nodeId:
          node.id,

        nodeType:
          node.type,

        nodeLabel:
          label,

        sequence,

        method:
          null,

        url:
          null,
      };
    }

    const method =
      this.readRequiredString(
        node.data.method,

        `HTTP Request node ${node.id} does not contain a valid HTTP method.`,
      );

    const baseUrl =
      this.readRequiredString(
        node.data.baseUrl,

        `HTTP Request node ${node.id} does not contain a valid base URL.`,
      );

    const path =
      this.readRequiredString(
        node.data.path,

        `HTTP Request node ${node.id} does not contain a valid endpoint path.`,
      );

    return {
      nodeId:
        node.id,

      nodeType:
        node.type,

      nodeLabel:
        label ??
        'HTTP Request',

      sequence,

      method,

      url:
        this.buildUrl(baseUrl, path, node.id, method, node.data.requestConfig, context),
    };
  }

  private buildUrl(
    baseUrl: string,
    path: string,
    nodeId: string,
    method: string,
    requestConfig: unknown,
    context: ExecutionContext,
  ): string | null {
    try {
      return validateHttpRequestForExecution(baseUrl, path, method, requestConfig, nodeId, context);
    } catch (error) {
      if (error instanceof HttpRequestConfigError) {
        throw new BadRequestException(
          `HTTP Request node ${nodeId}: ${error.message}`,
        );
      }
      throw error;
    }
  }

  private readRequiredString(
    value: unknown,
    message: string,
  ) {
    if (
      typeof value !==
        'string' ||
      value.trim().length ===
        0
    ) {
      throw new BadRequestException(
        message,
      );
    }

    return value.trim();
  }

  private isRecord(
    value: unknown,
  ): value is JsonObject {
    return (
      typeof value ===
        'object' &&
      value !== null &&
      !Array.isArray(
        value,
      )
    );
  }

  private async getMembership(
    userId: string,
  ) {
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