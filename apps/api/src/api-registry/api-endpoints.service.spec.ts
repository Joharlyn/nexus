import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@nexus/database';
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
      method: 'GET',
      path: '/products',
      requestConfig: null,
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
          apiId: 'api-1',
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
      method: 'GET',
      path: '/products',
      requestConfig: null,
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
      method: 'GET',
      path: '/products',
      requestConfig: null,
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

  it('persists normalized optional endpoint defaults on create', async () => {
    prismaMock.apiEndpoint.create.mockResolvedValue({id:'endpoint-1'});
    await service.create('user-1','api-1',{name:'Products',method:'GET',path:'/products/:id',requestConfig:{pathParameters:{id:'5'},queryParameters:[{key:'limit',value:'2'}]}});
    expect(prismaMock.apiEndpoint.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({requestConfig:{pathParameters:{id:'5'},queryParameters:[{key:'limit',value:'2',enabled:true}],headers:[],timeoutMs:15000}}),select:expect.objectContaining({requestConfig:true})}));
  });

  it('rejects invalid defaults before creating any endpoint', async () => {
    await expect(service.create('user-1','api-1',{name:'Products',method:'GET',path:'/products',requestConfig:{body:null}})).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.apiEndpoint.create).not.toHaveBeenCalled();
  });

  it('atomically compares the prior endpoint metadata and configuration on config edits', async () => {
    prismaMock.apiEndpoint.findFirst.mockResolvedValue({id:'endpoint-1',apiId:'api-1',method:'GET',path:'/products',requestConfig:null});
    prismaMock.apiEndpoint.update.mockResolvedValue({id:'endpoint-1'});
    await service.update('user-1','api-1','endpoint-1',{requestConfig:{timeoutMs:30000}});
    expect(prismaMock.apiEndpoint.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'endpoint-1',apiId:'api-1',method:'GET',path:'/products',requestConfig:{equals:Prisma.DbNull}},data:{requestConfig:{pathParameters:{},queryParameters:[],headers:[],timeoutMs:30000}}}));
  });

  it('rejects a changed method or route incompatible with retained defaults', async () => {
    prismaMock.apiEndpoint.findFirst.mockResolvedValue({id:'endpoint-1',apiId:'api-1',method:'POST',path:'/products/:id',requestConfig:{body:{x:1},pathParameters:{id:'5'}}});
    await expect(service.update('user-1','api-1','endpoint-1',{method:'GET'})).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update('user-1','api-1','endpoint-1',{path:'/other'})).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.apiEndpoint.update).not.toHaveBeenCalled();
  });

  it('clears saved defaults explicitly using database NULL while updating metadata', async () => {
    const old = {body:{x:1},pathParameters:{id:'5'}};
    prismaMock.apiEndpoint.findFirst.mockResolvedValue({id:'endpoint-1',apiId:'api-1',method:'POST',path:'/products/:id',requestConfig:old});
    prismaMock.apiEndpoint.update.mockResolvedValue({id:'endpoint-1'});
    await service.update('user-1','api-1','endpoint-1',{method:'GET',path:'/products',requestConfig:null});
    expect(prismaMock.apiEndpoint.update).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({requestConfig:{equals:old}}),data:{method:'GET',path:'/products',requestConfig:Prisma.DbNull}}));
  });

  it('does not allow a configuration edit outside the authenticated workspace', async () => {
    prismaMock.api.findFirst.mockResolvedValue(null);
    await expect(service.update('user-1','foreign-api','endpoint-1',{requestConfig:{}})).rejects.toBeInstanceOf(NotFoundException);
    expect(prismaMock.apiEndpoint.update).not.toHaveBeenCalled();
  });

  it('reports a lost optimistic update as a safe conflict', async () => {
    prismaMock.apiEndpoint.findFirst.mockResolvedValue({id:'endpoint-1',apiId:'api-1',method:'GET',path:'/products',requestConfig:null});
    const lost = Object.assign(new Error('synthetic private database details'),{code:'P2025'});
    Object.setPrototypeOf(lost,Prisma.PrismaClientKnownRequestError.prototype);
    prismaMock.apiEndpoint.update.mockRejectedValue(lost);
    await expect(service.update('user-1','api-1','endpoint-1',{requestConfig:{}})).rejects.toThrow('The endpoint changed or was removed. Reload it before saving.');
  });
});
