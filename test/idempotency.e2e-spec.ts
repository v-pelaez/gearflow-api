import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';
import { API, createUserToken } from './utils/fixtures';

describe('Idempotency-Key on POST /rentals', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let clientId: string;
  let modelId: string;
  let managerToken: string;
  let adminToken: string;

  const post = (token: string, key: string | undefined, body: Record<string, unknown>) => {
    const req = request(app.getHttpServer())
      .post(`${API}/rentals`)
      .set('Authorization', `Bearer ${token}`);
    if (key !== undefined) req.set('Idempotency-Key', key);
    return req.send(body);
  };
  const payload = (endDate = '2026-03-03') => ({
    clientId,
    startDate: '2026-03-01',
    endDate,
    items: [{ modelId, quantity: 1 }],
  });
  const orderCount = () => prisma.rentalOrder.count();

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    resetThrottler(app);
    await truncateAll(prisma);
    managerToken = await createUserToken(app, prisma, 'MANAGER');
    adminToken = await createUserToken(app, prisma, 'ADMIN');
    clientId = (
      await prisma.client.create({
        data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
      })
    ).id;
    const model = await prisma.equipmentModel.create({
      data: { sku: 'SKU1', name: 'Drill', category: 'Tools', maintenanceDays: 2 },
    });
    modelId = model.id;
    await prisma.equipmentUnit.create({ data: { modelId: model.id, serialNumber: 'SN1' } });
  });

  it('behaves as before without the header', async () => {
    await post(managerToken, undefined, payload()).expect(201);
    expect(await prisma.idempotencyKey.count()).toBe(0);
  });

  it('rejects an empty or too long key with 400', async () => {
    await post(managerToken, '', payload()).expect(400);
    await post(managerToken, 'k'.repeat(256), payload()).expect(400);
    await post(managerToken, 'k'.repeat(255), payload()).expect(201);
  });

  it('replays the stored status and body without creating a second order', async () => {
    const first = await post(managerToken, 'key-1', payload()).expect(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    const second = await post(managerToken, 'key-1', payload()).expect(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body).toEqual(first.body);
    expect(await orderCount()).toBe(1);
    const row = await prisma.idempotencyKey.findFirstOrThrow();
    expect(row.status).toBe('COMPLETED');
    expect(row.responseStatus).toBe(201);
  });

  it('treats a reordered JSON body as the same request', async () => {
    const first = await post(managerToken, 'key-1', payload()).expect(201);
    const { clientId: c, startDate, endDate, items } = payload();
    const second = await post(managerToken, 'key-1', { items, endDate, startDate, clientId: c });
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await orderCount()).toBe(1);
  });

  it('rejects the same key with a different body with 422', async () => {
    await post(managerToken, 'key-1', payload()).expect(201);
    await post(managerToken, 'key-1', payload('2026-03-04')).expect(422);
    expect(await orderCount()).toBe(1);
  });

  it('returns 409 while the same key is IN_PROGRESS', async () => {
    const manager = await prisma.user.findUniqueOrThrow({
      where: { email: 'manager@gearflow.test' },
    });
    const { hashRequestBody } = await import('../src/common/idempotency/idempotency.interceptor');
    await prisma.idempotencyKey.create({
      data: {
        userId: manager.id,
        key: 'key-1',
        requestHash: hashRequestBody(payload()),
        status: 'IN_PROGRESS',
      },
    });
    await post(managerToken, 'key-1', payload()).expect(409);
    expect(await orderCount()).toBe(0);
  });

  it('creates exactly one order for concurrent requests with the same key', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => post(managerToken, 'race', payload())),
    );
    for (const r of results) {
      expect([201, 409]).toContain(r.status);
      if (r.status === 201) expect(r.body).toEqual(results.find((x) => x.status === 201)?.body);
    }
    expect(
      results.filter((r) => r.status === 201 && !r.headers['idempotent-replayed']),
    ).toHaveLength(1);
    expect(await orderCount()).toBe(1);
  });

  it('lets a failed request be retried with the same key', async () => {
    const bad = { ...payload(), startDate: '2026-04-01' };
    await post(managerToken, 'key-1', bad).expect(400);
    expect(await prisma.idempotencyKey.count()).toBe(0);
    const ok = await post(managerToken, 'key-1', payload()).expect(201);
    expect(ok.headers['idempotent-replayed']).toBeUndefined();
    expect(await orderCount()).toBe(1);
  });

  it('scopes keys per user', async () => {
    const a = await post(managerToken, 'shared', payload()).expect(201);
    const b = await post(adminToken, 'shared', payload()).expect(201);
    expect(b.headers['idempotent-replayed']).toBeUndefined();
    expect(b.body).not.toEqual(a.body);
    expect(await orderCount()).toBe(2);
  });

  it('reuses an expired key and cleans up the user expired rows', async () => {
    await post(managerToken, 'old', payload()).expect(201);
    await post(managerToken, 'other', payload('2026-03-04')).expect(201);
    await prisma.idempotencyKey.updateMany({
      data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
    });
    const res = await post(managerToken, 'old', payload()).expect(201);
    expect(res.headers['idempotent-replayed']).toBeUndefined();
    expect(await orderCount()).toBe(3);
    const keys = await prisma.idempotencyKey.findMany();
    expect(keys.map((k) => k.key)).toEqual(['old']);
  });
});
