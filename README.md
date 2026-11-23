# GearFlow API

[![CI](https://github.com/v-pelaez/gearflow-api/actions/workflows/ci.yml/badge.svg)](https://github.com/v-pelaez/gearflow-api/actions/workflows/ci.yml)

B2B equipment-rental REST API built with **NestJS, TypeScript, PostgreSQL 16 and Prisma**.
Its core feature is **anti double-booking enforced by PostgreSQL itself**: an `EXCLUDE` constraint makes it
impossible to book the same unit twice for overlapping dates, even under concurrent requests.

Features: JWT auth with per-session refresh tokens and four roles, equipment catalog, clients, a rental order
state machine (draft to returned), automatic post-rental maintenance, audit log, and a self-resetting demo mode.

## Public demo

<!-- PLACEHOLDER: the deployment ticket fills in the public URLs below. -->

- API: _to be filled by the deployment ticket_
- Swagger UI: _to be filled by the deployment ticket_

> The demo runs on a free tier that sleeps when idle: the **first request after inactivity can take ~30-50 s**
> (cold start). Later requests are fast.

## Quick start

Requirements: Docker.

```bash
cp .env.example .env
docker compose up --build
```

- API: <http://localhost:3000/api/v1> (health: `/api/v1/health`)
- Swagger UI: <http://localhost:3000/api/docs>

Compose starts PostgreSQL, applies migrations and runs the API with `DEMO_MODE=true`, which seeds demo data.
To run on the host instead: start only Postgres (`docker compose up -d postgres`), then `npm ci`,
`npx prisma migrate deploy` and `npm run start:dev`.

## Demo credentials

Password for all users: `GearFlowDemo2026!`

| Role       | Email                      | Permissions                                           |
| ---------- | -------------------------- | ----------------------------------------------------- |
| ADMIN      | `admin@gearflow.demo`      | Everything, including audit logs                      |
| MANAGER    | `manager@gearflow.demo`    | Clients, catalog, units, create/confirm/cancel orders |
| WAREHOUSE  | `warehouse@gearflow.demo`  | Prepare, dispatch and return orders                   |
| TECHNICIAN | `technician@gearflow.demo` | Maintenance logs                                      |

The [`requests.http`](requests.http) file (VS Code REST Client) runs the whole flow, including a deliberate 409.

## API overview

Base path `/api/v1`. Everything except health, login, refresh and the demo reset needs a Bearer access token.

| Area        | Endpoints                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------ |
| Health      | `GET /health`                                                                                                      |
| Auth        | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`                                                      |
| Models      | `GET /models`, `POST /models`                                                                                      |
| Clients     | `GET /clients`, `POST /clients`, `PATCH /clients/:id`                                                              |
| Units       | `GET /units`, `GET /units/availability`, `POST /units`, `PATCH /units/:id/retire`                                  |
| Rentals     | `GET /rentals`, `GET /rentals/:id`, `POST /rentals`, `PATCH /rentals/:id/{confirm,cancel,prepare,dispatch,return}` |
| Maintenance | `GET /maintenance`, `GET /maintenance/:id`, `PATCH /maintenance/:id/complete`                                      |
| Audit       | `GET /audit-logs` (ADMIN)                                                                                          |
| Demo        | `POST /demo/reset` (only when `DEMO_MODE=true`, guarded by `X-Demo-Reset-Token`)                                   |

Full request/response schemas, roles and error responses are in Swagger (`/api/docs`).

### Rental order lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT: create
    DRAFT --> CONFIRMED: confirm (reserves units)
    DRAFT --> CANCELLED: cancel
    CONFIRMED --> CANCELLED: cancel (releases dates)
    CONFIRMED --> PREPARING: prepare (all units OPERATIONAL)
    PREPARING --> DISPATCHED: dispatch
    DISPATCHED --> RETURNED: return (condition per unit)
    RETURNED --> [*]
    CANCELLED --> [*]
```

### Maintenance lifecycle

```mermaid
stateDiagram-v2
    [*] --> OPEN: return (DAMAGED, or model maintenanceDays > 0)
    OPEN --> COMPLETED: complete (technician)
    COMPLETED --> [*]

    state "Unit: IN_MAINTENANCE" as inmaint
    state "Unit: OPERATIONAL or RETIRED" as done
    OPEN --> inmaint: unit blocked
    COMPLETED --> done: resultingUnitStatus
```

## Testing

```bash
npm run lint
npm run build
npm test                                   # unit tests
docker compose -f docker-compose.test.yml up -d   # test Postgres on port 5433
npm run test:e2e                           # e2e tests (migrations applied automatically)
```

Set `TEST_DATABASE_URL` to use another database. The full check, also run by CI, is
`npm run lint && npm run build && npm test && npm run test:e2e`.

## Design decisions & known limitations

- **Physical status vs calendar availability.** A unit's `status` (OPERATIONAL, IN_MAINTENANCE, RETIRED) describes
  its physical state now; whether it is free on given dates comes from its bookings. The two are deliberately
  separate, so a unit can be OPERATIONAL yet booked next month.
- **Half-open ranges + EXCLUDE constraint.** Each order item stores a `[start, end + 1 + maintenanceDays)` date
  range (upper bound exclusive), so back-to-back bookings never collide. A PostgreSQL `EXCLUDE USING gist`
  constraint (`no_overlapping_active_unit_bookings`) rejects overlaps among active items; the API maps the
  violation to 409. It lives in raw SQL in `prisma/migrations/*_constraints` because Prisma cannot model it.
- **Per-session refresh tokens.** Every login creates its own refresh token and session; refresh rotates it
  (reuse is rejected) and logout revokes only the current session.
- **Stateless access tokens.** Access tokens are JWTs and are not checked against the database, so after logout
  an access token stays valid until it expires (up to 15 minutes).
- **Demo reset.** With `DEMO_MODE=true` the API seeds deterministic demo data on startup when it is missing or older
  than 12 hours. `POST /demo/reset` (header `X-Demo-Reset-Token`) re-seeds on demand, e.g. from an external scheduler.
- **Known limitation: overrun maintenance.** A maintenance log can last longer than the buffer reserved when the
  order was created. Completing it never extends the block, so a _later CONFIRMED order for the same unit_ may start
  while the unit is still IN_MAINTENANCE; it then fails with 409 at `prepare` and has to be cancelled.
  Accepted for the MVP. Alternatives: swap the unit on the affected order automatically, or a unified
  `unit_blocks` table where rentals and maintenance are both blocks under the same EXCLUDE constraint.

## Configuration

See [`.env.example`](.env.example). Env vars are validated at startup and the app fails naming the missing one.
Never use the example secrets outside local development.
