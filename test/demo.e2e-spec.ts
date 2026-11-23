import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DEMO_PASSWORD, DEMO_USER_EMAILS, seedDemoData } from '../src/modules/demo/demo-seed';
import { PrismaService } from '../src/prisma/prisma.service';
import { truncateAll } from './utils/db';

const API = '/api/v1';
const TOKEN = 'demo-reset-token-for-tests';
const HOUR_MS = 3_600_000;

type TestAppFactory = typeof import('./utils/app');

// The demo module is chosen when app.module is first evaluated, so env is set before a fresh import.
async function loadApp(
  demo: boolean,
): Promise<{ app: NestExpressApplication; utils: TestAppFactory }> {
  process.env['DEMO_MODE'] = demo ? 'true' : 'false';
  process.env['DEMO_RESET_TOKEN'] = TOKEN;
  const utils = await import('./utils/app');
  return { app: await utils.createTestApp(), utils };
}

async function snapshot(prisma: PrismaService): Promise<unknown> {
  return {
    users: await prisma.user.findMany({ orderBy: { id: 'asc' } }),
    clients: await prisma.client.findMany({ orderBy: { id: 'asc' } }),
    models: await prisma.equipmentModel.findMany({ orderBy: { id: 'asc' } }),
    units: await prisma.equipmentUnit.findMany({ orderBy: { id: 'asc' } }),
    orders: await prisma.rentalOrder.findMany({ orderBy: { id: 'asc' } }),
    items: await prisma.rentalOrderItem.findMany({ orderBy: { id: 'asc' } }),
  };
}

describe('Demo mode (enabled)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let utils: TestAppFactory;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, utils } = await loadApp(true));
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    utils.resetThrottler(app);
    await truncateAll(prisma);
  });

  it('seeds the described dataset', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    expect(await prisma.user.count()).toBe(4);
    expect(await prisma.client.count()).toBe(2);
    expect(await prisma.equipmentModel.count()).toBe(4);
    const units = await prisma.equipmentUnit.count();
    expect(units).toBeGreaterThanOrEqual(8);
    expect(units).toBeLessThanOrEqual(10);
    const orders = await prisma.rentalOrder.findMany({ include: { items: true } });
    expect(orders.map((o) => o.status).sort()).toEqual(['CONFIRMED', 'DISPATCHED', 'DRAFT']);
    for (const o of orders.filter((x) => x.status !== 'DRAFT')) {
      expect(o.items.length).toBeGreaterThan(0);
      expect(o.items.every((i) => i.isActive)).toBe(true);
    }
  });

  it('seeding twice yields identical data', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    const first = await snapshot(prisma);
    await prisma.$transaction((tx) => seedDemoData(tx));
    expect(await snapshot(prisma)).toEqual(first);
  });

  it('lets every demo user log in', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    for (const email of DEMO_USER_EMAILS) {
      const res = await http().post(`${API}/auth/login`).send({ email, password: DEMO_PASSWORD });
      expect(res.status).toBe(200);
    }
  });

  it('re-seeds on bootstrap when lastResetAt is missing', async () => {
    const second = await utils.createTestApp();
    try {
      expect(await prisma.user.count()).toBe(4);
    } finally {
      await second.close();
    }
  });

  it('re-seeds on bootstrap when lastResetAt is older than 12h, and not when fresh', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    await prisma.client.create({
      data: { companyName: 'Marker', taxId: 'MARKER-1', contactEmail: 'm@marker.test' },
    });

    await prisma.demoState.update({
      where: { id: 1 },
      data: { lastResetAt: new Date(Date.now() - 1 * HOUR_MS) },
    });
    await (await utils.createTestApp()).close();
    expect(await prisma.client.count({ where: { taxId: 'MARKER-1' } })).toBe(1);

    await prisma.demoState.update({
      where: { id: 1 },
      data: { lastResetAt: new Date(Date.now() - 13 * HOUR_MS) },
    });
    await (await utils.createTestApp()).close();
    expect(await prisma.client.count({ where: { taxId: 'MARKER-1' } })).toBe(0);
    expect(await prisma.client.count()).toBe(2);
  });

  describe('POST /demo/reset', () => {
    it('rejects a missing or wrong token with 401', async () => {
      expect((await http().post(`${API}/demo/reset`)).status).toBe(401);
      const wrong = await http().post(`${API}/demo/reset`).set('X-Demo-Reset-Token', 'nope');
      expect(wrong.status).toBe(401);
    });

    it('resets with the right token', async () => {
      await prisma.client.create({
        data: { companyName: 'Marker', taxId: 'MARKER-2', contactEmail: 'm@marker.test' },
      });
      const res = await http().post(`${API}/demo/reset`).set('X-Demo-Reset-Token', TOKEN);
      expect(res.status).toBe(200);
      expect(await prisma.client.count({ where: { taxId: 'MARKER-2' } })).toBe(0);
      expect(await prisma.user.count()).toBe(4);
    });
  });
});

describe('Demo mode (disabled)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    jest.resetModules();
    ({ app } = await loadApp(false));
  });

  afterAll(async () => {
    await app.close();
  });

  it('has no /demo/reset route', async () => {
    const res = await request(app.getHttpServer())
      .post(`${API}/demo/reset`)
      .set('X-Demo-Reset-Token', TOKEN);
    expect(res.status).toBe(404);
  });
});
