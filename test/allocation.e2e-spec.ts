import { ConflictException, NotFoundException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { allocateUnits } from '../src/modules/rentals/domain/allocation';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './utils/app';
import { truncateAll } from './utils/db';

describe('allocation engine', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let userId: string;
  let clientId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    userId = (
      await prisma.user.create({ data: { email: 'a@b.test', passwordHash: 'x', role: 'ADMIN' } })
    ).id;
    clientId = (
      await prisma.client.create({
        data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
      })
    ).id;
  });

  const makeModel = (sku: string) =>
    prisma.equipmentModel.create({
      data: { sku, name: sku, category: 'Tools', maintenanceDays: 0 },
    });

  const makeUnit = async (modelId: string, serialNumber: string) =>
    (await prisma.equipmentUnit.create({ data: { modelId, serialNumber } })).id;

  async function book(unitId: string, from: string, until: string) {
    const order = await prisma.rentalOrder.create({
      data: {
        clientId,
        createdById: userId,
        startDate: new Date(from),
        endDate: new Date(until),
      },
    });
    await prisma.rentalOrderItem.create({
      data: {
        rentalOrderId: order.id,
        equipmentUnitId: unitId,
        blockedFrom: new Date(from),
        blockedUntil: new Date(until),
      },
    });
  }

  const allocate = (lines: { modelId: string; quantity: number }[], excludeUnitIds?: string[]) =>
    prisma.$transaction((tx) =>
      allocateUnits(tx, { startDate: '2026-03-01', endDate: '2026-03-05', lines, excludeUnitIds }),
    );

  it('picks the unit whose previous booking ended closest to the start, never-booked last', async () => {
    const model = await makeModel('M1');
    const fresh = await makeUnit(model.id, 'SN-1');
    const old = await makeUnit(model.id, 'SN-2');
    const recent = await makeUnit(model.id, 'SN-3');
    const overlapping = await makeUnit(model.id, 'SN-4');
    await book(old, '2026-01-01', '2026-01-10');
    await book(recent, '2026-02-10', '2026-02-27');
    await book(overlapping, '2026-03-02', '2026-03-03');

    const result = await allocate([{ modelId: model.id, quantity: 3 }]);
    expect(result).toEqual([{ modelId: model.id, unitIds: [recent, old, fresh] }]);
  });

  it('skips excluded units', async () => {
    const model = await makeModel('M1');
    const a = await makeUnit(model.id, 'SN-1');
    const b = await makeUnit(model.id, 'SN-2');
    const result = await allocate([{ modelId: model.id, quantity: 1 }], [a]);
    expect(result).toEqual([{ modelId: model.id, unitIds: [b] }]);
  });

  it('throws 409 listing every short model and allocates nothing', async () => {
    const m1 = await makeModel('M1');
    const m2 = await makeModel('M2');
    const m3 = await makeModel('M3');
    await makeUnit(m1.id, 'A-1');
    await makeUnit(m2.id, 'B-1');
    await makeUnit(m3.id, 'C-1');
    await makeUnit(m3.id, 'C-2');

    const error = await allocate([
      { modelId: m1.id, quantity: 2 },
      { modelId: m2.id, quantity: 1 },
      { modelId: m3.id, quantity: 5 },
    ]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      message: 'Insufficient availability',
      shortages: [
        { modelId: m1.id, requested: 2, available: 1 },
        { modelId: m3.id, requested: 5, available: 2 },
      ],
    });
  });

  it('does not report a false shortage when allocations of the same model run concurrently', async () => {
    const model = await makeModel('M1');
    for (const sn of ['SN-1', 'SN-2', 'SN-3', 'SN-4']) await makeUnit(model.id, sn);

    const results = await Promise.all(
      [1, 2, 3, 4].map(() =>
        allocate([{ modelId: model.id, quantity: 1 }]).catch((e: unknown) => e),
      ),
    );

    // Drafts reserve nothing, so every request must succeed even though they overlap in time.
    expect(results.every((r) => Array.isArray(r))).toBe(true);
  });

  it('throws 404 for an unknown model', async () => {
    const error = await allocate([
      { modelId: '00000000-0000-7000-8000-000000000999', quantity: 1 },
    ]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundException);
  });
});
