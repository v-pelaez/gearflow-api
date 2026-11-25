import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';
import { API, createUserToken } from './utils/fixtures';

const API_KEY = 'test-web-channel-api-key-at-least-32-chars';

describe('POST /web-orders', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let modelId: string;
  let clientId: string;
  let managerToken: string;

  const post = (
    body: Record<string, unknown>,
    headers: Record<string, string | undefined> = {
      'X-Api-Key': API_KEY,
      'Idempotency-Key': 'k-1',
    },
  ) => {
    const req = request(app.getHttpServer()).post(`${API}/web-orders`);
    for (const [name, value] of Object.entries(headers))
      if (value !== undefined) req.set(name, value);
    return req.send(body);
  };
  const payload = (overrides: Record<string, unknown> = {}) => ({
    taxId: 'T1',
    startDate: '2026-03-01',
    endDate: '2026-03-03',
    items: [{ modelId, quantity: 2 }],
    ...overrides,
  });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    resetThrottler(app);
    // The guard caches the web-channel user id, so the row must survive truncation with the same id.
    const webUser = await prisma.user.findUnique({
      where: { email: 'web-channel@gearflow.system' },
    });
    await truncateAll(prisma);
    if (webUser) await prisma.user.create({ data: webUser });
    managerToken = await createUserToken(app, prisma, 'MANAGER');
    clientId = (
      await prisma.client.create({
        data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
      })
    ).id;
    modelId = (
      await prisma.equipmentModel.create({
        data: { sku: 'SKU1', name: 'Drill', category: 'Tools', maintenanceDays: 2 },
      })
    ).id;
    await prisma.equipmentUnit.createMany({
      data: [
        { modelId, serialNumber: 'SN1' },
        { modelId, serialNumber: 'SN2' },
        { modelId, serialNumber: 'SN3' },
      ],
    });
  });

  it('creates a CONFIRMED WEB order with active blocked units and audits CREATED + CONFIRMED', async () => {
    const res = await post(payload({ taxId: '  T1 ', notes: 'dock 4' })).expect(201);
    const body = res.body as {
      id: string;
      status: string;
      source: string;
      clientId: string;
      notes: string;
      items: { isActive: boolean; blockedFrom: string; blockedUntil: string }[];
    };
    expect(body).toMatchObject({ status: 'CONFIRMED', source: 'WEB', clientId, notes: 'dock 4' });
    expect(body.items).toHaveLength(2);
    expect(body.items.every((i) => i.isActive)).toBe(true);
    expect(body.items[0]).toMatchObject({ blockedFrom: '2026-03-01', blockedUntil: '2026-03-06' });

    const web = await prisma.user.findUniqueOrThrow({
      where: { email: 'web-channel@gearflow.system' },
    });
    expect(web.role).toBe('WEB_CHANNEL');
    const order = await prisma.rentalOrder.findUniqueOrThrow({ where: { id: body.id } });
    expect(order.createdById).toBe(web.id);

    const logs = await prisma.auditLog.findMany({
      where: { entityType: 'RentalOrder', entityId: body.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((l) => l.action)).toEqual(['CREATED', 'CONFIRMED']);
    expect(logs.every((l) => (l.metadata as { source?: string }).source === 'WEB')).toBe(true);
  });

  it('rejects a missing or wrong API key and a JWT alone with 401', async () => {
    await post(payload(), { 'Idempotency-Key': 'k-1' }).expect(401);
    await post(payload(), { 'X-Api-Key': 'x'.repeat(10), 'Idempotency-Key': 'k-1' }).expect(401);
    await post(payload(), { 'X-Api-Key': 'x'.repeat(80), 'Idempotency-Key': 'k-1' }).expect(401);
    await post(payload(), {
      Authorization: `Bearer ${managerToken}`,
      'Idempotency-Key': 'k-1',
    }).expect(401);
    expect(await prisma.rentalOrder.count()).toBe(0);
  });

  it('requires the Idempotency-Key header', async () => {
    await post(payload(), { 'X-Api-Key': API_KEY }).expect(400);
    expect(await prisma.rentalOrder.count()).toBe(0);
  });

  it('returns 404 for an unknown tax ID and 409 for an inactive client', async () => {
    await post(payload({ taxId: 'NOPE' })).expect(404);
    await prisma.client.update({ where: { id: clientId }, data: { isActive: false } });
    await post(payload()).expect(409);
    expect(await prisma.rentalOrder.count()).toBe(0);
  });

  it('returns 409 with shortages and writes nothing when units are short', async () => {
    const res = await post(payload({ items: [{ modelId, quantity: 4 }] })).expect(409);
    expect((res.body as { shortages: unknown[] }).shortages).toEqual([
      { modelId, requested: 4, available: 3 },
    ]);
    expect(await prisma.rentalOrder.count()).toBe(0);
    expect(await prisma.rentalOrderItem.count()).toBe(0);
  });

  it('replays the original response for the same Idempotency-Key and body', async () => {
    const first = await post(payload()).expect(201);
    const second = await post(payload()).expect(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect((second.body as { id: string }).id).toBe((first.body as { id: string }).id);
    expect(await prisma.rentalOrder.count()).toBe(1);
  });

  it('fills the free units exactly under concurrent web orders, with clean 409s for the rest', async () => {
    const results = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((n) =>
        post(payload({ items: [{ modelId, quantity: 1 }] }), {
          'X-Api-Key': API_KEY,
          'Idempotency-Key': `race-${n}`,
        }),
      ),
    );

    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(3);
    expect(statuses.filter((s) => s === 409)).toHaveLength(3);
    for (const r of results.filter((x) => x.status === 409)) {
      expect((r.body as { message: string }).message).toBe('Insufficient availability');
    }
    expect(await prisma.rentalOrderItem.count({ where: { isActive: true } })).toBe(3);
  });

  it('lists only web orders with GET /rentals?source=WEB', async () => {
    await post(payload()).expect(201);
    await request(app.getHttpServer())
      .post(`${API}/rentals`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ ...payload(), taxId: undefined, clientId, items: [{ modelId, quantity: 1 }] })
      .expect(201);

    const res = await request(app.getHttpServer())
      .get(`${API}/rentals?source=WEB`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    const data = (res.body as { data: { source: string }[] }).data;
    expect(data).toHaveLength(1);
    expect(data[0]?.source).toBe('WEB');
  });
});
