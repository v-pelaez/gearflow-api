import type { NestExpressApplication } from '@nestjs/platform-express';
import { createTestApp } from './utils/app';
import { truncateAll } from './utils/db';
import { PrismaService } from '../src/prisma/prisma.service';

/** Finds the Postgres SQLSTATE the driver adapter nests inside Prisma's error metadata. */
function sqlState(value: unknown, depth = 0): string | undefined {
  if (depth > 8 || typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const code = record['originalCode'];
  if (typeof code === 'string') return code;
  for (const child of Object.values(record)) {
    const found = sqlState(child, depth + 1);
    if (found) return found;
  }
  return undefined;
}

describe('database booking constraints', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let unitId: string;
  let orderId: string;
  let orderId2: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    const user = await prisma.user.create({
      data: { email: 'a@b.test', passwordHash: 'x', role: 'ADMIN' },
    });
    const client = await prisma.client.create({
      data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
    });
    const model = await prisma.equipmentModel.create({
      data: { sku: 'SKU1', name: 'Drill', category: 'Tools', maintenanceDays: 2 },
    });
    const unit = await prisma.equipmentUnit.create({
      data: { modelId: model.id, serialNumber: 'SN1' },
    });
    unitId = unit.id;
    const dates = { startDate: new Date('2026-01-01'), endDate: new Date('2026-01-09') };
    const common = { clientId: client.id, createdById: user.id, ...dates };
    orderId = (await prisma.rentalOrder.create({ data: common })).id;
    orderId2 = (await prisma.rentalOrder.create({ data: common })).id;
  });

  function insertItem(
    rentalOrderId: string,
    from: string,
    until: string,
    isActive: boolean,
  ): Promise<number> {
    return prisma.$executeRaw`
      INSERT INTO rental_order_items (id, rental_order_id, equipment_unit_id, blocked_from, blocked_until, is_active)
      VALUES (gen_random_uuid(), ${rentalOrderId}::uuid, ${unitId}::uuid, ${from}::date, ${until}::date, ${isActive})`;
  }

  it('rejects overlapping active bookings of one unit with SQLSTATE 23P01', async () => {
    await insertItem(orderId, '2026-01-01', '2026-01-06', true);
    const failure = await insertItem(orderId2, '2026-01-04', '2026-01-08', true).then(
      () => undefined,
      (err: unknown) => err,
    );
    expect(failure).toBeDefined();
    expect(sqlState(failure)).toBe('23P01');
  });

  it('accepts adjacent half-open ranges', async () => {
    await insertItem(orderId, '2026-01-01', '2026-01-06', true);
    await expect(insertItem(orderId2, '2026-01-06', '2026-01-09', true)).resolves.toBe(1);
  });

  it('accepts overlapping rows when one is inactive', async () => {
    await insertItem(orderId, '2026-01-01', '2026-01-06', true);
    await expect(insertItem(orderId2, '2026-01-04', '2026-01-08', false)).resolves.toBe(1);
  });

  it('rejects start_date after end_date on rental orders (check violation 23514)', async () => {
    const existing = await prisma.rentalOrder.findUniqueOrThrow({ where: { id: orderId } });
    const failure = await prisma.$executeRaw`
      INSERT INTO rental_orders (id, client_id, start_date, end_date, created_by_id, updated_at)
      VALUES (gen_random_uuid(), ${existing.clientId}::uuid, '2026-02-10'::date, '2026-02-01'::date,
              ${existing.createdById}::uuid, now())`.then(
      () => undefined,
      (err: unknown) => err,
    );
    expect(failure).toBeDefined();
    expect(sqlState(failure)).toBe('23514');
  });
});
