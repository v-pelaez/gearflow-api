import { Injectable } from '@nestjs/common';
import { NamedThrottlerGuard } from './named-throttler.guard';

/**
 * Layer 1, runs before authentication: a generous per-IP flood guard. It is the only layer that
 * counts requests with forged or expired tokens, which the JWT guard rejects with 401 before the
 * user layer could see them. The tracker is the default one (`req.ip`, which honours TRUST_PROXY).
 */
@Injectable()
export class IpThrottlerGuard extends NamedThrottlerGuard {
  protected readonly throttlerName = 'ip';
}
