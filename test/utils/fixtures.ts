import type { NestExpressApplication } from '@nestjs/platform-express';
import * as argon2 from 'argon2';
import request from 'supertest';
import type { UserRole } from '../../src/generated/prisma/enums';
import { PrismaService } from '../../src/prisma/prisma.service';

export const API = '/api/v1';
export const PASSWORD = 'correct-horse-battery';

/** Creates a user with the role and returns its access token. */
export async function createUserToken(
  app: NestExpressApplication,
  prisma: PrismaService,
  role: UserRole,
): Promise<string> {
  const email = `${role.toLowerCase()}@gearflow.test`;
  await prisma.user.create({ data: { email, passwordHash: await argon2.hash(PASSWORD), role } });
  const res = await request(app.getHttpServer())
    .post(`${API}/auth/login`)
    .send({ email, password: PASSWORD });
  return (res.body as { accessToken: string }).accessToken;
}

export const todayUtc = (): Date => {
  const now = new Date();
  return new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
};

/**
 * Model + quantity lines covering the given units. Only exact when the units are the sole free
 * ones of their models (the allocator, not the caller, picks the units).
 */
export async function itemsForUnits(
  prisma: PrismaService,
  unitIds: string[],
): Promise<{ modelId: string; quantity: number }[]> {
  const units = await prisma.equipmentUnit.findMany({
    where: { id: { in: unitIds } },
    select: { modelId: true },
  });
  const counts = new Map<string, number>();
  for (const { modelId } of units) counts.set(modelId, (counts.get(modelId) ?? 0) + 1);
  return [...counts].map(([modelId, quantity]) => ({ modelId, quantity }));
}
