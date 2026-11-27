# 25. Idempotency as an interceptor whose key is claimed by a unique insert

## Status

Accepted

## Context

A client that times out will retry a create and must not produce a second order, even when the retries overlap.

## Decision

A Nest interceptor (`src/common/idempotency/idempotency.interceptor.ts`) enabled by `@Idempotent()` handles the `Idempotency-Key` header. It acts before the handler (return the stored response if the key was seen) and after (store the response), which a guard or pipe could not do. RxJS is used only there, to compose the handler's Observable. The key is claimed by a unique insert on `(userId, key)`, so simultaneous requests are decided by the database. The body is hashed canonically (sorted keys); the same key with different content returns 422. Scope is decided in [0026](0026-idempotency-only-on-post-rentals.md).

## Alternatives considered

- Logic inside the rentals service: mixes a cross-cutting concern with business code.
- Idempotency on every POST: see 0026.
- An in-memory lock: fails with several instances.

## Consequences

Correct under concurrency and reusable. It adds a table and a short-lived row per keyed request, expired lazily ([0031](0031-no-in-process-cron.md)).
