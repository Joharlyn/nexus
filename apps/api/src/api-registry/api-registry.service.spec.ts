import { Test } from '@nestjs/testing';

import { PrismaService } from '../prisma/prisma.service';
import { ApiRegistryService } from './api-registry.service';

describe('ApiRegistryService', () => {
  let service: ApiRegistryService;

  const prismaMock = {
    workspaceMember: {
      findFirst: jest.fn(),
    },
    api: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module = await Test.createTestingModule({
      providers: [
        ApiRegistryService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    service = module.get<ApiRegistryService>(ApiRegistryService);
  });

  it('should create an API inside the authenticated user workspace', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-123',
      role: 'OWNER',
    });

    prismaMock.api.create.mockResolvedValue({
      id: 'api-123',
      name: 'JSONPlaceholder',
      baseUrl: 'https://jsonplaceholder.typicode.com',
      description: 'Test API',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await service.create('user-123', {
      name: 'JSONPlaceholder',
      baseUrl: 'https://jsonplaceholder.typicode.com',
      description: 'Test API',
    });

    expect(prismaMock.api.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          workspaceId: 'workspace-123',
          createdById: 'user-123',
        }),
      }),
    );
  });

  it('should return APIs only from the authenticated user workspace', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-123',
      role: 'OWNER',
    });

    prismaMock.api.findMany.mockResolvedValue([]);

    await service.findAll('user-123');

    expect(prismaMock.api.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          workspaceId: 'workspace-123',
        },
      }),
    );
  });
});