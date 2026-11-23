import type { NestExpressApplication } from '@nestjs/platform-express';
import * as argon2 from 'argon2';
import request from 'supertest';
import type { UserRole } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';

const API = '/api/v1';
const PASSWORD = 'correct-horse-battery';
const d = (value: string): Date => new Date(`${value}T00:00:00Z`);

interface UnitBody {
  id: string;
  serialNumber: string;
  status: string;
  model: { id: string; sku: string };
}

describe('Units', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let managerToken: string;
  let warehouseToken: string;
  let managerId: string;
  let orderId: string;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function tokenFor(role: UserRole): Promise<{ token: string; id: string }> {
    const email = `${role.toLowerCase()}@gearflow.test`;
    const user = await prisma.user.create({
      data: { email, passwordHash: await argon2.hash(PASSWORD), role },
    });
    const res = await http().post(`${API}/auth/login`).send({ email, password: PASSWORD });
    return { token: (res.body as { accessToken: string }).accessToken, id: user.id };
  }

  const makeModel = (maintenanceDays = 0, sku = `SKU-${Math.random()}`) =>
    prisma.equipmentModel.create({
      data: { sku, name: 'Drill', category: 'Tools', maintenanceDays },
    });
  const makeUnit = (modelId: string, serialNumber: string) =>
    prisma.equipmentUnit.create({ data: { modelId, serialNumber } });
  const book = (unitId: string, from: string, until: string, isActive = true) =>
    prisma.rentalOrderItem.create({
      data: {
        rentalOrderId: orderId,
        equipmentUnitId: unitId,
        blockedFrom: d(from),
        blockedUntil: d(until),
        isActive,
      },
    });
  const available = async (from: string, to: string, modelId?: string): Promise<string[]> => {
    const res = await http()
      .get(`${API}/units/availability`)
      .query({ from, to, ...(modelId ? { modelId } : {}) })
      .set(auth(managerToken))
      .expect(200);
    return (res.body as { serialNumber: string }[]).map((u) => u.serialNumber);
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
    const manager = await tokenFor('MANAGER');
    managerToken = manager.token;
    managerId = manager.id;
    warehouseToken = (await tokenFor('WAREHOUSE')).token;
    const client = await prisma.client.create({
      data: { companyName: 'Acme', taxId: 'T-1', contactEmail: 'a@acme.test' },
    });
    const order = await prisma.rentalOrder.create({
      data: {
        clientId: client.id,
        startDate: d('2026-01-01'),
        endDate: d('2026-01-02'),
        createdById: managerId,
      },
    });
    orderId = order.id;
  });

  describe('create / list / retire', () => {
    it('creates an OPERATIONAL unit and lists it with the model summary', async () => {
      const model = await makeModel();
      const created = await http()
        .post(`${API}/units`)
        .set(auth(managerToken))
        .send({ modelId: model.id, serialNumber: 'S-1' })
        .expect(201);
      expect(created.body).toMatchObject({ serialNumber: 'S-1', status: 'OPERATIONAL' });

      const list = await http().get(`${API}/units`).set(auth(warehouseToken)).expect(200);
      const body = list.body as { data: UnitBody[]; meta: { total: number } };
      expect(body.meta.total).toBe(1);
      expect(body.data[0]?.model).toMatchObject({ id: model.id, sku: model.sku });
    });

    it('filters by modelId and status and paginates', async () => {
      const a = await makeModel();
      const b = await makeModel();
      await makeUnit(a.id, 'A-1');
      await makeUnit(a.id, 'A-2');
      await prisma.equipmentUnit.create({
        data: { modelId: b.id, serialNumber: 'B-1', status: 'RETIRED' },
      });
      const byModel = await http()
        .get(`${API}/units`)
        .query({ modelId: a.id, limit: 1 })
        .set(auth(managerToken))
        .expect(200);
      expect(byModel.body).toMatchObject({ meta: { total: 2, totalPages: 2, limit: 1 } });
      const byStatus = await http()
        .get(`${API}/units`)
        .query({ status: 'RETIRED' })
        .set(auth(managerToken))
        .expect(200);
      expect((byStatus.body as { data: UnitBody[] }).data.map((u) => u.serialNumber)).toEqual([
        'B-1',
      ]);
    });

    it('answers 404 for an unknown model, 409 for a duplicate serial, 403 for other roles', async () => {
      const model = await makeModel();
      await http()
        .post(`${API}/units`)
        .set(auth(managerToken))
        .send({ modelId: '019a0000-0000-7000-8000-000000000000', serialNumber: 'X' })
        .expect(404);
      const payload = { modelId: model.id, serialNumber: 'DUP' };
      await http().post(`${API}/units`).set(auth(managerToken)).send(payload).expect(201);
      await http().post(`${API}/units`).set(auth(managerToken)).send(payload).expect(409);
      await http().post(`${API}/units`).set(auth(warehouseToken)).send(payload).expect(403);
      await http().get(`${API}/units`).expect(401);
    });

    it('retires once, writes an audit row, and answers 409 the second time', async () => {
      const unit = await makeUnit((await makeModel()).id, 'R-1');
      const res = await http()
        .patch(`${API}/units/${unit.id}/retire`)
        .set(auth(managerToken))
        .expect(200);
      expect(res.body).toMatchObject({ id: unit.id, status: 'RETIRED' });

      const logs = await prisma.auditLog.findMany({ where: { entityId: unit.id } });
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        entityType: 'EquipmentUnit',
        action: 'RETIRE',
        performedById: managerId,
        previousState: { status: 'OPERATIONAL' },
        newState: { status: 'RETIRED' },
      });

      await http().patch(`${API}/units/${unit.id}/retire`).set(auth(managerToken)).expect(409);
      expect(await prisma.auditLog.count({ where: { entityId: unit.id } })).toBe(1);
    });

    it('does not retire an IN_MAINTENANCE unit and 404s an unknown id', async () => {
      const unit = await prisma.equipmentUnit.create({
        data: { modelId: (await makeModel()).id, serialNumber: 'M-1', status: 'IN_MAINTENANCE' },
      });
      await http().patch(`${API}/units/${unit.id}/retire`).set(auth(managerToken)).expect(409);
      await http()
        .patch(`${API}/units/019a0000-0000-7000-8000-000000000000/retire`)
        .set(auth(managerToken))
        .expect(404);
    });
  });

  describe('availability', () => {
    it('validates dates and roles', async () => {
      const q = (from: string, to: string) =>
        http().get(`${API}/units/availability`).query({ from, to }).set(auth(managerToken));
      await q('2026-03-10', '2026-03-09').expect(400);
      await q('10/03/2026', '2026-03-11').expect(400);
      await q('2026-02-31', '2026-03-11').expect(400);
      await q('2026-03-10', '2026-03-10').expect(200);
      await http()
        .get(`${API}/units/availability`)
        .query({ from: '2026-03-10', to: '2026-03-11' })
        .set(auth(warehouseToken))
        .expect(403);
    });

    it('excludes overlapping active items; keeps inactive and adjacent ones', async () => {
      const model = await makeModel(0);
      const overlap = await makeUnit(model.id, 'OVERLAP');
      const inactive = await makeUnit(model.id, 'INACTIVE');
      const before = await makeUnit(model.id, 'BEFORE');
      const after = await makeUnit(model.id, 'AFTER');
      await makeUnit(model.id, 'FREE');
      await book(overlap.id, '2026-03-12', '2026-03-14');
      await book(inactive.id, '2026-03-10', '2026-03-20', false);
      // Blocked [03-05, 03-10) ends exactly when the request begins.
      await book(before.id, '2026-03-05', '2026-03-10');
      // Request is [03-10, 03-13); a booking starting 03-13 is adjacent.
      await book(after.id, '2026-03-13', '2026-03-15');
      expect(await available('2026-03-10', '2026-03-12')).toEqual([
        'AFTER',
        'BEFORE',
        'FREE',
        'INACTIVE',
      ]);
    });

    it('widens the requested range by the model maintenanceDays', async () => {
      const buffered = await makeModel(2, 'BUF');
      const plain = await makeModel(0, 'PLAIN');
      const b = await makeUnit(buffered.id, 'BUF-1');
      const p = await makeUnit(plain.id, 'PLAIN-1');
      // Request [03-10, 03-13) plus 2 days -> [03-10, 03-15); a booking from 03-14 collides.
      await book(b.id, '2026-03-14', '2026-03-16');
      await book(p.id, '2026-03-14', '2026-03-16');
      expect(await available('2026-03-10', '2026-03-12')).toEqual(['PLAIN-1']);
      // Booking from 03-15 is adjacent to the buffered range.
      await prisma.rentalOrderItem.deleteMany({});
      await book(b.id, '2026-03-15', '2026-03-16');
      expect(await available('2026-03-10', '2026-03-12', buffered.id)).toEqual(['BUF-1']);
    });

    it('excludes RETIRED units and units with open maintenance ending after from', async () => {
      const model = await makeModel();
      await prisma.equipmentUnit.create({
        data: { modelId: model.id, serialNumber: 'RETIRED', status: 'RETIRED' },
      });
      const open = await makeUnit(model.id, 'OPEN-MAINT');
      const endsOnFrom = await makeUnit(model.id, 'ENDS-ON-FROM');
      const done = await makeUnit(model.id, 'DONE-MAINT');
      await makeUnit(model.id, 'FREE');
      const maint = (unitId: string, status: 'OPEN' | 'COMPLETED', end: string) =>
        prisma.maintenanceLog.create({
          data: {
            equipmentUnitId: unitId,
            status,
            startedAt: d('2026-03-01'),
            expectedEndAt: d(end),
          },
        });
      await maint(open.id, 'OPEN', '2026-03-11');
      await maint(endsOnFrom.id, 'OPEN', '2026-03-10');
      await maint(done.id, 'COMPLETED', '2026-03-20');
      expect(await available('2026-03-10', '2026-03-12')).toEqual([
        'DONE-MAINT',
        'ENDS-ON-FROM',
        'FREE',
      ]);
    });

    it('filters by modelId', async () => {
      const a = await makeModel();
      const b = await makeModel();
      await makeUnit(a.id, 'A-1');
      await makeUnit(b.id, 'B-1');
      expect(await available('2026-03-10', '2026-03-12', b.id)).toEqual(['B-1']);
    });
  });
});
