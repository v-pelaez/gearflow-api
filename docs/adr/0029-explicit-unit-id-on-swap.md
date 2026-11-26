# 29. Unit swap takes an explicit unitId

## Status

Accepted

## Context

A confirmed order can need a different physical unit, for example after a prolonged repair ([0028](0028-maintenance-overrun-returns-409.md)). The decision there left the swap as a stretch goal; it was later built.

## Decision

`PATCH /rentals/:id/items/:itemId/swap` takes the replacement `unitId` instead of choosing one automatically, so the caller decides who gets the booking. The API validates it (same model, not retired and, for a CONFIRMED order, free for the dates) and the EXCLUDE constraint has the final word. It also works on DRAFT orders ([0027](0027-booking-by-model-and-web-channel.md)).

## Alternatives considered

- Automatic replacement: hides a business decision from the caller.
- The unified `unit_blocks` table: not built (see 0028).

## Consequences

Predictable and auditable. Callers need to know which units are free.
