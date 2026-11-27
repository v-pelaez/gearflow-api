# 22. Audit records written explicitly by services inside the same transaction

## Status

Accepted

## Context

The audit trail must show who changed what, with the previous and new state, and must never disagree with the data.

## Decision

`AuditService.record(tx, {...})` takes the caller's transaction client, and services (rentals, units, maintenance) call it inside their `$transaction`. The audit row therefore commits or rolls back with the change, can capture the state read under lock, and one operation can produce several events (a swap audits the order and both units).

## Alternatives considered

- Decorator plus interceptor: runs outside the transaction and does not know the previous state.
- Prisma `$extends` auditing every write: no business meaning and no acting user.
- PostgreSQL triggers: lose the acting user unless passed via a session variable.
- Asynchronous events after commit: records can be lost.

## Consequences

Atomic and precise audit data. Some repetition in services (one call per event), which is explicit and easy to review.
