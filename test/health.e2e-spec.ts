import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaHealthIndicator } from '@nestjs/terminus';
import request from 'supertest';
import { createTestApp } from './utils/app';

describe('GET /api/v1/health', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 200 when the database is reachable', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', info: { database: { status: 'up' } } });
  });

  it('reports the build commit', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ commit: 'test-commit' });
  });

  it('answers liveness without querying the database', async () => {
    const pingCheck = vi.spyOn(app.get(PrismaHealthIndicator), 'pingCheck');
    const res = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(pingCheck).not.toHaveBeenCalled();
    pingCheck.mockRestore();
  });
});
