# 21. Two-layer rate limiting: per-IP flood guard, then per-user quota

## Status

Accepted

## Context

Supersedes [0020](0020-per-ip-rate-limiting.md). A single per-IP limit is unfair behind a NAT. Moving the throttler after authentication would fix that but leave requests with invalid tokens uncounted, since they are rejected with 401 first.

## Decision

Layer 1 runs before authentication: per IP, generous (300 per minute), stopping floods including forged tokens. Layer 2 runs after the JWT guard: authenticated requests are tracked as `user:<id>` (60 per minute), anonymous ones per IP. `POST /auth/login` keeps 5 per minute per IP. Implemented with named throttlers of `@nestjs/throttler` and a custom `getTracker`. The web channel authenticates in a controller-level guard that runs after the global ones, so it is counted per IP, acceptable for a single shop server.

## Alternatives considered

- Per-IP only (0020): unfair behind a NAT.
- Per-user only, after the JWT guard: invalid tokens are unlimited.
- Decoding the JWT without verifying it to find the user: an attacker could choose `sub` and drain another user's quota.
- Per-email login limits against credential stuffing: out of scope.

## Consequences

Fair to office networks and still resistant to floods. Per-IP is the only option before identity is known. It still depends on a correct `TRUST_PROXY` ([0019](0019-trust-proxy-validation.md)), and in-memory counters remain per instance.
