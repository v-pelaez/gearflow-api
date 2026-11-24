import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma/prisma.service';
import { seedDemoData } from './demo-seed';

export const DEMO_STALE_AFTER_MS = 12 * 60 * 60 * 1000;

@Injectable()
export class DemoService implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    @InjectPinoLogger(DemoService.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const state = await this.prisma.demoState.findUnique({ where: { id: 1 } });
    const stale = !state || Date.now() - state.lastResetAt.getTime() > DEMO_STALE_AFTER_MS;
    if (!stale) return;
    await this.reset();
    this.logger.info('Demo data was missing or stale; re-seeded');
  }

  /** Truncate and re-seed atomically, so a failed reset never leaves a half-empty demo. */
  async reset(): Promise<Date> {
    await this.prisma.$transaction((tx) => seedDemoData(tx), { timeout: 60_000 });
    const state = await this.prisma.demoState.findUniqueOrThrow({ where: { id: 1 } });
    return state.lastResetAt;
  }
}
