import type { ThrottlerStorage } from '@nestjs/throttler';

interface Window {
  hits: number;
  expiresAt: number;
  blockedUntil: number;
}

/**
 * Fixed-window in-memory throttler storage. Own implementation (instead of the stock one) because
 * it must be resettable so e2e tests do not share rate-limit state.
 */
export class ResettableThrottlerStorage implements ThrottlerStorage {
  private readonly windows = new Map<string, Window>();

  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<{
    totalHits: number;
    timeToExpire: number;
    isBlocked: boolean;
    timeToBlockExpire: number;
  }> {
    const now = Date.now();
    const id = `${throttlerName}:${key}`;
    let w = this.windows.get(id);
    if (!w || (w.expiresAt <= now && w.blockedUntil <= now)) {
      w = { hits: 0, expiresAt: now + ttl, blockedUntil: 0 };
      this.windows.set(id, w);
    }

    if (w.blockedUntil > now) {
      return Promise.resolve(this.record(w, now, true));
    }
    w.hits += 1;
    if (w.hits > limit) {
      if (blockDuration > 0) w.blockedUntil = now + blockDuration;
      return Promise.resolve(this.record(w, now, true));
    }
    return Promise.resolve(this.record(w, now, false));
  }

  reset(): void {
    this.windows.clear();
  }

  private record(w: Window, now: number, isBlocked: boolean) {
    return {
      totalHits: w.hits,
      timeToExpire: Math.max(0, Math.ceil((w.expiresAt - now) / 1000)),
      isBlocked,
      timeToBlockExpire: isBlocked
        ? Math.max(0, Math.ceil((Math.max(w.blockedUntil, w.expiresAt) - now) / 1000))
        : 0,
    };
  }
}
