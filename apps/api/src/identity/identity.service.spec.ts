import { BadRequestException, ConflictException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';

import { PrismaService } from '../prisma/prisma.service';
import { IdentityService } from './identity.service';

describe('IdentityService', () => {
  let service: IdentityService;

  const prismaMock = {
    user: {
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const jwtServiceMock = {
    signAsync: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module = await Test.createTestingModule({
      providers: [
        IdentityService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: JwtService,
          useValue: jwtServiceMock,
        },
      ],
    }).compile();

    service = module.get<IdentityService>(IdentityService);
  });

  it('should reject registration when the email already exists', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-123',
      email: 'joharlyn@example.com',
    });

    await expect(
      service.register({
        name: 'Joharlyn Gonzalez',
        email: 'joharlyn@example.com',
        password: 'NexusTest123!',
        workspaceName: 'Joharlyn Workspace',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('should reject profile access when the user no longer exists', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    await expect(
      service.getProfile('user-that-does-not-exist'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  const registration = (password = 'NexusTest123!') => ({
    name: 'Identity QA', email: '  IDENTITY-QA@example.com  ',
    password, workspaceName: 'Identity QA',
  });

  it('rejects an oversized registration password before storage', async () => {
    await expect(service.register(registration('é'.repeat(37))))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('rejects an oversized login password before storage or signing', async () => {
    await expect(service.login({ email: 'identity-qa@example.com', password: '😀'.repeat(19) }))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(jwtServiceMock.signAsync).not.toHaveBeenCalled();
  });

  it('handles a duplicate user insertion after the preflight lookup', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const createUser = jest.fn().mockRejectedValue(Object.assign(new Error('private query'), { code: 'P2002' }));
    const createWorkspace = jest.fn();
    prismaMock.$transaction.mockImplementation(async callback => callback({
      user: { create: createUser }, workspace: { create: createWorkspace },
    }));
    await expect(service.register(registration())).rejects.toBeInstanceOf(ConflictException);
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(createWorkspace).not.toHaveBeenCalled();
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { email: 'identity-qa@example.com' } });
  });

  it('does not misclassify a workspace unique conflict as an email conflict', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const createMembership = jest.fn();
    prismaMock.$transaction.mockImplementation(async callback => callback({
      user: { create: jest.fn().mockResolvedValue({ id: 'u1' }) },
      workspace: { create: jest.fn().mockRejectedValue(Object.assign(new Error('private slug'), { code: 'P2002' })) },
      workspaceMember: { create: createMembership },
    }));
    await expect(service.register(registration())).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(createMembership).not.toHaveBeenCalled();
  });

  it('returns a safe error when the transaction fails for another reason', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.$transaction.mockRejectedValue(new Error('private storage diagnostic'));
    await expect(service.register(registration())).rejects.toThrow('Registration is temporarily unavailable.');
  });

  it('accepts a valid multibyte password without returning the hash', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const user = { id: 'u1', name: 'Identity QA', email: 'identity-qa@example.com', createdAt: new Date(), passwordHash: 'private' };
    const workspace = { id: 'w1', name: 'Identity QA', slug: 'identity-qa-test' };
    const createUser = jest.fn().mockResolvedValue(user);
    const createMember = jest.fn().mockResolvedValue({});
    prismaMock.$transaction.mockImplementation(async callback => callback({
      user: { create: createUser }, workspace: { create: jest.fn().mockResolvedValue(workspace) },
      workspaceMember: { create: createMember },
    }));
    const result = await service.register(registration('é'.repeat(36)));
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(result.workspace).toEqual(workspace);
    expect(createUser.mock.calls[0][0].data.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(createMember).toHaveBeenCalledWith({ data: { userId: 'u1', workspaceId: 'w1', role: 'OWNER' } });
  });
});
