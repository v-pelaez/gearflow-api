import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { Request } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../decorators/current-user.decorator';

export const API_KEY_HEADER = 'x-api-key';
export const WEB_CHANNEL_EMAIL = 'web-channel@gearflow.system';

/** Authenticates the simulated storefront: a shared secret in X-Api-Key acts as the web-channel user. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly expectedDigest: Buffer;
  private webUser: AuthUser | undefined;

  constructor(
    config: AppConfigService,
    private readonly prisma: PrismaService,
  ) {
    // Hashing both sides gives equal-length buffers, so timingSafeEqual never throws or leaks length.
    this.expectedDigest = this.digest(config.get('WEB_CHANNEL_API_KEY'));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const provided = request.headers[API_KEY_HEADER];
    if (
      typeof provided !== 'string' ||
      !timingSafeEqual(this.digest(provided), this.expectedDigest)
    ) {
      throw new UnauthorizedException('Missing or invalid API key');
    }
    request.user = await this.resolveWebUser();
    return true;
  }

  private digest(value: string): Buffer {
    return createHash('sha256').update(value).digest();
  }

  private async resolveWebUser(): Promise<AuthUser> {
    if (this.webUser) return this.webUser;
    // Demo seeding creates this user; outside demo mode it is created on first use. The upsert
    // keeps concurrent first requests safe, and the random password is discarded (login refuses the role).
    const user = await this.prisma.user.upsert({
      where: { email: WEB_CHANNEL_EMAIL },
      update: {},
      create: {
        email: WEB_CHANNEL_EMAIL,
        passwordHash: await argon2.hash(randomBytes(32).toString('hex')),
        role: 'WEB_CHANNEL',
      },
      select: { id: true, role: true },
    });
    this.webUser = { id: user.id, role: user.role, sessionId: 'web-channel' };
    return this.webUser;
  }
}
