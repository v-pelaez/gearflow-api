import type { NestExpressApplication } from '@nestjs/platform-express';
import * as argon2 from 'argon2';
import request from 'supertest';
import type { UserRole } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';

const API = '/api/v1';
const PASSWORD = 'correct-horse-battery';
const DAY_MS = 86_400_000;

describe('Rentals logistics', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let clientId: string;
  let zeroDayUnit: string; // maintenanceDays 0
  let twoDayUnit: string; // maintenanceDays 2
  let damagedUnit: string; // maintenanceDays 3
  const tokens: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (role: UserRole) => ({ Authorization: `Bearer ${tokens[role]}` });
  const step = (id: string, action: string, role: UserRole = 'WAREHOUSE') =>
    http().patch(`${API}/rentals/${id}/${action}`).set(auth(role));
  const giveBack = (id: string, items: { unitId: string; returnCondition: string }[]) =>
    http().patch(`${API}/rentals/${id}/return`).set(auth('WAREHOUSE')).send({ items });

  const createUser = async (role: UserRole) => {
    const email = `${role.toLowerCase()}@gearflow.test`;
    await prisma.user.create({
      data: { email, passwordHash: await argon2.hash(PASSWORD), role },
    });
    const res = await http().post(`${API}/auth/login`).send({ email, password: PASSWORD });
    tokens[role] = (res.body as { accessToken: string }).accessToken;
  };

  const model = (sku: string, maintenanceDays: number) =>
    prisma.equipmentModel.create({ data: { sku, name: sku, category: 'Tools', maintenanceDays } });
  const unit = async (modelId: string, serialNumber: string) =>
    (await prisma.equipmentUnit.create({ data: { modelId, serialNumber } })).id;

  /** Creates and confirms an order (2030-03-01..03) for the given units. */
  const confirmedOrder = async (unitIds: string[]) => {
    const created = await http()
      .post(`${API}/rentals`)
      .set(auth('MANAGER'))
      .send({ clientId, startDate: '2030-03-01', endDate: '2030-03-03', unitIds })
      .expect(201);
    const id = (created.body as { id: string }).id;
    await step(id, 'confirm', 'MANAGER').expect(200);
    return id;
  };

  const auditActions = async (entityType: string, entityId: string) =>
    (
      await prisma.auditLog.findMany({
        where: { entityType, entityId },
        orderBy: { createdAt: 'asc' },
      })
    ).map((a) => a.action);

  const todayUtc = () => {
    const now = new Date();
    return new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
  };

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
    for (const role of ['ADMIN', 'MANAGER', 'WAREHOUSE'] as const) await createUser(role);
    clientId = (
      await prisma.client.create({
        data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
      })
    ).id;
    zeroDayUnit = await unit((await model('M0', 0)).id, 'SN0');
    twoDayUnit = await unit((await model('M2', 2)).id, 'SN2');
    damagedUnit = await unit((await model('M3', 3)).id, 'SN3');
  });

  it('walks prepare -> dispatch -> return with timestamps for a 0-day unit', async () => {
    const id = await confirmedOrder([zeroDayUnit]);
    await step(id, 'prepare').expect(200);
    await step(id, 'dispatch').expect(200);
    let order = await prisma.rentalOrder.findUniqueOrThrow({ where: { id } });
    expect(order.status).toBe('DISPATCHED');
    expect(order.checkedOutAt).not.toBeNull();
    expect(order.checkedInAt).toBeNull();

    const res = await giveBack(id, [{ unitId: zeroDayUnit, returnCondition: 'OK' }]).expect(200);
    expect((res.body as { status: string }).status).toBe('RETURNED');
    order = await prisma.rentalOrder.findUniqueOrThrow({ where: { id } });
    expect(order.checkedInAt).not.toBeNull();
    const item = await prisma.rentalOrderItem.findFirstOrThrow({ where: { rentalOrderId: id } });
    expect(item.returnCondition).toBe('OK');
    expect(item.isActive).toBe(true);
  });

  it('opens maintenance per the rule on return', async () => {
    const id = await confirmedOrder([zeroDayUnit, twoDayUnit, damagedUnit]);
    await step(id, 'prepare').expect(200);
    await step(id, 'dispatch').expect(200);
    await giveBack(id, [
      { unitId: zeroDayUnit, returnCondition: 'OK' },
      { unitId: twoDayUnit, returnCondition: 'OK' },
      { unitId: damagedUnit, returnCondition: 'DAMAGED' },
    ]).expect(200);

    const status = async (unitId: string) =>
      (await prisma.equipmentUnit.findUniqueOrThrow({ where: { id: unitId } })).status;
    expect(await status(zeroDayUnit)).toBe('OPERATIONAL');
    expect(await status(twoDayUnit)).toBe('IN_MAINTENANCE');
    expect(await status(damagedUnit)).toBe('IN_MAINTENANCE');

    const logs = await prisma.maintenanceLog.findMany({ where: { rentalOrderId: id } });
    expect(logs).toHaveLength(2);
    const byUnit = new Map(logs.map((l) => [l.equipmentUnitId, l]));
    const ok = byUnit.get(twoDayUnit)!;
    expect(ok.status).toBe('OPEN');
    // OK return: the unit stays out until the end of its blocked range (03-03 + 1 + 2 days).
    expect(ok.expectedEndAt).toEqual(new Date('2030-03-06T00:00:00.000Z'));
    const damaged = byUnit.get(damagedUnit)!;
    expect(damaged.startedAt).toEqual(todayUtc());
    expect(damaged.expectedEndAt).toEqual(new Date(todayUtc().getTime() + 3 * DAY_MS));
  });

  it('rejects a return body that misses, repeats or adds units with 400', async () => {
    const id = await confirmedOrder([zeroDayUnit, twoDayUnit]);
    await step(id, 'prepare').expect(200);
    await step(id, 'dispatch').expect(200);
    await giveBack(id, [{ unitId: zeroDayUnit, returnCondition: 'OK' }]).expect(400);
    await giveBack(id, [
      { unitId: zeroDayUnit, returnCondition: 'OK' },
      { unitId: zeroDayUnit, returnCondition: 'OK' },
    ]).expect(400);
    await giveBack(id, [
      { unitId: zeroDayUnit, returnCondition: 'OK' },
      { unitId: damagedUnit, returnCondition: 'OK' },
    ]).expect(400);
    await giveBack(id, [
      { unitId: zeroDayUnit, returnCondition: 'BROKEN' },
      { unitId: twoDayUnit, returnCondition: 'OK' },
    ]).expect(400);
    const order = await prisma.rentalOrder.findUniqueOrThrow({ where: { id } });
    expect(order.status).toBe('DISPATCHED');
  });

  it('refuses to prepare with a non-operational unit, naming its serial, and stays CONFIRMED', async () => {
    const id = await confirmedOrder([zeroDayUnit, twoDayUnit]);
    await prisma.equipmentUnit.update({
      where: { id: twoDayUnit },
      data: { status: 'IN_MAINTENANCE' },
    });
    const res = await step(id, 'prepare').expect(409);
    expect((res.body as { message: string }).message).toMatch(/SN2/);
    expect((res.body as { message: string }).message).toMatch(/[Cc]ancel/);
    const order = await prisma.rentalOrder.findUniqueOrThrow({ where: { id } });
    expect(order.status).toBe('CONFIRMED');
  });

  it('forbids MANAGER on prepare, dispatch and return', async () => {
    const id = await confirmedOrder([zeroDayUnit]);
    await step(id, 'prepare', 'MANAGER').expect(403);
    await step(id, 'dispatch', 'MANAGER').expect(403);
    await http()
      .patch(`${API}/rentals/${id}/return`)
      .set(auth('MANAGER'))
      .send({ items: [{ unitId: zeroDayUnit, returnCondition: 'OK' }] })
      .expect(403);
    await step(id, 'prepare', 'ADMIN').expect(200);
  });

  it('answers 409 for transitions from the wrong state', async () => {
    const id = await confirmedOrder([zeroDayUnit]);
    await step(id, 'dispatch').expect(409);
    await giveBack(id, [{ unitId: zeroDayUnit, returnCondition: 'OK' }]).expect(409);
    await step(id, 'prepare').expect(200);
    await step(id, 'prepare').expect(409);
    await giveBack(id, [{ unitId: zeroDayUnit, returnCondition: 'OK' }]).expect(409);
    await step(id, 'dispatch').expect(200);
    await step(id, 'dispatch').expect(409);
    await step(id, 'prepare').expect(409);
  });

  it('full flow: one audit row per step, with the maintenance side effects audited', async () => {
    const created = await http()
      .post(`${API}/rentals`)
      .set(auth('MANAGER'))
      .send({
        clientId,
        startDate: '2030-03-01',
        endDate: '2030-03-03',
        unitIds: [damagedUnit],
      })
      .expect(201);
    const id = (created.body as { id: string }).id;
    await step(id, 'confirm', 'MANAGER').expect(200);
    await step(id, 'prepare').expect(200);
    await step(id, 'dispatch').expect(200);
    await giveBack(id, [{ unitId: damagedUnit, returnCondition: 'DAMAGED' }]).expect(200);

    expect(await auditActions('RentalOrder', id)).toEqual([
      'CREATED',
      'CONFIRMED',
      'PREPARING',
      'DISPATCHED',
      'RETURNED',
    ]);
    expect(await auditActions('EquipmentUnit', damagedUnit)).toEqual(['STATUS_CHANGED']);
    const log = await prisma.maintenanceLog.findFirstOrThrow({ where: { rentalOrderId: id } });
    expect(await auditActions('MaintenanceLog', log.id)).toEqual(['OPENED']);
    expect(
      (await prisma.equipmentUnit.findUniqueOrThrow({ where: { id: damagedUnit } })).status,
    ).toBe('IN_MAINTENANCE');
  });
});
