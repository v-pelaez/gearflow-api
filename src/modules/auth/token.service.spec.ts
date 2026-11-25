import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import type { AppConfigService } from '../../config/app-config.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { TokenService } from './token.service';

const env: Record<string, string> = {
  JWT_ACCESS_SECRET: 'unit-access-secret-at-least-32-characters',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_SECRET: 'unit-refresh-secret-at-least-32-characters',
  JWT_REFRESH_EXPIRES_IN: '7d',
};

interface Row {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

function setup() {
  const rows = new Map<string, Row>();
  const refreshToken = {
    create: jest.fn(({ data }: { data: Row }) => {
      rows.set(data.id, { ...data, revokedAt: null });
      return Promise.resolve(data);
    }),
    findUnique: jest.fn(({ where }: { where: { id: string } }) =>
      Promise.resolve(rows.get(where.id) ?? null),
    ),
    updateMany: jest.fn(({ where }: { where: { id: string; revokedAt: null } }) => {
      const row = rows.get(where.id);
      if (!row || row.revokedAt !== null) return Promise.resolve({ count: 0 });
      row.revokedAt = new Date();
      return Promise.resolve({ count: 1 });
    }),
  };
  const config = { get: (k: string) => env[k] } as unknown as AppConfigService;
  const prisma = { refreshToken } as unknown as PrismaService;
  const jwt = new JwtService();
  return { service: new TokenService(jwt, config, prisma), jwt, rows };
}

describe('TokenService', () => {
  const user = { id: '0192f0a0-0000-7000-8000-000000000001', role: 'MANAGER' as const };

  it('issues tokens carrying sub, role and sid, signed with distinct secrets', async () => {
    const { service, jwt, rows } = setup();
    const pair = await service.issuePair(user);

    const access = jwt.verify<Record<string, unknown>>(pair.accessToken, {
      secret: env['JWT_ACCESS_SECRET'],
    });
    const refresh = jwt.verify<Record<string, unknown>>(pair.refreshToken, {
      secret: env['JWT_REFRESH_SECRET'],
    });
    expect(access).toMatchObject({ sub: user.id, role: 'MANAGER' });
    expect(refresh['sid']).toBe(access['sid']);
    expect(rows.has(access['sid'] as string)).toBe(true);
    expect(() => jwt.verify(pair.accessToken, { secret: env['JWT_REFRESH_SECRET'] })).toThrow();
  });

  it('stores only an argon2 hash of the refresh token', async () => {
    const { service, rows } = setup();
    const pair = await service.issuePair(user);
    const [row] = [...rows.values()];
    expect(row?.tokenHash).not.toContain(pair.refreshToken);
    expect(await argon2.verify(row?.tokenHash ?? '', pair.refreshToken)).toBe(true);
  });

  it('rotates: the old token is revoked and cannot be reused', async () => {
    const { service, rows } = setup();
    const first = await service.issuePair(user);
    const second = await service.rotate(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(rows.size).toBe(2);
    await expect(service.rotate(first.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('lets only one of two concurrent rotations win', async () => {
    const { service } = setup();
    const { refreshToken } = await service.issuePair(user);
    const results = await Promise.allSettled([
      service.rotate(refreshToken),
      service.rotate(refreshToken),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('rejects garbage and access tokens as refresh tokens', async () => {
    const { service } = setup();
    const pair = await service.issuePair(user);
    await expect(service.rotate('nope')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.rotate(pair.accessToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
