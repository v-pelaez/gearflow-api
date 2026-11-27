# 26. Idempotency only on POST /rentals

## Status

Accepted

## Context

Idempotency has a cost (storage, hashing, client complexity), so it should apply only where it earns its keep.

## Decision

Only `POST /rentals` (and the web channel order, which requires the key) uses `@Idempotent()`. It is the one create a client retries blindly after a timeout. State-transition endpoints are already safe to repeat: a second confirm fails with the transition error or the constraint violation. Mechanism: [0025](0025-idempotency-interceptor.md).

## Alternatives considered

- Idempotency on all POSTs: extra cost where repeats are already harmless.
- No idempotency: duplicate orders on retry.

## Consequences

Small surface and low overhead. A future non-idempotent create endpoint must be evaluated for the decorator.
