import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@nexus/database';
import { PrismaService } from '../prisma/prisma.service';
import { WorkflowService } from './workflow.service';

describe('WorkflowService', () => {
  let service: WorkflowService;

  const prismaMock = {
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    workflowExecution: { findFirst: jest.fn() },
    workspaceMember: {
      findFirst: jest.fn(),
    },

    workflow: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },

    workflowVersion: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },

    apiEndpoint: {
      findMany: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (action) => action(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([{ id: 'workflow-1' }]);
    prismaMock.workflowExecution.findFirst.mockResolvedValue(null);

    service = new WorkflowService(
      prismaMock as unknown as PrismaService,
    );

    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      role: 'OWNER',
    });
  });

  describe('create', () => {
    it('creates a workflow with an initial empty version', async () => {
      const createdWorkflow = {
        id: 'workflow-1',
        name: 'Product Processing Workflow',
        description: 'Initial workflow',
        createdAt: new Date(),
        updatedAt: new Date(),
        versions: [
          {
            id: 'version-1',
            version: 1,
            status: 'DRAFT',
            schemaVersion: 1,
            definition: {
              nodes: [],
              edges: [],
            },
            publishedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      };

      prismaMock.workflow.create.mockResolvedValue(
        createdWorkflow,
      );

      const result = await service.create(
        'user-1',
        {
          name: '  Product Processing Workflow  ',
          description: '  Initial workflow  ',
        },
      );

      expect(
        prismaMock.workflow.create,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            name: 'Product Processing Workflow',
            description: 'Initial workflow',
            workspaceId: 'workspace-1',
            createdById: 'user-1',

            versions: {
              create: {
                version: 1,
                schemaVersion: 1,
                definition: {
                  nodes: [],
                  edges: [],
                },
                createdById: 'user-1',
              },
            },
          },
        }),
      );

      expect(result).toEqual(createdWorkflow);
      expect(result.versions[0].status).toBe('DRAFT');
      expect(result.versions[0].version).toBe(1);
    });
  });

  describe('findAll', () => {
    it('lists workflows only from the authenticated workspace', async () => {
      const workflows = [
        {
          id: 'workflow-1',
          name: 'Workflow One',
        },
      ];

      prismaMock.workflow.findMany.mockResolvedValue(
        workflows,
      );

      const result = await service.findAll('user-1');

      expect(
        prismaMock.workflow.findMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            workspaceId: 'workspace-1',
          },
          orderBy: {
            updatedAt: 'desc',
          },
        }),
      );

      expect(result).toEqual(workflows);
    });
  });

  describe('findOne', () => {
    it('returns a workflow from the authenticated workspace', async () => {
      const workflow = {
        id: 'workflow-1',
        name: 'Workflow One',
        versions: [
          {
            version: 1,
            status: 'DRAFT',
            definition: {
              nodes: [],
              edges: [],
            },
          },
        ],
      };

      prismaMock.workflow.findFirst.mockResolvedValue(
        workflow,
      );

      const result = await service.findOne(
        'user-1',
        'workflow-1',
      );

      expect(
        prismaMock.workflow.findFirst,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'workflow-1',
            workspaceId: 'workspace-1',
          },
        }),
      );

      expect(result).toEqual(workflow);
    });

    it('rejects access to a workflow outside the authenticated workspace', async () => {
      prismaMock.workflow.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.findOne(
          'user-1',
          'foreign-workflow',
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('updateDefinition', () => {
    beforeEach(() => {
      prismaMock.workflow.findFirst.mockResolvedValue({
        id: 'workflow-1',
      });

      prismaMock.workflowVersion.findFirst.mockResolvedValue({
        id: 'version-1',
        version: 1,
        status: 'DRAFT',
        revision: 0,
      });
    });

    it('updates the definition of an accessible draft version', async () => {
      const updatedVersion = {
        id: 'version-1',
        version: 1,
        status: 'DRAFT',
        schemaVersion: 1,
        definition: {
          nodes: [
            {
              id: 'start-1',
              type: 'start',
              position: {
                x: 100,
                y: 200,
              },
              data: {
                label: 'Start',
              },
            },
          ],
          edges: [],
        },
        publishedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      prismaMock.workflowVersion.update.mockResolvedValue(
        updatedVersion,
      );

      const result = await service.updateDefinition(
        'user-1',
        'workflow-1',
        'version-1',
        {
          expectedRevision: 0,
          nodes: [
            {
              id: 'start-1',
              type: 'start',
              position: {
                x: 100,
                y: 200,
              },
              data: {
                label: 'Start',
              },
            },
          ],
          edges: [],
        },
      );

      expect(
        prismaMock.workflow.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: 'workflow-1',
          workspaceId: 'workspace-1',
        },
        select: {
          id: true,
        },
      });

      expect(
        prismaMock.workflowVersion.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: 'version-1',
          workflowId: 'workflow-1',
        },
        select: {
          id: true,
          status: true,
          version: true,
          revision: true,
        },
      });

      expect(
        prismaMock.workflowVersion.update,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'version-1',
            workflowId: 'workflow-1',
            status: 'DRAFT',
            revision: 0,
          },
          data: {
            revision: { increment: 1 },
            definition: {
              nodes: [
                {
                  id: 'start-1',
                  type: 'start',
                  position: {
                    x: 100,
                    y: 200,
                  },
                  data: {
                    label: 'Start',
                  },
                },
              ],
              edges: [],
            },
          },
        }),
      );

      expect(result).toEqual(updatedVersion);
    });

    it('rejects a stale client revision before hydrating or writing', async () => {
      prismaMock.workflowVersion.findFirst.mockResolvedValue({ id: 'version-1', status: 'DRAFT', revision: 2 });
      await expect(service.updateDefinition('user-1', 'workflow-1', 'version-1', { nodes: [], edges: [], expectedRevision: 1 })).rejects.toBeInstanceOf(ConflictException);
      expect(prismaMock.workflowVersion.update).not.toHaveBeenCalled();
      expect(prismaMock.apiEndpoint.findMany).not.toHaveBeenCalled();
    });

    it('rejects invalid revision values at the service boundary', async () => {
      for (const expectedRevision of [undefined, null, '0', -1, 0.5, 2147483647]) {
        await expect(service.updateDefinition('user-1', 'workflow-1', 'version-1', { nodes: [], edges: [], expectedRevision: expectedRevision as unknown as number })).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(prismaMock.workflowVersion.update).not.toHaveBeenCalled();
    });

    it('maps an atomic update losing the race to a conflict', async () => {
      prismaMock.workflowVersion.update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('synthetic internal detail', { code: 'P2025', clientVersion: 'test' }));
      await expect(service.updateDefinition('user-1', 'workflow-1', 'version-1', { nodes: [], edges: [], expectedRevision: 0 })).rejects.toThrow('Workflow draft changed. Reload before saving.');
    });

    it('rejects a workflow outside the authenticated workspace', async () => {
      prismaMock.workflow.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.updateDefinition(
          'user-1',
          'foreign-workflow',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(
        prismaMock.workflowVersion.findFirst,
      ).not.toHaveBeenCalled();

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('rejects a version that does not belong to the workflow', async () => {
      prismaMock.workflowVersion.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'foreign-version',
          {
            expectedRevision: 0,
            nodes: [],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('rejects modifications to a published version', async () => {
      prismaMock.workflowVersion.findFirst.mockResolvedValue({
        id: 'version-1',
        version: 1,
        status: 'PUBLISHED',
      });

      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('rejects more than one Start node', async () => {
      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'start-1',
                type: 'start',
                position: {
                  x: 100,
                  y: 100,
                },
                data: {},
              },
              {
                id: 'start-2',
                type: 'start',
                position: {
                  x: 300,
                  y: 100,
                },
                data: {},
              },
            ],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('rejects duplicate node ids', async () => {
      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'start-1',
                type: 'start',
                position: {
                  x: 100,
                  y: 100,
                },
                data: {},
              },
              {
                id: 'start-1',
                type: 'start',
                position: {
                  x: 300,
                  y: 100,
                },
                data: {},
              },
            ],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('rejects edges that reference unknown nodes', async () => {
      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'start-1',
                type: 'start',
                position: {
                  x: 100,
                  y: 100,
                },
                data: {},
              },
            ],
            edges: [
              {
                id: 'edge-1',
                source: 'start-1',
                target: 'missing-node',
              },
            ],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('rejects incoming connections to the Start node', async () => {
      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'start-1',
                type: 'start',
                position: {
                  x: 400,
                  y: 100,
                },
                data: {},
              },
              {
                id: 'http-1',
                type: 'httpRequest',
                position: {
                  x: 100,
                  y: 100,
                },
                data: {
                  apiId: 'api-1',
                  endpointId: 'endpoint-1',
                },
              },
            ],
            edges: [
              {
                id: 'edge-1',
                source: 'http-1',
                target: 'start-1',
              },
            ],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.apiEndpoint.findMany,
      ).not.toHaveBeenCalled();

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('accepts an End node as a terminal workflow node', async () => {
      const updatedVersion = {
        id: 'version-1',
        version: 1,
        status: 'DRAFT',
        schemaVersion: 1,
        definition: {
          nodes: [
            {
              id: 'start-1',
              type: 'start',
              position: {
                x: 100,
                y: 100,
              },
              data: {
                label: 'Start',
              },
            },
            {
              id: 'end-1',
              type: 'end',
              position: {
                x: 400,
                y: 100,
              },
              data: {
                label: 'End',
              },
            },
          ],
          edges: [
            {
              id: 'edge-1',
              source: 'start-1',
              target: 'end-1',
              type: 'smoothstep',
              sourceHandle: null,
              targetHandle: null,
            },
          ],
        },
        publishedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      prismaMock.workflowVersion.update.mockResolvedValue(
        updatedVersion,
      );

      const result = await service.updateDefinition(
        'user-1',
        'workflow-1',
        'version-1',
        {
          expectedRevision: 0,
          nodes: [
            {
              id: 'start-1',
              type: 'start',
              position: {
                x: 100,
                y: 100,
              },
              data: {
                label: 'Start',
              },
            },
            {
              id: 'end-1',
              type: 'end',
              position: {
                x: 400,
                y: 100,
              },
              data: {
                label: 'End',
              },
            },
          ],
          edges: [
            {
              id: 'edge-1',
              source: 'start-1',
              target: 'end-1',
            },
          ],
        },
      );

      expect(
        prismaMock.workflowVersion.update,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            revision: { increment: 1 },
            definition: {
              nodes: [
                {
                  id: 'start-1',
                  type: 'start',
                  position: {
                    x: 100,
                    y: 100,
                  },
                  data: {
                    label: 'Start',
                  },
                },
                {
                  id: 'end-1',
                  type: 'end',
                  position: {
                    x: 400,
                    y: 100,
                  },
                  data: {
                    label: 'End',
                  },
                },
              ],
              edges: [
                {
                  id: 'edge-1',
                  source: 'start-1',
                  target: 'end-1',
                  type: 'smoothstep',
                  sourceHandle: null,
                  targetHandle: null,
                },
              ],
            },
          },
        }),
      );

      expect(result).toEqual(updatedVersion);
    });

    it('rejects outgoing connections from an End node', async () => {
      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'end-1',
                type: 'end',
                position: {
                  x: 100,
                  y: 100,
                },
                data: {},
              },
              {
                id: 'http-1',
                type: 'httpRequest',
                position: {
                  x: 400,
                  y: 100,
                },
                data: {
                  apiId: 'api-1',
                  endpointId: 'endpoint-1',
                },
              },
            ],
            edges: [
              {
                id: 'edge-1',
                source: 'end-1',
                target: 'http-1',
              },
            ],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.apiEndpoint.findMany,
      ).not.toHaveBeenCalled();

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('rejects unsupported node types', async () => {
      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'unknown-1',
                type: 'somethingElse',
                position: {
                  x: 100,
                  y: 100,
                },
                data: {},
              },
            ],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('hydrates a valid HTTP Request node from the API Registry', async () => {
      prismaMock.apiEndpoint.findMany.mockResolvedValue([
        {
          id: 'endpoint-1',
          apiId: 'api-1',
          name: 'List All Products',
          method: 'GET',
          path: '/products',
          api: {
            name: 'DummyJSON',
            baseUrl: 'https://dummyjson.com',
          },
        },
      ]);

      prismaMock.workflowVersion.update.mockResolvedValue({
        id: 'version-1',
        version: 1,
        status: 'DRAFT',
        schemaVersion: 1,
        definition: {},
        publishedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await service.updateDefinition(
        'user-1',
        'workflow-1',
        'version-1',
        {
          expectedRevision: 0,
          nodes: [
            {
              id: 'http-1',
              type: 'httpRequest',
              position: {
                x: 400,
                y: 200,
              },
              data: {
                apiId: 'api-1',
                endpointId: 'endpoint-1',
              },
            },
          ],
          edges: [],
        },
      );

      expect(
        prismaMock.apiEndpoint.findMany,
      ).toHaveBeenCalledWith({
        where: {
          id: {
            in: ['endpoint-1'],
          },
          api: {
            workspaceId: 'workspace-1',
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

      expect(
        prismaMock.workflowVersion.update,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'version-1',
            workflowId: 'workflow-1',
            status: 'DRAFT',
            revision: 0,
          },
          data: {
            revision: { increment: 1 },
            definition: {
              nodes: [
                {
                  id: 'http-1',
                  type: 'httpRequest',
                  position: {
                    x: 400,
                    y: 200,
                  },
                  data: {
                    apiId: 'api-1',
                    endpointId: 'endpoint-1',
                    label: 'List All Products',
                    apiName: 'DummyJSON',
                    method: 'GET',
                    path: '/products',
                    baseUrl:
                      'https://dummyjson.com',
                  },
                },
              ],
              edges: [],
            },
          },
        }),
      );
    });

    it('rejects an HTTP Request node with an unknown endpoint', async () => {
      prismaMock.apiEndpoint.findMany.mockResolvedValue([]);

      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'http-1',
                type: 'httpRequest',
                position: {
                  x: 400,
                  y: 200,
                },
                data: {
                  apiId: 'api-1',
                  endpointId: 'missing-endpoint',
                },
              },
            ],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('scopes HTTP Request endpoints to the authenticated workspace', async () => {
      prismaMock.apiEndpoint.findMany.mockResolvedValue([]);

      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'http-1',
                type: 'httpRequest',
                position: {
                  x: 400,
                  y: 200,
                },
                data: {
                  apiId: 'foreign-api',
                  endpointId: 'foreign-endpoint',
                },
              },
            ],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.apiEndpoint.findMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: {
              in: ['foreign-endpoint'],
            },
            api: {
              workspaceId: 'workspace-1',
            },
          },
        }),
      );

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });

    it('rejects an endpoint that does not belong to the selected API', async () => {
      prismaMock.apiEndpoint.findMany.mockResolvedValue([
        {
          id: 'endpoint-1',
          apiId: 'api-2',
          name: 'Foreign Endpoint',
          method: 'GET',
          path: '/foreign',
          api: {
            name: 'Another API',
            baseUrl: 'https://example.com',
          },
        },
      ]);

      await expect(
        service.updateDefinition(
          'user-1',
          'workflow-1',
          'version-1',
          {
            expectedRevision: 0,
            nodes: [
              {
                id: 'http-1',
                type: 'httpRequest',
                position: {
                  x: 400,
                  y: 200,
                },
                data: {
                  apiId: 'api-1',
                  endpointId: 'endpoint-1',
                },
              },
            ],
            edges: [],
          },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(
        prismaMock.workflowVersion.update,
      ).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('updates workflow metadata inside the authenticated workspace', async () => {
      prismaMock.workflow.findFirst.mockResolvedValue({
        id: 'workflow-1',
      });

      const updatedWorkflow = {
        id: 'workflow-1',
        name: 'Updated Workflow',
        description: 'Updated description',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      prismaMock.workflow.update.mockResolvedValue(
        updatedWorkflow,
      );

      const result = await service.update(
        'user-1',
        'workflow-1',
        {
          name: '  Updated Workflow  ',
          description: '  Updated description  ',
        },
      );

      expect(
        prismaMock.workflow.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: 'workflow-1',
          workspaceId: 'workspace-1',
        },
        select: {
          id: true,
        },
      });

      expect(
        prismaMock.workflow.update,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'workflow-1',
          },
          data: {
            name: 'Updated Workflow',
            description: 'Updated description',
          },
        }),
      );

      expect(result).toEqual(updatedWorkflow);
    });

    it('rejects updating a workflow outside the authenticated workspace', async () => {
      prismaMock.workflow.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.update(
          'user-1',
          'foreign-workflow',
          {
            name: 'Should Not Update',
          },
        ),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(
        prismaMock.workflow.update,
      ).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('deletes a workflow from the authenticated workspace', async () => {
      prismaMock.workflowVersion.findFirst.mockResolvedValue(null);

      prismaMock.workflow.delete.mockResolvedValue({
        id: 'workflow-1',
      });

      const result = await service.remove(
        'user-1',
        'workflow-1',
      );

      expect(
        prismaMock.workflow.delete,
      ).toHaveBeenCalledWith({
        where: {
          id: 'workflow-1',
        },
      });

      expect(result).toEqual({
        message: 'Workflow deleted successfully.',
      });
    });

    it('rejects deleting a workflow outside the authenticated workspace', async () => {
      prismaMock.$queryRaw.mockResolvedValue([]);

      await expect(
        service.remove(
          'user-1',
          'foreign-workflow',
        ),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(
        prismaMock.workflow.delete,
      ).not.toHaveBeenCalled();
    });
  });

  describe('workspace membership', () => {
    it('rejects users that do not belong to a workspace', async () => {
      prismaMock.workspaceMember.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.findAll('user-without-workspace'),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(
        prismaMock.workflow.findMany,
      ).not.toHaveBeenCalled();
    });
  });
});