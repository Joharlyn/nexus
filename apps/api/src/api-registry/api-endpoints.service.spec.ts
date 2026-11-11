import {
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ApiEndpointsService } from './api-endpoints.service';

describe('ApiEndpointsService', () => {
  let service: ApiEndpointsService;

  const prismaMock = {
    workspaceMember: {
      findFirst: jest.fn(),
    },

    api: {
      findFirst: jest.fn(),
    },

    apiEndpoint: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();

    service = new ApiEndpointsService(
      prismaMock as unknown as PrismaService,
    );

    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
    });

    prismaMock.api.findFirst.mockResolvedValue({
      id: 'api-1',
    });
  });

  it('should create an endpoint inside an accessible API', async () => {
    prismaMock.apiEndpoint.create.mockResolvedValue({
      id: 'endpoint-1',
      name: 'Get Products',
      method: 'GET',
      path: '/products',
      description: 'Retrieve products',
      apiId: 'api-1',
    });

    const result = await service.create(
      'user-1',
      'api-1',
      {
        name: 'Get Products',
        method: 'GET',
        path: '/products',
        description: 'Retrieve products',
      },
    );

    expect(
      prismaMock.workspaceMember.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
      },
      select: {
        workspaceId: true,
      },
    });

    expect(
      prismaMock.api.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        id: 'api-1',
        workspaceId: 'workspace-1',
      },
      select: {
        id: true,
      },
    });

    expect(
      prismaMock.apiEndpoint.create,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          name: 'Get Products',
          method: 'GET',
          path: '/products',
          description: 'Retrieve products',
          apiId: 'api-1',
        },
      }),
    );

    expect(result.name).toBe('Get Products');
  });

  it('should return endpoints only from the requested accessible API', async () => {
    prismaMock.apiEndpoint.findMany.mockResolvedValue([
      {
        id: 'endpoint-1',
        name: 'Get Products',
        method: 'GET',
        path: '/products',
        apiId: 'api-1',
      },
    ]);

    const result = await service.findAll(
      'user-1',
      'api-1',
    );

    expect(
      prismaMock.apiEndpoint.findMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          apiId: 'api-1',
        },
      }),
    );

    expect(result).toHaveLength(1);
  });

  it('should update an endpoint from an accessible API', async () => {
    prismaMock.apiEndpoint.findFirst.mockResolvedValue({
      id: 'endpoint-1',
      apiId: 'api-1',
    });

    prismaMock.apiEndpoint.update.mockResolvedValue({
      id: 'endpoint-1',
      name: 'List All Products',
      method: 'GET',
      path: '/products',
      description: null,
      apiId: 'api-1',
    });

    const result = await service.update(
      'user-1',
      'api-1',
      'endpoint-1',
      {
        name: 'List All Products',
      },
    );

    expect(
      prismaMock.apiEndpoint.findFirst,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'endpoint-1',
          apiId: 'api-1',
        },
      }),
    );

    expect(
      prismaMock.apiEndpoint.update,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'endpoint-1',
        },
        data: {
          name: 'List All Products',
        },
      }),
    );

    expect(result.name).toBe(
      'List All Products',
    );
  });

  it('should delete an endpoint from an accessible API', async () => {
    prismaMock.apiEndpoint.findFirst.mockResolvedValue({
      id: 'endpoint-1',
      apiId: 'api-1',
    });

    prismaMock.apiEndpoint.delete.mockResolvedValue({
      id: 'endpoint-1',
    });

    const result = await service.remove(
      'user-1',
      'api-1',
      'endpoint-1',
    );

    expect(
      prismaMock.apiEndpoint.delete,
    ).toHaveBeenCalledWith({
      where: {
        id: 'endpoint-1',
      },
    });

    expect(result).toEqual({
      message:
        'API endpoint deleted successfully.',
    });
  });

  it('should reject access when the API does not belong to the authenticated workspace', async () => {
    prismaMock.api.findFirst.mockResolvedValue(null);

    await expect(
      service.findAll(
        'user-1',
        'api-from-another-workspace',
      ),
    ).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(
      prismaMock.apiEndpoint.findMany,
    ).not.toHaveBeenCalled();
  });

  it('should reject access when the endpoint does not belong to the requested API', async () => {
    prismaMock.apiEndpoint.findFirst.mockResolvedValue(
      null,
    );

    await expect(
      service.findOne(
        'user-1',
        'api-1',
        'endpoint-from-another-api',
      ),
    ).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('should return conflict when creating a duplicate method and path', async () => {
    const duplicateError = Object.assign(
      new Error('Unique constraint failed'),
      {
        code: 'P2002',
      },
    );

    Object.setPrototypeOf(
      duplicateError,
      Prisma.PrismaClientKnownRequestError
        .prototype,
    );

    prismaMock.apiEndpoint.create.mockRejectedValue(
      duplicateError,
    );

    await expect(
      service.create(
        'user-1',
        'api-1',
        {
          name: 'Duplicate Products',
          method: 'GET',
          path: '/products',
          description:
            'This endpoint should conflict',
        },
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('should return conflict when an update creates a duplicate method and path', async () => {
    prismaMock.apiEndpoint.findFirst.mockResolvedValue({
      id: 'endpoint-1',
      apiId: 'api-1',
    });

    const duplicateError = Object.assign(
      new Error('Unique constraint failed'),
      {
        code: 'P2002',
      },
    );

    Object.setPrototypeOf(
      duplicateError,
      Prisma.PrismaClientKnownRequestError
        .prototype,
    );

    prismaMock.apiEndpoint.update.mockRejectedValue(
      duplicateError,
    );

    await expect(
      service.update(
        'user-1',
        'api-1',
        'endpoint-1',
        {
          method: 'GET',
          path: '/products',
        },
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});