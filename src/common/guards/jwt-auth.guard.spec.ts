import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AppConfigService } from '../../config/app-config.service';
import type { TokenPayload } from '../../modules/auth/token.service';
import { JwtAuthGuard } from './jwt-auth.guard';

const SECRET = 'a-test-secret-with-enough-length-0123456789';
const payload: TokenPayload = { sub: 'user-1', role: 'ADMIN', sid: 'session-1' };

describe('JwtAuthGuard', () => {
  const jwt = new JwtService();
  const config = { get: () => SECRET } as unknown as AppConfigService;
  let isPublic: boolean;
  let guard: JwtAuthGuard;

  const reflector = { getAllAndOverride: () => isPublic } as unknown as Reflector;

  function contextWith(request: Record<string, unknown>): ExecutionContext {
    return {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  function requestWith(authorization?: string): Record<string, unknown> {
    return { headers: authorization === undefined ? {} : { authorization } };
  }

  beforeEach(() => {
    isPublic = false;
    guard = new JwtAuthGuard(reflector, jwt, config);
  });

  it('lets public routes through without a token', async () => {
    isPublic = true;
    const request = requestWith();
    await expect(guard.canActivate(contextWith(request))).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('rejects a missing Authorization header', async () => {
    await expect(guard.canActivate(contextWith(requestWith()))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it.each(['Bearer', 'Bearer ', 'Basic abc.def.ghi', 'abc.def.ghi', 'bearer abc.def.ghi'])(
    'rejects a malformed header: %p',
    async (header) => {
      await expect(guard.canActivate(contextWith(requestWith(header)))).rejects.toThrow(
        UnauthorizedException,
      );
    },
  );

  it('rejects a token signed with another secret', async () => {
    const token = await jwt.signAsync(payload, { secret: 'another-secret-entirely-9876543210' });
    await expect(guard.canActivate(contextWith(requestWith(`Bearer ${token}`)))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects an expired token', async () => {
    const token = await jwt.signAsync(payload, { secret: SECRET, expiresIn: -10 });
    await expect(guard.canActivate(contextWith(requestWith(`Bearer ${token}`)))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('accepts a valid token and sets req.user', async () => {
    const token = await jwt.signAsync(payload, { secret: SECRET, expiresIn: 60 });
    const request = requestWith(`Bearer ${token}`);
    await expect(guard.canActivate(contextWith(request))).resolves.toBe(true);
    expect(request.user).toEqual({ id: 'user-1', role: 'ADMIN', sessionId: 'session-1' });
  });
});
