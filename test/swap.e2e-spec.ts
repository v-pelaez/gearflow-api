import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { UserRole } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';
import { API, createUserToken } from './utils/fixtures';

describe('Unit swap on confirmed orders', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let clientId: string;
  let modelId: string;
  const tokens: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (role: UserRole) => ({ Authorization: `Bearer ${tokens[role]}` });
  const unit = async (serialNumber: string, mId = modelId) =>
    (await prisma.equipmentUnit.create({ data: { modelId: mId, serialNumber } })).id;
  const order = async (unitIds: string[], startDate = '2030-05-01', endDate = '2030-05-03') => {
    const res = await http()
      .post(`${API}/rentals`)
      .set(auth('MANAGER'))
      .send({ clientId, startDate, endDate, unitIds })
      .expect(201);
    return (res.body as { id: string }).id;
  };
  const confirmed = async (unitIds: string[], startDate?: string, endDate?: string) => {
    const id = await order(unitIds, startDate, endDate);
    await http().patch(`${API}/rentals/${id}/confirm`).set(auth('MANAGER')).expect(200);
    return id;
  };
  const itemOf = async (orderId: string, unitId: string) =>
    (
      await prisma.rentalOrderItem.findFirstOrThrow({
        where: { rentalOrderId: orderId, equipmentUnitId: unitId },
      })
    ).id;
  const swap = (orderId: string, itemId: string, unitId: string, role: UserRole = 'MANAGER') =>
    http().patch(`${API}/rentals/${orderId}/items/${itemId}/swap`).set(auth(role)).send({ unitId });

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
    for (const role of ['ADMIN', 'MANAGER', 'WAREHOUSE'] as const) {
      tokens[role] = await createUserToken(app, prisma, role);
    }
    clientId = (
      await prisma.client.create({
        data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
      })
    ).id;
    modelId = (
      await prisma.equipmentModel.create({
        data: { sku: 'M1', name: 'M1', category: 'Tools', maintenanceDays: 1 },
      })
    ).id;
  });

  it('swaps the unit, returns the order and writes ITEM_SWAPPED', async () => {
    const a = await unit('A');
    const b = await unit('B');
    const orderId = await confirmed([a]);
    const itemId = await itemOf(orderId, a);

    const res = await swap(orderId, itemId, b, 'ADMIN').expect(200);
    const body = res.body as { status: string; items: { id: string; equipmentUnitId: string }[] };
    expect(body.status).toBe('CONFIRMED');
    expect(body.items).toEqual([expect.objectContaining({ id: itemId, equipmentUnitId: b })]);

    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: orderId, action: 'ITEM_SWAPPED' },
    });
    expect(log.metadata).toEqual({ itemId, fromUnitId: a, toUnitId: b });
  });

  it('rejects a unit booked for overlapping dates and leaves the item unchanged', async () => {
    const a = await unit('A');
    const b = await unit('B');
    await confirmed([b], '2030-05-02', '2030-05-04');
    const orderId = await confirmed([a]);
    const itemId = await itemOf(orderId, a);

    await swap(orderId, itemId, b).expect(409);
    expect(
      (await prisma.rentalOrderItem.findUniqueOrThrow({ where: { id: itemId } })).equipmentUnitId,
    ).toBe(a);
    expect(await prisma.auditLog.count({ where: { action: 'ITEM_SWAPPED' } })).toBe(0);
  });

  it('rejects a unit already in the same order with 409', async () => {
    const a = await unit('A');
    const b = await unit('B');
    const orderId = await confirmed([a, b]);
    await swap(orderId, await itemOf(orderId, a), b).expect(409);
  });

  it('rejects a different model with 400', async () => {
    const a = await unit('A');
    const other = (
      await prisma.equipmentModel.create({
        data: { sku: 'M2', name: 'M2', category: 'Tools', maintenanceDays: 1 },
      })
    ).id;
    const c = await unit('C', other);
    const orderId = await confirmed([a]);
    await swap(orderId, await itemOf(orderId, a), c).expect(400);
  });

  it('rejects the same unit with 400 and an unknown unit with 404', async () => {
    const a = await unit('A');
    const orderId = await confirmed([a]);
    const itemId = await itemOf(orderId, a);
    await swap(orderId, itemId, a).expect(400);
    await swap(orderId, itemId, '00000000-0000-4000-8000-000000000000').expect(404);
  });

  it('rejects a non-operational target with 409', async () => {
    const a = await unit('A');
    const b = await unit('B');
    await prisma.equipmentUnit.update({ where: { id: b }, data: { status: 'IN_MAINTENANCE' } });
    const orderId = await confirmed([a]);
    await swap(orderId, await itemOf(orderId, a), b).expect(409);
  });

  it('rejects an order that is not CONFIRMED with 409', async () => {
    const a = await unit('A');
    const b = await unit('B');
    const orderId = await order([a]);
    await swap(orderId, await itemOf(orderId, a), b).expect(409);
  });

  it('returns 404 for an item of another order or an unknown order', async () => {
    const a = await unit('A');
    const b = await unit('B');
    const c = await unit('C');
    const orderId = await confirmed([a]);
    const otherId = await confirmed([b], '2030-06-01', '2030-06-02');
    await swap(orderId, await itemOf(otherId, b), c).expect(404);
    await swap('00000000-0000-4000-8000-000000000000', await itemOf(orderId, a), c).expect(404);
  });

  it('forbids WAREHOUSE', async () => {
    const a = await unit('A');
    const b = await unit('B');
    const orderId = await confirmed([a]);
    await swap(orderId, await itemOf(orderId, a), b, 'WAREHOUSE').expect(403);
  });
});
