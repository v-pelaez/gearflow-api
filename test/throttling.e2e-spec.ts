import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { Public } from '../src/common/decorators/public.decorator';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';
import { API, createUserToken } from './utils/fixtures';

@Controller('test-throttle')
class TestThrottleController {
  @Get('private')
  privateRoute(): { ok: true } {
    return { ok: true };
  }

  @Get('private-other')
  otherPrivateRoute(): { ok: true } {
    return { ok: true };
  }

  @Public()
  @Get('public')
  publicRoute(): { ok: true } {
    return { ok: true };
  }

  @Public()
  @Get('public-other')
  otherPublicRoute(): { ok: true } {
    return { ok: true };
  }
}

const USER_LIMIT = 60;
const IP_LIMIT = 300;
// Argon2 logins in the fixtures are slow, and the full suite runs under load.
const SLOW = 30_000;

describe('Two-layer rate limiting', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  const get = (path: string, token?: string) => {
    const req = request(app.getHttpServer()).get(`${API}/test-throttle/${path}`);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  beforeAll(async () => {
    app = await createTestApp({ controllers: [TestThrottleController] });
    prisma = app.get(PrismaService);
  }, SLOW);

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    resetThrottler(app);
    await truncateAll(prisma);
  }, SLOW);

  it(
    'gives each user from the same IP their own 60 per minute bucket',
    async () => {
      const a = await createUserToken(app, prisma, 'MANAGER');
      const b = await createUserToken(app, prisma, 'ADMIN');
      resetThrottler(app);

      for (let i = 0; i < USER_LIMIT; i++) await get('private', a).expect(200);
      await get('private', a).expect(429);
      await get('private', b).expect(200);
    },
    SLOW,
  );

  it(
    'limits anonymous requests per IP at 60 per minute',
    async () => {
      for (let i = 0; i < USER_LIMIT; i++) await get('public').expect(200);
      await get('public').expect(429);
    },
    SLOW,
  );

  it(
    'returns 429 after 300 requests per minute from one IP, even with invalid tokens',
    async () => {
      for (let i = 0; i < IP_LIMIT; i++) await get('private', 'not.a.jwt').expect(401);
      await get('private', 'not.a.jwt').expect(429);
    },
    SLOW,
  );

  it(
    'counts the flood guard per IP across routes, not per route',
    async () => {
      const routes = ['private', 'private-other'];
      for (let i = 0; i < IP_LIMIT; i++)
        await get(routes[i % 2] as string, 'not.a.jwt').expect(401);
      await get('private', 'not.a.jwt').expect(429);
      await get('private-other', 'not.a.jwt').expect(429);
    },
    SLOW,
  );

  it(
    'shares the user quota across routes',
    async () => {
      const a = await createUserToken(app, prisma, 'MANAGER');
      resetThrottler(app);

      for (let i = 0; i < USER_LIMIT; i++)
        await get(i % 2 ? 'private' : 'private-other', a).expect(200);
      await get('private', a).expect(429);
      await get('private-other', a).expect(429);
    },
    SLOW,
  );

  // Guards the contract with @nestjs/throttler's @Throttle() metadata: if the library renamed its key, login
  // would silently fall into the shared anonymous bucket and other traffic could lock users out.
  it(
    'keeps the 5 per minute login limit in its own bucket, apart from other anonymous traffic',
    async () => {
      for (let i = 0; i < USER_LIMIT - 2; i++) await get('public').expect(200);
      const login = () =>
        request(app.getHttpServer())
          .post(`${API}/auth/login`)
          .send({ email: 'nobody@example.com', password: 'wrong-password' });
      for (let i = 0; i < 5; i++) await login().expect(401);
      await login().expect(429);
    },
    SLOW,
  );
});
