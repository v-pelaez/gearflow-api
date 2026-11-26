import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { ThrottlerRequest } from '@nestjs/throttler';

// Metadata key under which @Throttle() stores a per-route limit (not exported by @nestjs/throttler).
const THROTTLER_LIMIT = 'THROTTLER:LIMIT';

/**
 * ThrottlerGuard runs every configured throttler. Each of our two global guards must apply only
 * its own layer, because they sit on different sides of the JWT guard.
 */
export abstract class NamedThrottlerGuard extends ThrottlerGuard {
  protected abstract readonly throttlerName: string;

  protected override handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    if (requestProps.throttler.name !== this.throttlerName) return Promise.resolve(true);
    return super.handleRequest(requestProps);
  }

  /**
   * The library keys every bucket by controller and handler, which would turn "300 requests per
   * minute per IP" into 300 per route. A bucket spans all routes unless the route sets its own
   * @Throttle() limit (login 5/min, demo reset, web orders): those need a bucket of their own, or
   * their limit would be counted against, and by, unrelated traffic.
   */
  protected override generateKey(context: ExecutionContext, suffix: string, name: string): string {
    const hasOwnLimit =
      this.reflector.getAllAndOverride<unknown>(`${THROTTLER_LIMIT}${name}`, [
        context.getHandler(),
        context.getClass(),
      ]) !== undefined;
    if (hasOwnLimit) return super.generateKey(context, suffix, name);
    return createHash('sha256').update(`${name}-${suffix}`).digest('hex');
  }
}
