import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import type { Prisma } from '../../generated/prisma/client';
import { computeBlockedRange } from '../rentals/domain/booking-range';

// Lives under src/ so both the Prisma CLI seed (prisma/seed.ts) and the Nest app can import it.

export type DemoDb = Prisma.TransactionClient;

export const DEMO_PASSWORD = 'GearFlowDemo2026!';
export const DEMO_USER_EMAILS = [
  'admin@gearflow.demo',
  'manager@gearflow.demo',
  'warehouse@gearflow.demo',
  'technician@gearflow.demo',
] as const;

export const WEB_CHANNEL_EMAIL = 'web-channel@gearflow.system';

// Random per process, never stored or returned. Fixed per process so re-seeding in one run is identical.
const WEB_CHANNEL_SECRET = randomBytes(32).toString('hex');

const DAY_MS = 86_400_000;
// Fixed salt: a random one would make the stored hashes differ between seed runs.
const DEMO_SALT = Buffer.from('gearflow-demo-s4');

const id = (n: number): string => `00000000-0000-7000-8000-${n.toString().padStart(12, '0')}`;

function utcToday(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

const day = (base: Date, offset: number): Date => new Date(base.getTime() + offset * DAY_MS);

// Ids of the /demo playground fixtures; public/demo/app.js hardcodes the same values, so keep them in sync.
export const PLAYGROUND_CLIENT_ID = id(202);
export const PLAYGROUND_UNIT_ID = id(450);
export const PLAYGROUND_MODEL_ID = id(305);

// Unit counts are sized for the documented examples: 3 cameras let a 2-unit model booking succeed and a
// second 2-unit request for overlapping dates fail with a shortage (requests.http, README).
const MODELS = [
  {
    n: 1,
    sku: 'CAM-CIN-01',
    name: 'Cinema Camera 6K',
    category: 'Cameras',
    maintenanceDays: 2,
    units: 3,
  },
  {
    n: 2,
    sku: 'LGT-LED-01',
    name: 'LED Light Kit 3-Point',
    category: 'Lighting',
    maintenanceDays: 1,
    units: 3,
  },
  {
    n: 3,
    sku: 'SND-REC-01',
    name: 'Field Sound Recorder',
    category: 'Audio',
    maintenanceDays: 0,
    units: 2,
  },
  {
    n: 4,
    sku: 'TRP-FLD-01',
    name: 'Fluid-Head Tripod',
    category: 'Support',
    maintenanceDays: 3,
    units: 2,
  },
  // Its only unit is created separately below, so every playground request contends for it.
  {
    n: 5,
    sku: 'CAM-FX6-01',
    name: 'Sony FX6',
    category: 'Cameras',
    maintenanceDays: 1,
    units: 0,
  },
];

/** Wipes every domain table and inserts the deterministic demo dataset, dates relative to today. */
export async function seedDemoData(db: DemoDb): Promise<void> {
  const today = utcToday();
  const passwordHash = await argon2.hash(DEMO_PASSWORD, { salt: DEMO_SALT });

  // demo_state is kept: the caller owns it. Cascade covers every FK between the tables below.
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE "refresh_tokens", "audit_logs", "maintenance_logs", "rental_order_items", ' +
      '"rental_orders", "equipment_units", "equipment_models", "clients", "users" CASCADE',
  );

  const roles = ['ADMIN', 'MANAGER', 'WAREHOUSE', 'TECHNICIAN'] as const;
  await db.user.createMany({
    data: roles.map((role, i) => ({
      id: id(100 + i),
      email: DEMO_USER_EMAILS[i] as string,
      passwordHash,
      role,
      createdAt: today,
      updatedAt: today,
    })),
  });

  // Owns web-channel orders. The password is random and discarded, and login refuses the role anyway.
  await db.user.create({
    data: {
      id: id(110),
      email: WEB_CHANNEL_EMAIL,
      passwordHash: await argon2.hash(WEB_CHANNEL_SECRET, { salt: DEMO_SALT }),
      role: 'WEB_CHANNEL',
      createdAt: today,
      updatedAt: today,
    },
  });

  // Tax IDs are part of the public examples (web channel lookups), so they must stay stable.
  await db.client.createMany({
    data: [
      {
        id: id(200),
        companyName: 'Northlight Studios',
        taxId: 'DEMO-TAX-001',
        contactEmail: 'bookings@northlight.demo',
      },
      {
        id: id(201),
        companyName: 'Harbor Films',
        taxId: 'DEMO-TAX-002',
        contactEmail: 'produce@harborfilms.demo',
      },
      // Owns every playground booking so the page can list them with a single clientId filter.
      {
        id: PLAYGROUND_CLIENT_ID,
        companyName: 'Playground Rentals',
        taxId: 'DEMO-TAX-PG',
        contactEmail: 'playground@gearflow.demo',
      },
    ].map((c) => ({ ...c, createdAt: today, updatedAt: today })),
  });

  await db.equipmentModel.createMany({
    data: MODELS.map(({ n, sku, name, category, maintenanceDays }) => ({
      id: id(300 + n),
      sku,
      name,
      category,
      maintenanceDays,
      createdAt: today,
      updatedAt: today,
    })),
  });

  // Unit ids: 400 + model * 10 + index, e.g. the second camera is 411.
  const unitId = (model: number, index: number): string => id(400 + model * 10 + index);
  await db.equipmentUnit.createMany({
    data: MODELS.flatMap((m) =>
      Array.from({ length: m.units }, (_, i) => ({
        id: unitId(m.n, i),
        modelId: id(300 + m.n),
        serialNumber: `${m.sku}-${String(i + 1).padStart(3, '0')}`,
        createdAt: today,
        updatedAt: today,
      })),
    ),
  });

  await db.equipmentUnit.create({
    data: {
      id: PLAYGROUND_UNIT_ID,
      modelId: PLAYGROUND_MODEL_ID,
      serialNumber: 'PG-01',
      createdAt: today,
      updatedAt: today,
    },
  });

  const maintenanceOf = (model: number): number =>
    MODELS.find((m) => m.n === model)?.maintenanceDays ?? 0;

  const orders = [
    // DRAFT carries no items: units are only assigned on confirmation.
    {
      n: 1,
      clientN: 0,
      status: 'DRAFT' as const,
      start: 10,
      end: 12,
      units: [] as [number, number][],
    },
    {
      n: 2,
      clientN: 1,
      status: 'CONFIRMED' as const,
      start: 3,
      end: 5,
      units: [
        [1, 0],
        [2, 0],
        [3, 0],
      ] as [number, number][],
    },
    {
      n: 3,
      clientN: 0,
      status: 'DISPATCHED' as const,
      start: -1,
      end: 2,
      units: [
        [1, 1],
        [4, 0],
      ] as [number, number][],
    },
    // Playground unit: kept clear of today+10..today+13, the dates the /demo page races for.
    {
      n: 4,
      clientN: 2,
      status: 'CONFIRMED' as const,
      start: 3,
      end: 6,
      units: [[5, 0]] as [number, number][],
    },
    {
      n: 5,
      clientN: 2,
      status: 'CONFIRMED' as const,
      start: 18,
      end: 22,
      units: [[5, 0]] as [number, number][],
    },
  ];

  for (const o of orders) {
    const startDate = day(today, o.start);
    const endDate = day(today, o.end);
    await db.rentalOrder.create({
      data: {
        id: id(500 + o.n),
        clientId: id(200 + o.clientN),
        startDate,
        endDate,
        status: o.status,
        createdById: id(101),
        checkedOutAt: o.status === 'DISPATCHED' ? today : null,
        notes: `Demo order (${o.status})`,
        createdAt: today,
        updatedAt: today,
        items: {
          create: o.units.map(([model, index]) => ({
            id: id(600 + o.n * 10 + model),
            equipmentUnitId: unitId(model, index),
            ...computeBlockedRange(startDate, endDate, maintenanceOf(model)),
          })),
        },
      },
    });
  }

  await db.demoState.upsert({
    where: { id: 1 },
    create: { id: 1, lastResetAt: new Date() },
    update: { lastResetAt: new Date() },
  });
}
