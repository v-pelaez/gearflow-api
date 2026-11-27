# 1. Half-open date ranges and a PostgreSQL EXCLUDE constraint prevent double booking

## Status

Accepted

## Context

Two orders must never hold the same physical unit on overlapping dates, even when requests arrive concurrently. Checking in application code leaves a race between the check and the insert. Back-to-back rentals (one ends the day another starts) must remain legal.

## Decision

Each order item stores a date range `[start, end + 1 + maintenanceDays)` whose upper bound is exclusive. A PostgreSQL `EXCLUDE USING gist` constraint named `no_overlapping_active_unit_bookings` rejects overlapping ranges for the same unit among active items. The API maps the violation (SQLSTATE 23P01) to HTTP 409. The constraint is raw SQL in `prisma/migrations/*_constraints` (see [0003](0003-prisma-orm-with-handwritten-constraints.md)).

## Alternatives considered

- Application-level check before insert: racy under concurrency.
- Row locks or serializable transactions everywhere: correct but easy to forget in a new code path.
- Closed ranges: adjacent bookings would collide and need off-by-one adjustments.

## Consequences

The guarantee holds for every writer, not just this API. Half-open ranges make adjacency trivial. The cost is that the constraint is invisible to Prisma and must never be dropped when regenerating migrations. The e2e suite fires parallel confirmations on one unit and requires exactly one winner.
