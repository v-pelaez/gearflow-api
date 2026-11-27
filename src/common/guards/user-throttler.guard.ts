import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../decorators/current-user.decorator';
import { NamedThrottlerGuard } from './named-throttler.guard';

/**
 * Layer 2, runs after the JWT guard: authenticated requests get their own bucket per user, so an
 * office behind one NAT does not share a quota. Anonymous requests fall back to the IP. The user
 * comes from the verified token only; decoding the JWT here without verifying would let an
 * attacker pick `sub` and drain someone else's quota.
 */
@Injectable()
export class UserThrottlerGuard extends NamedThrottlerGuard {
  protected readonly throttlerName = 'default';

  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const user = req.user as AuthUser | undefined;
    return user ? `user:${user.id}` : super.getTracker(req);
  }
}
