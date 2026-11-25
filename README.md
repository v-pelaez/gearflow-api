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
- API reference (Scalar): _to be filled by the deployment ticket_

> The demo runs on a free tier that sleeps when idle: the **first request after inactivity can take ~30-50 s**
> (cold start). Later requests are fast.

## Quick start

Requirements: Docker.

```bash
cp .env.example .env
docker compose up --build
```

- API: <http://localhost:3000/api/v1> (health: `/api/v1/health`)
- API reference ([Scalar](https://scalar.com), replaces Swagger UI): <http://localhost:3000/api/docs>; raw OpenAPI JSON at `/api/docs-json`
- Double-booking playground: <http://localhost:3000/demo> (see [Playground](#playground))

Compose starts PostgreSQL, applies migrations and runs the API with `DEMO_MODE=true`, which seeds demo data.
To run on the host instead: start only Postgres (`docker compose up -d postgres`), then `npm ci`,
`npx prisma migrate deploy` and `npm run start:dev`.

## Playground

`/demo` is one static page served by the API (no build step, no CDN) that makes the anti double-booking guarantee
visible. It logs in automatically as the demo manager, creates N draft orders (2 to 10) for the **same unit and the
same dates**, fires N `PATCH /rentals/:id/confirm` requests at the same moment and shows the outcome of each:
exactly one `200`, the rest `409 Conflict` from the PostgreSQL `EXCLUDE` constraint. Each run cancels the orders it created.

It only exists when the server runs with `DEMO_MODE=true` (which also needs `DEMO_RESET_TOKEN`); `docker compose up`
already sets both, so `http://localhost:3000/demo` works out of the box.

![Double-booking playground after a 5-way race: one request wins, four get 409](docs/playground.png)

<!-- GIF PLACEHOLDER: the owner records a short GIF of a race and embeds it here, e.g. ![race](docs/playground.gif) -->

## Demo credentials

Password for all users: `GearFlowDemo2026!`

| Role       | Email                      | Permissions                                           |
| ---------- | -------------------------- | ----------------------------------------------------- |
| ADMIN      | `admin@gearflow.demo`      | Everything, including audit logs                      |
| MANAGER    | `manager@gearflow.demo`    | Clients, catalog, units, create/confirm/cancel orders |
| WAREHOUSE  | `warehouse@gearflow.demo`  | Prepare, dispatch and return orders                   |
| TECHNICIAN | `technician@gearflow.demo` | Maintenance logs                                      |

A seeded system user, `web-channel@gearflow.system` (role `WEB_CHANNEL`), owns the orders placed through the web channel. It has no usable password and login always returns 401.

Demo clients (tax IDs used by the web-channel examples): `DEMO-TAX-001` Northlight Studios, `DEMO-TAX-002` Harbor Films.
The demo catalog has 3 Cinema Cameras, 3 LED light kits, 2 sound recorders and 2 tripods.

The [`requests.http`](requests.http) file (VS Code REST Client) runs the whole flow, including a deliberate 409,
a unit swap and the web channel (success, shortage, idempotent replay, wrong key).

## API overview

Base path `/api/v1`. Everything except health, login, refresh and the demo reset needs a Bearer access token.

| Area        | Endpoints                                                                                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health      | `GET /health`                                                                                                                                               |
| Auth        | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`                                                                                               |
| Models      | `GET /models`, `POST /models`                                                                                                                               |
| Clients     | `GET /clients`, `POST /clients`, `PATCH /clients/:id`                                                                                                       |
| Units       | `GET /units`, `GET /units/availability`, `POST /units`, `PATCH /units/:id/retire`                                                                           |
| Rentals     | `GET /rentals` (filters incl. `source=STAFF\|WEB`), `GET /rentals/:id`, `POST /rentals`, `PATCH /rentals/:id/{confirm,cancel,prepare,dispatch,return}`, `PATCH /rentals/:id/items/:itemId/swap` |
| Web channel | `POST /web-orders` (`X-Api-Key`, required `Idempotency-Key`; no JWT)                                                                                        |
| Maintenance | `GET /maintenance`, `GET /maintenance/:id`, `PATCH /maintenance/:id/complete`                                                                               |
| Audit       | `GET /audit-logs` (ADMIN)                                                                                                                                   |
| Demo        | `POST /demo/reset` (only when `DEMO_MODE=true`, guarded by `X-Demo-Reset-Token`)                                                                            |

Full request/response schemas, roles and error responses are in the API reference (`/api/docs`; raw OpenAPI JSON at `/api/docs-json`).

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

### Booking by model

Orders ask for equipment by **model and quantity** (`items: [{ "modelId": "...", "quantity": 2 }]`), never by unit.
The API picks the units:

- **Best fit.** Among the free units of the model (not retired, no running maintenance), the one whose previous booking ended closest to the
  start date goes first, so bookings pack back to back and long free stretches stay available on other units.
- **All-or-nothing.** If any model lacks enough free units for the dates, nothing is allocated and the response is
  `409 Conflict` with a `shortages` list (`modelId`, `requested`, `available`) so the caller sees what is missing.
- **Draft does not reserve.** Creating a DRAFT only proposes units; blocking happens on `confirm`, where the
  PostgreSQL `EXCLUDE` constraint has the final word.
- **Re-allocation at confirm.** If a proposed unit was taken or stopped being free since the draft was created,
  confirm re-allocates only the lost items (kept units stay) and records them in the audit log metadata under
  `reallocated` (`itemId`, `fromUnitId`, `toUnitId`). If there are not enough free units, confirm fails with the same 409 and shortages.
- **Swap.** `PATCH /rentals/:id/items/:itemId/swap` with an explicit `unitId` replaces one unit of an item on a
  DRAFT or CONFIRMED order (same model, not retired; on a CONFIRMED order also free for the dates).

Staff create orders with `POST /rentals` (JWT); `GET /rentals?source=STAFF|WEB` tells the two channels apart.

### Web channel

`POST /api/v1/web-orders` simulates a storefront placing an order:

- **Auth.** No JWT: the `X-Api-Key` header must equal `WEB_CHANNEL_API_KEY` (wrong or missing key: 401).
- **Customer.** The body carries the client's `taxId` instead of a client id (unknown: 404, inactive client: 409).
- **Required `Idempotency-Key`.** Retries replay the stored response (`Idempotent-Replayed: true`); a missing key is rejected.
- **Auto-confirmed.** The order is created already `CONFIRMED` with `source: WEB`, owned by the `web-channel@gearflow.system`
  user, with its units blocked. A shortage returns the same 409 with `shortages`.
- **Throttled** to 20 requests per minute.

Trust assumption: the channel stands in for an authenticated storefront that already knows its customer's tax ID, so the
API key authenticates the _storefront_, not the end customer. Customer accounts and login for the web channel are
deliberately out of scope. Do not expose this endpoint to untrusted browsers, and keep the key server-side.

```bash
curl -X POST http://localhost:3000/api/v1/web-orders \
  -H "X-Api-Key: demo-web-channel-api-key-change-me-0123456789" \
  -H "Idempotency-Key: readme-1" -H "Content-Type: application/json" \
  -d '{"taxId":"DEMO-TAX-001","startDate":"2028-03-01","endDate":"2028-03-03","items":[{"modelId":"00000000-0000-7000-8000-000000000301","quantity":2}]}'
```

Two cameras succeed (201); asking for 4 of the 3 demo cameras returns 409 with
`"shortages": [{ "modelId": "...0301", "requested": 4, "available": 3 }]`. More in [`requests.http`](requests.http).

### Idempotent order creation

`POST /rentals` accepts an optional `Idempotency-Key` header (required on `POST /web-orders`; 1-255 chars, scoped per user, valid 24 h). Retrying
with the same key and body replays the stored response with `Idempotent-Replayed: true`; the same key with a
different body is a 422, and a still-running request with the same key is a 409. A failed request releases the key
so it can be retried. Expired rows are removed lazily on the next insert (no cron).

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

## Architecture

```mermaid
flowchart TD
    Client([HTTP client / /demo page]) --> Global

    subgraph Global["Global pipeline (src/app.setup.ts, src/common)"]
        direction LR
        RID[Request ID + pino logging] --> Guards[JWT + roles guards, throttler]
        Guards --> Pipe[ValidationPipe]
        Pipe --> Idem[Idempotency interceptor]
        Filter[Exception filter: Postgres errors to 4xx]
    end

    Global --> Features

    subgraph Features["Feature modules (src/modules)"]
        direction LR
        auth
        users
        models
        clients
        units
        rentals
        maintenance
        audit
        demo
        health
    end

    rentals --> Domain["rentals/domain: booking ranges + state machine (pure functions)"]
    Features --> Prisma[PrismaService]
    Prisma --> PG[(PostgreSQL 16: CHECKs + EXCLUDE constraint)]
```

- **Modules.** Each domain lives in `src/modules/<domain>` (controller, service, DTOs). Cross-cutting code (guards,
  decorators, the exception filter, the idempotency interceptor, pagination, request IDs) lives in `src/common`.
  Feature modules reach the database only through the Prisma service.
- **Domain rules.** The pure rules are in [`src/modules/rentals/domain`](src/modules/rentals/domain): the half-open
  booking range (`booking-range.ts`) and the order state machine (`rental-transitions.ts`). They have no Nest or
  database dependencies and are unit-tested on their own; the service only orchestrates them inside transactions.
- **Why the guarantees live in the database.** An application-level "check then insert" is racy under concurrency, so
  the invariants are enforced where they cannot be bypassed: `CHECK` constraints and the
  `no_overlapping_active_unit_bookings` `EXCLUDE USING gist` constraint, written as raw SQL in
  `prisma/migrations/*_constraints`. The service does not try to predict a conflict; it lets the constraint reject it
  and the exception filter maps the PostgreSQL error to `409`. The e2e suite races 10 parallel confirms at one unit
  and asserts exactly one wins.
- **Request IDs and logging.** Every response carries `X-Request-Id`: a well-formed incoming id (printable ASCII, up to
  128 chars) is reused so traces can span services, otherwise a UUID is generated, including for 404s and errors. Logs
  use `nestjs-pino` (pretty in development, JSON when `NODE_ENV=production`, level from `LOG_LEVEL`) and each line
  carries the request id. `Authorization`, cookies, `X-Demo-Reset-Token`, passwords and refresh tokens are redacted.
- **Idempotency.** `POST /rentals` (and only that route) honours `Idempotency-Key`, see
  [Idempotent order creation](#idempotent-order-creation). The key is claimed with a unique `(userId, key)` insert, so
  concurrent duplicates are decided by the database as well.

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

- **Scalar replaces Swagger UI**. The OpenAPI document is still generated by `@nestjs/swagger`; only the UI
  changed. Scalar is served from a self-hosted bundle at `/api/docs`, so the CSP can stay `script-src 'self'` plus a nonce.
- **The playground is one static page at `/demo`**: plain HTML, CSS and JS in `public/demo`, no framework or
  build step, registered only when `DEMO_MODE=true`.
- **Unit swap is the way out of overrun maintenance.** `PATCH /rentals/:id/items/:itemId/swap` was a stretch goal;
  a unified `unit_blocks` table for rentals and maintenance was not built.
- **Accounts out of scope for the web channel**: a shared API key plus tax ID lookup stands in for an
  authenticated storefront; see [Web channel](#web-channel).
- **Swap takes an explicit `unitId`** instead of picking a replacement automatically, so the caller decides
  which unit gets the booking; the API validates it (same model, not retired; on a CONFIRMED order also free for the dates) and the EXCLUDE
  constraint has the final word.
- **Idempotency only on `POST /rentals`**. It is the one create that a client retries blindly after a timeout;
  the state-transition endpoints are already safe to repeat (a second confirm fails with the transition or the
  constraint error).
- **No in-process cron**. The demo reset and the expiry of idempotency keys run on startup, on demand
  or lazily on the next insert; instances that sleep make timers unreliable.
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
- **Playground fixtures.** The `/demo` page uses its own unit (`Sony FX6` serial `PG-01`) and client, never used by the
  guided flow in `requests.http`. Each run cancels the orders it created; if the rate limit (60 requests/min per address)
  interrupts a run, `POST /demo/reset` restores a clean unit.
- **Known limitation: overrun maintenance.** A maintenance log can last longer than the buffer reserved when the
  order was created. Completing it never extends the block, so a _later CONFIRMED order for the same unit_ may start
  while the unit is still IN_MAINTENANCE; it then fails with 409 at `prepare` and has to be cancelled.
  Remedy: `PATCH /rentals/:id/items/:itemId/swap` (MANAGER, ADMIN) replaces the unit of an item on a CONFIRMED order
  with an OPERATIONAL unit of the same model that is free for those dates. A future alternative is a unified
  `unit_blocks` table where rentals and maintenance are both blocks under the same EXCLUDE constraint.

## Configuration

See [`.env.example`](.env.example). Env vars are validated at startup and the app fails naming the missing one.
Never use the example secrets outside local development.

| Variable              | Required         | Purpose                                                                                  |
| --------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| `DATABASE_URL`        | yes              | PostgreSQL connection string                                                             |
| `JWT_ACCESS_SECRET`   | yes              | Access token signing secret (min 32 chars); `JWT_REFRESH_SECRET` likewise for refresh    |
| `WEB_CHANNEL_API_KEY` | yes              | Shared secret sent as `X-Api-Key` on `POST /web-orders` (min 32 chars)                   |
| `DEMO_MODE`           | no (`false`)     | Seeds demo data, enables `/demo` and `POST /demo/reset`                                  |
| `DEMO_RESET_TOKEN`    | with `DEMO_MODE` | Value of `X-Demo-Reset-Token`                                                            |
| `CORS_ORIGIN`, `TRUST_PROXY`, `LOG_LEVEL`, `PORT`, `JWT_*_EXPIRES_IN` | no | See `.env.example`                                              |
