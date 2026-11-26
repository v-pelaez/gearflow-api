# 20. Global per-IP rate limiting with in-memory storage

## Status

Superseded by [0021](0021-two-layer-rate-limiting.md)

## Context

The API needs protection against floods and brute force before spending CPU on JWT checks or database queries.

## Decision

Use `@nestjs/throttler` with a fixed window: 60 requests per minute per client across the API and 5 per minute on `POST /auth/login`. The throttler is the first global guard. A custom `ResettableThrottlerStorage` (`src/common/throttler-storage.ts`) keeps counters in memory so e2e tests can reset them. The tracker is the IP address, which depends on a correct `TRUST_PROXY` ([0019](0019-trust-proxy-validation.md)).

## Alternatives considered

- Shared Redis storage: needed with several instances.
- Per-user tracking: the throttler ran before the JWT guard, so the user was unknown.
- Rate limiting in a proxy or WAF.
- Sliding window or token bucket.

## Consequences

Simple and cheap, but an office behind one NAT shares a single bucket, and counters are per instance. Replaced by [0021](0021-two-layer-rate-limiting.md).
