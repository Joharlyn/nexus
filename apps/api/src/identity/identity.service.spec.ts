import { ConflictException, UnauthorizedException } from '@nestjs/common';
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
  };

  const jwtServiceMock = {
    signAsync: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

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
});