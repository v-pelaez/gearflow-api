import type { NestExpressApplication } from '@nestjs/platform-express';
import * as argon2 from 'argon2';
import request from 'supertest';
import type { UserRole } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';

const API = '/api/v1';
const PASSWORD = 'correct-horse-battery';

describe('Rentals', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let clientId: string;
  let unitId: string;
  const tokens: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (role: UserRole) => ({ Authorization: `Bearer ${tokens[role]}` });

  const createUser = async (role: UserRole) => {
    const email = `${role.toLowerCase()}@gearflow.test`;
    const user = await prisma.user.create({
      data: { email, passwordHash: await argon2.hash(PASSWORD), role },
    });
    const res = await http().post(`${API}/auth/login`).send({ email, password: PASSWORD });
    tokens[role] = (res.body as { accessToken: string }).accessToken;
    return user;
  };

  const createDraft = (startDate: string, endDate: string, unitIds = [unitId], cid = clientId) =>
    http()
      .post(`${API}/rentals`)
      .set(auth('MANAGER'))
      .send({ clientId: cid, startDate, endDate, unitIds });

  const draftId = async (startDate: string, endDate: string) =>
    ((await createDraft(startDate, endDate).expect(201)).body as { id: string }).id;

  const confirm = (id: string, role: UserRole = 'MANAGER') =>
    http().patch(`${API}/rentals/${id}/confirm`).set(auth(role));
  const cancel = (id: string, role: UserRole = 'MANAGER') =>
    http().patch(`${API}/rentals/${id}/cancel`).set(auth(role));

  const actions = async (id: string) =>
    (
      await prisma.auditLog.findMany({
        where: { entityType: 'RentalOrder', entityId: id },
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
    await createUser('ADMIN');
    await createUser('MANAGER');
    await createUser('WAREHOUSE');
    clientId = (
      await prisma.client.create({
        data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
      })
    ).id;
    const model = await prisma.equipmentModel.create({
      data: { sku: 'SKU1', name: 'Drill', category: 'Tools', maintenanceDays: 2 },
    });
    unitId = (
      await prisma.equipmentUnit.create({ data: { modelId: model.id, serialNumber: 'SN1' } })
    ).id;
  });

  describe('create', () => {
    it('creates a DRAFT with inactive items, computed ranges and a CREATED audit row', async () => {
      const res = await createDraft('2026-03-01', '2026-03-03').expect(201);
      const body = res.body as {
        id: string;
        status: string;
        items: { isActive: boolean; blockedFrom: string; blockedUntil: string }[];
      };
      expect(body.status).toBe('DRAFT');
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({
        isActive: false,
        blockedFrom: '2026-03-01',
        blockedUntil: '2026-03-06',
      });
      const order = await prisma.rentalOrder.findUniqueOrThrow({ where: { id: body.id } });
      const manager = await prisma.user.findUniqueOrThrow({
        where: { email: 'manager@gearflow.test' },
      });
      expect(order.createdById).toBe(manager.id);
      expect(await actions(body.id)).toEqual(['CREATED']);
    });

    it('rejects an inactive client with 409', async () => {
      await prisma.client.update({ where: { id: clientId }, data: { isActive: false } });
      await createDraft('2026-03-01', '2026-03-03').expect(409);
    });

    it('rejects startDate after endDate with 400', async () => {
      await createDraft('2026-03-05', '2026-03-03').expect(400);
    });

    it('validates unitIds: empty and duplicates 400, unknown 404, retired 409', async () => {
      await createDraft('2026-03-01', '2026-03-03', []).expect(400);
      await createDraft('2026-03-01', '2026-03-03', [unitId, unitId]).expect(400);
      await createDraft('2026-03-01', '2026-03-03', [
        '0198a000-0000-7000-8000-000000000000',
      ]).expect(404);
      await prisma.equipmentUnit.update({ where: { id: unitId }, data: { status: 'RETIRED' } });
      await createDraft('2026-03-01', '2026-03-03').expect(409);
    });

    it('forbids WAREHOUSE with 403', async () => {
      await http()
        .post(`${API}/rentals`)
        .set(auth('WAREHOUSE'))
        .send({ clientId, startDate: '2026-03-01', endDate: '2026-03-03', unitIds: [unitId] })
        .expect(403);
    });
  });

  describe('read', () => {
    it('lists with filters and returns the detail with client and unit status', async () => {
      const a = await draftId('2026-03-01', '2026-03-03');
      const b = await draftId('2026-05-01', '2026-05-03');
      await confirm(b).expect(200);

      const all = await http().get(`${API}/rentals`).set(auth('WAREHOUSE')).expect(200);
      expect((all.body as { meta: { total: number } }).meta.total).toBe(2);

      const byStatus = await http()
        .get(`${API}/rentals?status=CONFIRMED`)
        .set(auth('WAREHOUSE'))
        .expect(200);
      expect((byStatus.body as { data: { id: string }[] }).data.map((o) => o.id)).toEqual([b]);

      const window = await http()
        .get(`${API}/rentals?from=2026-03-03&to=2026-04-01&clientId=${clientId}`)
        .set(auth('WAREHOUSE'))
        .expect(200);
      expect((window.body as { data: { id: string }[] }).data.map((o) => o.id)).toEqual([a]);

      const detail = await http().get(`${API}/rentals/${a}`).set(auth('WAREHOUSE')).expect(200);
      expect(detail.body).toMatchObject({
        id: a,
        client: { companyName: 'Acme' },
        items: [{ equipmentUnit: { serialNumber: 'SN1', status: 'OPERATIONAL' } }],
      });
      await http().get(`${API}/rentals`).expect(401);
      await http()
        .get(`${API}/rentals/0198a000-0000-7000-8000-000000000000`)
        .set(auth('ADMIN'))
        .expect(404);
    });
  });

  describe('confirm and cancel', () => {
    it('confirms, activates items and audits; confirming twice is 409', async () => {
      const id = await draftId('2026-03-01', '2026-03-03');
      const res = await confirm(id).expect(200);
      expect((res.body as { status: string }).status).toBe('CONFIRMED');
      const items = await prisma.rentalOrderItem.findMany({ where: { rentalOrderId: id } });
      expect(items.every((i) => i.isActive)).toBe(true);
      await confirm(id).expect(409);
      expect(await actions(id)).toEqual(['CREATED', 'CONFIRMED']);
    });

    it('recomputes the range on confirm with the current maintenanceDays', async () => {
      const id = await draftId('2026-03-01', '2026-03-03');
      await prisma.equipmentModel.updateMany({ data: { maintenanceDays: 4 } });
      await confirm(id).expect(200);
      const item = await prisma.rentalOrderItem.findFirstOrThrow({ where: { rentalOrderId: id } });
      expect(item.blockedUntil.toISOString().slice(0, 10)).toBe('2026-03-08');
    });

    it('rejects confirm when a unit is retired or under open maintenance', async () => {
      const id = await draftId('2026-03-01', '2026-03-03');
      await prisma.maintenanceLog.create({
        data: {
          equipmentUnitId: unitId,
          startedAt: new Date('2026-02-20'),
          expectedEndAt: new Date('2026-03-02'),
        },
      });
      await confirm(id).expect(409);
      await prisma.maintenanceLog.deleteMany();
      await prisma.equipmentUnit.update({ where: { id: unitId }, data: { status: 'RETIRED' } });
      await confirm(id).expect(409);
      expect(await actions(id)).toEqual(['CREATED']);
    });

    it('lets exactly one of 10 concurrent overlapping confirms win, never a 500', async () => {
      const N = 10;
      // Every window overlaps 2026-03-05, so any two of them conflict.
      const ids: string[] = [];
      for (let i = 0; i < N; i++) {
        ids.push(await draftId(`2026-03-0${1 + (i % 5)}`, `2026-03-0${5 + (i % 5)}`));
      }
      const results = await Promise.all(ids.map((id) => confirm(id)));
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s >= 500)).toEqual([]);
      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(N - 1);
      expect(
        await prisma.rentalOrderItem.count({ where: { equipmentUnitId: unitId, isActive: true } }),
      ).toBe(1);
      for (const [i, id] of ids.entries()) {
        if (statuses[i] === 200) continue;
        expect((await prisma.rentalOrder.findUniqueOrThrow({ where: { id } })).status).toBe(
          'DRAFT',
        );
        expect(await actions(id)).toEqual(['CREATED']);
      }
    });

    it('honours the maintenance buffer: 4..5 conflicts, 6..8 is free', async () => {
      const first = await draftId('2026-03-01', '2026-03-03');
      await confirm(first).expect(200);
      await confirm(await draftId('2026-03-04', '2026-03-05')).expect(409);
      await confirm(await draftId('2026-03-06', '2026-03-08')).expect(200);
    });

    it('frees the dates on cancel so a conflicting order can then be confirmed', async () => {
      const a = await draftId('2026-03-01', '2026-03-05');
      const b = await draftId('2026-03-03', '2026-03-07');
      await confirm(a).expect(200);
      await confirm(b).expect(409);
      const res = await cancel(a).expect(200);
      expect((res.body as { status: string }).status).toBe('CANCELLED');
      expect(await prisma.rentalOrderItem.count({ where: { isActive: true } })).toBe(0);
      await confirm(b).expect(200);
      expect(await actions(a)).toEqual(['CREATED', 'CONFIRMED', 'CANCELLED']);
    });

    it('cancels a DRAFT, and cancelling from other states is 409', async () => {
      const id = await draftId('2026-03-01', '2026-03-03');
      await cancel(id).expect(200);
      await cancel(id).expect(409);
      await confirm(id).expect(409);

      const dispatched = await draftId('2026-04-01', '2026-04-03');
      await confirm(dispatched).expect(200);
      await prisma.rentalOrder.update({
        where: { id: dispatched },
        data: { status: 'DISPATCHED' },
      });
      const res = await cancel(dispatched).expect(409);
      expect((res.body as { message: string }).message).toMatch(/DISPATCHED to CANCELLED/);
    });

    it('answers 404 for an unknown order and 403 for WAREHOUSE', async () => {
      const id = await draftId('2026-03-01', '2026-03-03');
      await confirm(id, 'WAREHOUSE').expect(403);
      await cancel(id, 'WAREHOUSE').expect(403);
      await confirm('0198a000-0000-7000-8000-000000000000').expect(404);
    });
  });
});
