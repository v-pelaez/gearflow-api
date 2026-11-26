# 28. Prolonged maintenance or late return is a documented 409 on prepare

## Status

Accepted

## Context

`blockedUntil` is fixed when an order is confirmed and maintenance does not take part in the EXCLUDE constraint. If a repair or a dispatched order overruns the buffer, a later CONFIRMED order for the same unit sees no database conflict and fails only when it moves to PREPARING.

## Decision

Accept and document the edge case. Moving CONFIRMED to PREPARING with a non-OPERATIONAL unit returns 409 with an explicit message (unit under maintenance, cancel or swap the order). Expected end is `blockedUntil` when the return condition is OK, otherwise `CURRENT_DATE + max(maintenanceDays, 1)` when DAMAGED. The unit swap ([0029](0029-explicit-unit-id-on-swap.md)) was later implemented as the way out.

## Alternatives considered

- Swap endpoint to replace the unit on CONFIRMED orders: chosen later, see 0029.
- A unified `unit_blocks` table (rental and maintenance) under one EXCLUDE constraint: more elegant but rewrites the model and complicates early release.

## Consequences

Honest, small and justified for a portfolio scope. The failure is detected late (at prepare) instead of prevented at confirmation, which the README lists as a known limitation.
