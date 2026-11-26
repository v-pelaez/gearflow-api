# 2. Physical status and calendar availability are separate concepts

## Status

Accepted

## Context

A unit can be fine today and still be booked next month, or be in the workshop today and free for a rental starting in three weeks. One field cannot answer both questions.

## Decision

A unit's `status` (OPERATIONAL, IN_MAINTENANCE, RETIRED) describes its physical state now. Availability for given dates is derived from its bookings (see [0001](0001-half-open-date-ranges-and-exclude-constraint.md)). Allocation filters out retired units and consults bookings for the calendar.

## Alternatives considered

- A single availability status updated on every booking: it must be kept in sync and cannot express future dates.
- Materialised daily availability table: more state to keep consistent for no gain at this scale.

## Consequences

A unit can be OPERATIONAL yet booked next month, which matches reality. The price is that a prolonged repair is not visible to the calendar, see [0028](0028-maintenance-overrun-returns-409.md).
