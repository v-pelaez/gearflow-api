import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as argon2 from 'argon2';
import request from 'supertest';
import { Roles } from '../src/common/decorators/roles.decorator';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';

@Controller('test-roles')
class TestRolesController {
  @Get('admin')
  @Roles('ADMIN')
  admin(): { ok: true } {
    return { ok: true };
  }
}

const EMAIL = 'manager@gearflow.test';
const PASSWORD = 'correct-horse-battery';
const API = '/api/v1';

describe('Auth', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  const http = () => request(app.getHttpServer());
  const login = (password = PASSWORD) =>
    http().post(`${API}/auth/login`).send({ email: EMAIL, password });
  const refresh = (refreshToken: string) =>
    http().post(`${API}/auth/refresh`).send({ refreshToken });

  beforeAll(async () => {
    app = await createTestApp({ controllers: [TestRolesController] });
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    resetThrottler(app);
    await truncateAll(prisma);
    await prisma.user.create({
      data: { email: EMAIL, passwordHash: await argon2.hash(PASSWORD), role: 'MANAGER' },
    });
  });

  it('logs in and returns tokens with sub, role and sid, without leaking hashes', async () => {
    const res = await login().expect(200);
    expect(Object.keys(res.body as object).sort()).toEqual(['accessToken', 'refreshToken']);
    const payload = JSON.parse(
      Buffer.from(
        (res.body as { accessToken: string }).accessToken.split('.')[1] ?? '',
        'base64url',
      ).toString(),
    ) as { sub: string; role: string; sid: string };
    const user = await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(payload).toMatchObject({ sub: user.id, role: 'MANAGER' });
    expect(await prisma.refreshToken.findUnique({ where: { id: payload.sid } })).not.toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|tokenHash|argon2/);
  });

  it('rejects a wrong password and an unknown email with 401', async () => {
    await login('wrong-password').expect(401);
    await http()
      .post(`${API}/auth/login`)
      .send({ email: 'nobody@gearflow.test', password: PASSWORD })
      .expect(401);
  });

  it('refuses to log in the web-channel system user, even with the right password', async () => {
    const email = 'web-channel@gearflow.system';
    await prisma.user.create({
      data: { email, passwordHash: await argon2.hash(PASSWORD), role: 'WEB_CHANNEL' },
    });
    const res = await http().post(`${API}/auth/login`).send({ email, password: PASSWORD });
    const bad = await login('wrong-password');
    expect(res.status).toBe(401);
    expect((res.body as { message: string }).message).toBe(
      (bad.body as { message: string }).message,
    );
  });

  it('requires a token on protected routes but not on health', async () => {
    await http().post(`${API}/auth/logout`).expect(401);
    await http().get(`${API}/test-roles/admin`).expect(401);
    await http().get(`${API}/health`).expect(200);
  });

  it('answers 403 when the role does not match', async () => {
    const { accessToken } = (await login().expect(200)).body as { accessToken: string };
    await http()
      .get(`${API}/test-roles/admin`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);
  });

  it('allows the matching role', async () => {
    await prisma.user.create({
      data: {
        email: 'admin@gearflow.test',
        passwordHash: await argon2.hash(PASSWORD),
        role: 'ADMIN',
      },
    });
    const res = await http()
      .post(`${API}/auth/login`)
      .send({ email: 'admin@gearflow.test', password: PASSWORD })
      .expect(200);
    await http()
      .get(`${API}/test-roles/admin`)
      .set('Authorization', `Bearer ${(res.body as { accessToken: string }).accessToken}`)
      .expect(200);
  });

  it('keeps two sessions of the same account independent', async () => {
    const a = (await login().expect(200)).body as { refreshToken: string };
    const b = (await login().expect(200)).body as { refreshToken: string };
    await refresh(a.refreshToken).expect(200);
    await refresh(b.refreshToken).expect(200);
  });

  it('logout revokes only the current session', async () => {
    const a = (await login().expect(200)).body as { accessToken: string; refreshToken: string };
    const b = (await login().expect(200)).body as { refreshToken: string };
    await http()
      .post(`${API}/auth/logout`)
      .set('Authorization', `Bearer ${a.accessToken}`)
      .expect(204);
    await refresh(a.refreshToken).expect(401);
    await refresh(b.refreshToken).expect(200);
  });

  it('rotates refresh tokens: a used token returns 401', async () => {
    const first = (await login().expect(200)).body as { refreshToken: string };
    const second = (await refresh(first.refreshToken).expect(200)).body as {
      refreshToken: string;
    };
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await refresh(first.refreshToken).expect(401);
    await refresh(second.refreshToken).expect(200);
  });

  it('rejects an access token and a malformed body on refresh', async () => {
    const { accessToken } = (await login().expect(200)).body as { accessToken: string };
    await refresh(accessToken).expect(401);
    await http().post(`${API}/auth/refresh`).send({}).expect(400);
  });

  it('lets only one of two concurrent refreshes of the same token succeed', async () => {
    const { refreshToken } = (await login().expect(200)).body as { refreshToken: string };
    const statuses = (await Promise.all([refresh(refreshToken), refresh(refreshToken)]))
      .map((r) => r.status)
      .sort();
    expect(statuses).toEqual([200, 401]);
  });

  it('throttles login to 5 per minute', async () => {
    for (let i = 0; i < 5; i++) await login().expect(200);
    await login().expect(429);
  });
});
