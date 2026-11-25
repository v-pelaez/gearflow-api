import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { UserRole } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';
import { API, createUserToken, itemsForUnits, todayUtc } from './utils/fixtures';

interface AuditRow {
  entityType: string;
  entityId: string;
  action: string;
  createdAt: string;
}
interface Page<T> {
  data: T[];
  meta: { total: number };
}

describe('Maintenance completion and audit log query', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let clientId: string;
  let unitId: string; // maintenanceDays 3
  const tokens: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (role: UserRole) => ({ Authorization: `Bearer ${tokens[role]}` });
  const step = (id: string, action: string, role: UserRole = 'WAREHOUSE') =>
    http().patch(`${API}/rentals/${id}/${action}`).set(auth(role));
  const complete = (id: string, role: UserRole, resultingUnitStatus = 'OPERATIONAL') =>
    http()
      .patch(`${API}/maintenance/${id}/complete`)
      .set(auth(role))
      .send({ resultingUnitStatus, notes: 'Replaced worn parts' });

  /** create -> confirm -> prepare -> dispatch -> return(DAMAGED) for 2030-03-01..03. */
  const damagedReturn = async (unit: string) => {
    const created = await http()
      .post(`${API}/rentals`)
      .set(auth('MANAGER'))
      .send({
        clientId,
        startDate: '2030-03-01',
        endDate: '2030-03-03',
        items: await itemsForUnits(prisma, [unit]),
      })
      .expect(201);
    const orderId = (created.body as { id: string }).id;
    await step(orderId, 'confirm', 'MANAGER').expect(200);
    await step(orderId, 'prepare').expect(200);
    await step(orderId, 'dispatch').expect(200);
    await http()
      .patch(`${API}/rentals/${orderId}/return`)
      .set(auth('WAREHOUSE'))
      .send({ items: [{ unitId: unit, returnCondition: 'DAMAGED' }] })
      .expect(200);
    const log = await prisma.maintenanceLog.findFirstOrThrow({ where: { rentalOrderId: orderId } });
    return { orderId, logId: log.id };
  };

  const blockedUntil = async (orderId: string) =>
    (await prisma.rentalOrderItem.findFirstOrThrow({ where: { rentalOrderId: orderId } }))
      .blockedUntil;
  const actions = async (entityType: string, entityId: string) =>
    (
      await prisma.auditLog.findMany({
        where: { entityType, entityId },
        orderBy: { createdAt: 'asc' },
      })
    ).map((a) => a.action);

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
    for (const role of ['ADMIN', 'MANAGER', 'WAREHOUSE', 'TECHNICIAN'] as const) {
      tokens[role] = await createUserToken(app, prisma, role);
    }
    clientId = (
      await prisma.client.create({
        data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
      })
    ).id;
    const model = await prisma.equipmentModel.create({
      data: { sku: 'M3', name: 'M3', category: 'Tools', maintenanceDays: 3 },
    });
    unitId = (
      await prisma.equipmentUnit.create({ data: { modelId: model.id, serialNumber: 'SN3' } })
    ).id;
  });

  it('full flow: return opens maintenance, completion restores the unit and shrinks the block', async () => {
    const { orderId, logId } = await damagedReturn(unitId);
    expect((await prisma.equipmentUnit.findUniqueOrThrow({ where: { id: unitId } })).status).toBe(
      'IN_MAINTENANCE',
    );
    expect((await prisma.maintenanceLog.findUniqueOrThrow({ where: { id: logId } })).status).toBe(
      'OPEN',
    );
    // 2030-03-03 + 1 + 3 maintenance days.
    expect(await blockedUntil(orderId)).toEqual(new Date('2030-03-07T00:00:00.000Z'));

    const res = await complete(logId, 'TECHNICIAN').expect(200);
    const body = res.body as { status: string; notes: string; equipmentUnit: { status: string } };
    expect(body.status).toBe('COMPLETED');
    expect(body.notes).toBe('Replaced worn parts');
    expect(body.equipmentUnit.status).toBe('OPERATIONAL');

    const log = await prisma.maintenanceLog.findUniqueOrThrow({ where: { id: logId } });
    expect(log.completedAt).not.toBeNull();
    expect(log.performedById).not.toBeNull();
    expect((await prisma.equipmentUnit.findUniqueOrThrow({ where: { id: unitId } })).status).toBe(
      'OPERATIONAL',
    );
    // Future order: GREATEST(today, endDate + 1) is 2030-03-04, below the old 03-07.
    expect(await blockedUntil(orderId)).toEqual(new Date('2030-03-04T00:00:00.000Z'));

    expect(await actions('RentalOrder', orderId)).toEqual([
      'CREATED',
      'CONFIRMED',
      'PREPARING',
      'DISPATCHED',
      'RETURNED',
    ]);
    expect(await actions('MaintenanceLog', logId)).toEqual(['OPENED', 'COMPLETED']);
    expect(await actions('EquipmentUnit', unitId)).toEqual(['STATUS_CHANGED', 'STATUS_CHANGED']);
    const item = await prisma.rentalOrderItem.findFirstOrThrow({
      where: { rentalOrderId: orderId },
    });
    expect(await actions('RentalOrderItem', item.id)).toEqual(['BLOCK_SHRUNK']);
  });

  it('never extends a block when a late completion computes a later date', async () => {
    const order = await prisma.rentalOrder.create({
      data: {
        clientId,
        startDate: new Date('2020-03-01T00:00:00.000Z'),
        endDate: new Date('2020-03-03T00:00:00.000Z'),
        status: 'RETURNED',
        createdById: (await prisma.user.findFirstOrThrow()).id,
        items: {
          create: {
            equipmentUnitId: unitId,
            isActive: true,
            blockedFrom: new Date('2020-03-01T00:00:00.000Z'),
            blockedUntil: new Date('2020-03-07T00:00:00.000Z'),
          },
        },
      },
    });
    await prisma.equipmentUnit.update({
      where: { id: unitId },
      data: { status: 'IN_MAINTENANCE' },
    });
    const log = await prisma.maintenanceLog.create({
      data: {
        equipmentUnitId: unitId,
        rentalOrderId: order.id,
        startedAt: new Date('2020-03-04T00:00:00.000Z'),
        expectedEndAt: new Date('2020-03-07T00:00:00.000Z'),
      },
    });

    await complete(log.id, 'ADMIN').expect(200);
    // GREATEST(today, 2020-03-04) is today, later than 2020-03-07: LEAST keeps the old value.
    expect(todayUtc().getTime()).toBeGreaterThan(new Date('2020-03-07').getTime());
    expect(await blockedUntil(order.id)).toEqual(new Date('2020-03-07T00:00:00.000Z'));
    const item = await prisma.rentalOrderItem.findFirstOrThrow({
      where: { rentalOrderId: order.id },
    });
    expect(await actions('RentalOrderItem', item.id)).toEqual([]);
    expect((await prisma.equipmentUnit.findUniqueOrThrow({ where: { id: unitId } })).status).toBe(
      'OPERATIONAL',
    );
  });

  it('completes as RETIRED without touching the block', async () => {
    const { orderId, logId } = await damagedReturn(unitId);
    await complete(logId, 'ADMIN', 'RETIRED').expect(200);
    expect((await prisma.equipmentUnit.findUniqueOrThrow({ where: { id: unitId } })).status).toBe(
      'RETIRED',
    );
    expect(await blockedUntil(orderId)).toEqual(new Date('2030-03-07T00:00:00.000Z'));
  });

  it('answers 409 on a second completion, 400 on a bad body, 404 on an unknown id', async () => {
    const { logId } = await damagedReturn(unitId);
    await complete(logId, 'TECHNICIAN').expect(200);
    await complete(logId, 'TECHNICIAN').expect(409);
    await complete(logId, 'TECHNICIAN', 'IN_MAINTENANCE').expect(400);
    await complete('0190a000-0000-7000-8000-000000000000', 'ADMIN').expect(404);
  });

  it('lets only one of two concurrent completions win', async () => {
    const { logId } = await damagedReturn(unitId);
    const results = await Promise.all([complete(logId, 'ADMIN'), complete(logId, 'TECHNICIAN')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('forbids MANAGER and WAREHOUSE from completing', async () => {
    const { logId } = await damagedReturn(unitId);
    await complete(logId, 'MANAGER').expect(403);
    await complete(logId, 'WAREHOUSE').expect(403);
    expect((await prisma.maintenanceLog.findUniqueOrThrow({ where: { id: logId } })).status).toBe(
      'OPEN',
    );
  });

  it('lists and fetches maintenance logs with unit and model for allowed roles', async () => {
    const { logId } = await damagedReturn(unitId);
    for (const role of ['ADMIN', 'TECHNICIAN', 'MANAGER'] as const) {
      const res = await http().get(`${API}/maintenance`).set(auth(role)).expect(200);
      expect((res.body as Page<unknown>).meta.total).toBe(1);
    }
    await http().get(`${API}/maintenance`).set(auth('WAREHOUSE')).expect(403);

    const open = await http()
      .get(`${API}/maintenance?status=OPEN`)
      .set(auth('MANAGER'))
      .expect(200);
    const rows = (
      open.body as Page<{ equipmentUnit: { serialNumber: string; model: { sku: string } } }>
    ).data;
    expect(rows[0].equipmentUnit.serialNumber).toBe('SN3');
    expect(rows[0].equipmentUnit.model.sku).toBe('M3');
    const done = await http()
      .get(`${API}/maintenance?status=COMPLETED`)
      .set(auth('MANAGER'))
      .expect(200);
    expect((done.body as Page<unknown>).meta.total).toBe(0);

    await http().get(`${API}/maintenance/${logId}`).set(auth('TECHNICIAN')).expect(200);
    await http()
      .get(`${API}/maintenance/0190a000-0000-7000-8000-000000000000`)
      .set(auth('ADMIN'))
      .expect(404);
  });

  it('serves /audit-logs to ADMIN only, newest first, with filters', async () => {
    const { orderId, logId } = await damagedReturn(unitId);
    await complete(logId, 'TECHNICIAN').expect(200);

    await http().get(`${API}/audit-logs`).set(auth('TECHNICIAN')).expect(403);
    await http().get(`${API}/audit-logs`).set(auth('MANAGER')).expect(403);
    await http().get(`${API}/audit-logs`).expect(401);

    const all = await http().get(`${API}/audit-logs?limit=100`).set(auth('ADMIN')).expect(200);
    const rows = (all.body as Page<AuditRow>).data;
    expect(rows.length).toBe(await prisma.auditLog.count());
    const times = rows.map((r) => Date.parse(r.createdAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));

    const byType = await http()
      .get(`${API}/audit-logs?entityType=MaintenanceLog`)
      .set(auth('ADMIN'))
      .expect(200);
    expect((byType.body as Page<AuditRow>).data.map((r) => r.action)).toEqual([
      'COMPLETED',
      'OPENED',
    ]);

    const byEntity = await http()
      .get(`${API}/audit-logs?entityType=RentalOrder&entityId=${orderId}`)
      .set(auth('ADMIN'))
      .expect(200);
    expect((byEntity.body as Page<AuditRow>).data.map((r) => r.action)).toEqual([
      'RETURNED',
      'DISPATCHED',
      'PREPARING',
      'CONFIRMED',
      'CREATED',
    ]);

    const paged = await http()
      .get(`${API}/audit-logs?limit=2&page=2`)
      .set(auth('ADMIN'))
      .expect(200);
    expect((paged.body as Page<AuditRow>).data).toHaveLength(2);
    expect((paged.body as Page<AuditRow>).meta.total).toBe(rows.length);
  });
});
