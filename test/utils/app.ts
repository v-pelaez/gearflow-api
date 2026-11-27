import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { ResettableThrottlerStorage } from '../../src/common/throttler-storage';

/** `controllers` adds test-only routes (e.g. role-protected ones) to the real app. */
export async function createTestApp(
  options: { controllers?: Type<unknown>[] } = {},
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: options.controllers ?? [],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  await configureApp(app);
  await app.init();
  return app;
}

/** Call in beforeEach so rate-limit counters from one test never leak into the next. */
export function resetThrottler(app: NestExpressApplication): void {
  (app.get(ThrottlerStorage) as ResettableThrottlerStorage).reset();
}
