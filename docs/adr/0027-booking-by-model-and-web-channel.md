# 27. Rentals booked by model and quantity, plus a simulated web channel

## Status

Accepted

## Context

The natural request is "three 4K cameras for these dates", not "units A, B and C". Letting clients choose unit ids needs two calls and leaves a race between availability and booking. The business also wants a storefront-style channel without building customer accounts.

## Decision

Orders are created by model and quantity. The service allocates concrete units at creation with a best-fit rule (smallest idle gap before the start, respecting `maintenanceDays`), all-or-nothing: if there are not enough units it returns 409 with the shortages. One `rental_order_items` row per unit is kept, so the EXCLUDE constraint still enforces double-booking in PostgreSQL ([0001](0001-half-open-date-ranges-and-exclude-constraint.md)). Admins and managers can pin a specific unit with the swap ([0029](0029-explicit-unit-id-on-swap.md)), also on DRAFT orders; confirming re-allocates provisional DRAFT units that were taken meanwhile. The web channel is `POST /web-orders` with `X-Api-Key`, the client found by tax ID, created already CONFIRMED, `Idempotency-Key` required, acting as a seeded `WEB_CHANNEL` system user. The key authenticates the storefront, not the end customer.

## Alternatives considered

- Client-chosen unit ids: two calls and a race.
- Reserve by model quantity and assign units at prepare: loses the database-enforced guarantee.
- Customer accounts with a CUSTOMER role: out of scope.
- Web orders as DRAFT awaiting staff: defeats the self-service idea.
- Identify web clients by id instead of tax ID.
- Confirm returning 409 instead of re-allocating taken DRAFT units.

## Consequences

Simple client contract and strong guarantees. Best fit keeps long gaps free. The shared API key must stay server-side and the endpoint must not be exposed to untrusted browsers.
