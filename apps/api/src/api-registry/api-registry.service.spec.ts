import { ForbiddenException, NotFoundException } from '@nestjs/common';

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
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();

    service = new ApiRegistryService(
      prismaMock as unknown as PrismaService,
    );
  });

  it('should create an API inside the authenticated user workspace', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      role: 'OWNER',
    });

    prismaMock.api.create.mockResolvedValue({
      id: 'api-1',
      name: 'DummyJSON',
      baseUrl: 'https://dummyjson.com',
      description: 'Testing API',
    });

    await service.create('user-1', {
      name: 'DummyJSON',
      baseUrl: 'https://dummyjson.com',
      description: 'Testing API',
    });

    expect(prismaMock.api.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'DummyJSON',
          baseUrl: 'https://dummyjson.com',
          description: 'Testing API',
          workspaceId: 'workspace-1',
          createdById: 'user-1',
        }),
      }),
    );
  });

  it('should return APIs only from the authenticated user workspace', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      role: 'OWNER',
    });

    prismaMock.api.findMany.mockResolvedValue([]);

    await service.findAll('user-1');

    expect(prismaMock.api.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          workspaceId: 'workspace-1',
        },
      }),
    );
  });

  it('should update an API that belongs to the authenticated workspace', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      role: 'OWNER',
    });

    prismaMock.api.findFirst.mockResolvedValue({
      id: 'api-1',
    });

    prismaMock.api.update.mockResolvedValue({
      id: 'api-1',
      name: 'Updated API',
      baseUrl: 'https://example.com',
      description: null,
    });

    const result = await service.update(
      'user-1',
      'api-1',
      {
        name: 'Updated API',
      },
    );

    expect(prismaMock.api.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'api-1',
          workspaceId: 'workspace-1',
        },
      }),
    );

    expect(prismaMock.api.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'api-1',
          workspaceId: 'workspace-1',
        },
        data: {
          name: 'Updated API',
        },
      }),
    );

    expect(result.name).toBe('Updated API');
  });

  it('should reject updates for APIs outside the authenticated workspace', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      role: 'OWNER',
    });

    prismaMock.api.findFirst.mockResolvedValue(null);

    await expect(
      service.update(
        'user-1',
        'api-from-another-workspace',
        {
          name: 'Unauthorized update',
        },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prismaMock.api.update).not.toHaveBeenCalled();
  });

  it('should delete an API that belongs to the authenticated workspace', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      role: 'OWNER',
    });

    prismaMock.api.findFirst.mockResolvedValue({
      id: 'api-1',
    });

    prismaMock.api.delete.mockResolvedValue({
      id: 'api-1',
    });

    const result = await service.remove(
      'user-1',
      'api-1',
    );

    expect(prismaMock.api.delete).toHaveBeenCalledWith({
      where: {
        id: 'api-1',
        workspaceId: 'workspace-1',
      },
    });

    expect(result).toEqual({
      message: 'API deleted successfully.',
    });
  });

  it('should reject deletion of APIs outside the authenticated workspace', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      role: 'OWNER',
    });

    prismaMock.api.findFirst.mockResolvedValue(null);

    await expect(
      service.remove(
        'user-1',
        'api-from-another-workspace',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prismaMock.api.delete).not.toHaveBeenCalled();
  });
  it('denies MEMBER API deletion before the cascading database operation', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({workspaceId: 'workspace-1', role: 'MEMBER'});
    await expect(service.remove('user-1', 'api-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.api.delete).not.toHaveBeenCalled();
    expect(prismaMock.api.findFirst).not.toHaveBeenCalled();
  });

  it('denies MEMBER changes to the API destination', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({workspaceId: 'workspace-1', role: 'MEMBER'});
    await expect(service.update('user-1', 'api-1', {baseUrl: 'https://different.example'})).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.api.update).not.toHaveBeenCalled();
  });

  it('preserves MEMBER edits of ordinary API metadata', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({workspaceId: 'workspace-1', role: 'MEMBER'});
    prismaMock.api.findFirst.mockResolvedValue({id: 'api-1'});
    prismaMock.api.update.mockResolvedValue({id: 'api-1', name: 'New label'});
    await expect(service.update('user-1', 'api-1', {name: 'New label'})).resolves.toMatchObject({name: 'New label'});
    expect(prismaMock.api.update).toHaveBeenCalledWith(expect.objectContaining({where: {id: 'api-1', workspaceId: 'workspace-1'}}));
  });
  it('rejects missing membership before reading or creating APIs', async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue(null);
    await expect(service.findAll('user-without-workspace')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.create('user-without-workspace', { name: 'API', baseUrl: 'https://example.com' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.api.findMany).not.toHaveBeenCalled();
    expect(prismaMock.api.create).not.toHaveBeenCalled();
  });
});
