# GearFlow API

[![CI](https://github.com/v-pelaez/gearflow-api/actions/workflows/ci.yml/badge.svg)](https://github.com/v-pelaez/gearflow-api/actions/workflows/ci.yml)

B2B equipment-rental REST API built with **NestJS, TypeScript, PostgreSQL 16 and Prisma**.
Its core feature is **anti double-booking enforced by PostgreSQL itself**: an `EXCLUDE` constraint makes it
impossible to book the same unit twice for overlapping dates, even under concurrent requests.

Features: JWT auth with per-session refresh tokens and four roles, equipment catalog, clients, a rental order
state machine (draft to returned), automatic post-rental maintenance, audit log, and a self-resetting demo mode.

Built with Claude Code as a pair programmer; project instructions for the assistant live in `CLAUDE.md`, and every design decision is recorded as an ADR.

## Live demo

- [Double-booking concurrency playground](https://gearflow.vpelaez.com/demo)
- [Interactive API reference (Scalar)](https://gearflow.vpelaez.com/api/docs)
- [Readiness endpoint](https://gearflow.vpelaez.com/api/v1/health)
- [Architecture case study](https://vpelaez.com/projects/gearflow-api)

Demo data resets automatically every 12 hours: an external scheduler calls a token-guarded reset endpoint, and the API also re-seeds on startup when the data is more than 12 hours old ([ADR 0030](docs/adr/0030-demo-reset-on-startup.md)).

## Quick start

Requirements: Docker. To work on the host instead: Node 26 (see `.nvmrc`) and npm >= 11.10.

```bash
cp .env.example .env
docker compose up --build
```

- API: <http://localhost:3000/api/v1> (readiness: `/api/v1/health`, liveness: `/api/v1/health/live`)
- API reference ([Scalar](https://scalar.com), replaces Swagger UI): <http://localhost:3000/api/docs>; raw OpenAPI JSON at `/api/docs-json`
- Double-booking playground: <http://localhost:3000/demo> (see [Playground](#playground))

Compose starts PostgreSQL, applies migrations and runs the API with `DEMO_MODE=true`, which seeds demo data.
**Liveness vs readiness.** `GET /health/live` only proves the process answers and never touches the database, so the image `HEALTHCHECK` uses it: restarting the API cannot fix a Postgres outage and would only cause a restart loop. `GET /health` also pings the database and is the readiness check. Docker Compose does not restart unhealthy containers, only exited ones (`restart: unless-stopped`); orchestrators such as Render, Koyeb, Kubernetes or ECS act on the health check. See [ADR 0024](docs/adr/0024-liveness-and-readiness-health-checks.md).

To run on the host instead: start only Postgres (`docker compose up -d postgres`), then `npm ci`,
`npx prisma migrate deploy` and `npm run start:dev` (with `ignore-scripts=true` in your npm config, also run `npx prisma generate` and `npm run swagger:metadata` first; see [Testing](#testing)).

### Supply-chain

`.npmrc` sets `min-release-age=7`: `npm install` and `npm update` ignore package versions published less than
7 days ago. Malicious releases are usually detected and pulled within hours or days, so the delay avoids them.
It needs npm >= 11.10 (bundled with Node 26). `npm ci` installs the lockfile as is.

## Playground

`/demo` is one static page served by the API (no build step, no CDN) that makes the anti double-booking guarantee
visible. It logs in automatically as the demo manager, creates N draft orders (2 to 10) for the **same unit and the
same dates**, fires N `PATCH /rentals/:id/confirm` requests at the same moment and shows the outcome of each:
exactly one `200`, the rest `409 Conflict` from the PostgreSQL `EXCLUDE` constraint. Each run cancels the orders it created.

It only exists when the server runs with `DEMO_MODE=true` (which also needs `DEMO_RESET_TOKEN`); `docker compose up`
already sets both, so `http://localhost:3000/demo` works out of the box.

The demo is switched on or off in one place, `DemoModule.register()`, so production builds carry none of its routes ([0033](docs/adr/0033-self-contained-demo-module.md)).

![Double-booking playground after a 5-way race: one request wins, four get 409](docs/playground.png)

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

Base path `/api/v1`. The version is part of the URL (Nest URI versioning, default v1) so a future v2 controller can coexist with v1 and legacy clients keep working. Everything except health, login, refresh and the demo reset needs a Bearer access token.

| Area        | Endpoints                                                                                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health      | `GET /health`, `GET /health/live`                                                                                                                           |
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
- **Throttled** to 20 requests per minute, counted per IP (see [Rate limiting](#rate-limiting)).

Trust assumption: the channel stands in for an authenticated storefront that already knows its customer's tax ID, so the
API key authenticates the _storefront_, not the end customer. Customer accounts and login for the web channel are
deliberately out of scope (see [ADR 0027](docs/adr/0027-booking-by-model-and-web-channel.md)). Do not expose this endpoint to untrusted browsers, and keep the key server-side.

```bash
curl -X POST http://localhost:3000/api/v1/web-orders \
  -H "X-Api-Key: demo-web-channel-api-key-change-me-0123456789" \
  -H "Idempotency-Key: readme-1" -H "Content-Type: application/json" \
  -d '{"taxId":"DEMO-TAX-001","startDate":"2028-03-01","endDate":"2028-03-03","items":[{"modelId":"00000000-0000-7000-8000-000000000301","quantity":2}]}'
```

Two cameras succeed (201); asking for 4 of the 3 demo cameras returns 409 with
`"shortages": [{ "modelId": "...0301", "requested": 4, "available": 3 }]`. More in [`requests.http`](requests.http).

### Rate limiting

Two layers, so that one office behind a NAT does not share a single bucket and invalid tokens are not free:

1. **Flood guard, before authentication:** 300 requests per minute per IP, for every request, including those with forged or expired tokens (which would otherwise be rejected with 401 without being counted).
2. **Quota, after the JWT guard:** 60 requests per minute per authenticated user (`user:<id>`), or per IP for anonymous requests. `POST /auth/login` keeps 5 per minute per IP, `POST /demo/reset` 10 and `POST /web-orders` 20.

The user is taken from the verified token only: reading the `sub` of an unverified JWT would let an attacker drain another user's quota. The web channel authenticates with `X-Api-Key` in a controller-level guard that runs after the global ones, so its orders are counted per IP. Both layers rely on a correct `TRUST_PROXY` for the client IP. See [ADR 0021](docs/adr/0021-two-layer-rate-limiting.md).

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

## Configuration

See [`.env.example`](.env.example). Env vars are validated at startup and the app fails naming the offending one.
Never use the example secrets outside local development.

| Variable              | Required         | Purpose                                                                                  |
| --------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| `DATABASE_URL`        | yes              | PostgreSQL connection string                                                             |
| `JWT_ACCESS_SECRET`   | yes              | Access token signing secret (min 32 chars); `JWT_REFRESH_SECRET` likewise for refresh    |
| `WEB_CHANNEL_API_KEY` | yes              | Shared secret sent as `X-Api-Key` on `POST /web-orders` (min 32 chars)                   |
| `DEMO_MODE`           | no (`false`)     | Seeds demo data, enables `/demo` and `POST /demo/reset`                                  |
| `DEMO_RESET_TOKEN`    | with `DEMO_MODE` | Value of `X-Demo-Reset-Token`                                                            |
| `UMAMI_WEBSITE_ID`    | no (unset)       | Umami website UUID; `/demo` analytics in production, set on the public server only       |
| `GIT_COMMIT`          | no (`unknown`)   | Build commit in the 200 `GET /health` body; set by the image build, leave unset locally |
| `JWT_*_EXPIRES_IN`    | no (`15m`, `7d`) | Access and refresh token lifetimes (`JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`)   |
| `LOG_LEVEL`, `PORT`   | no               | See `.env.example`                                                                       |

Two variables take structured values, and both refuse unsafe input at startup:

- `CORS_ORIGIN`: comma-separated exact origins (`https://app.example.com`) and optional `/^...$/` patterns, for example `/^https:\/\/pr-\d+\.app\.example\.com$/`. Browsers block cross-origin calls unless the origin is allowed (this is not authentication). Patterns must be anchored and must not contain a top-level `|`: an unanchored `/example\.com/` also accepts `https://example.com.attacker.io`, and so does `/^https:\/\/a\.com|https:\/\/b\.com$/`, so the app refuses to start. A pattern cannot contain a comma, because the list is split on commas first.
- `TRUST_PROXY`: `false` (default, local), a hop count (`1` on Render, Koyeb or Fly), or IPs/CIDR subnets/presets (`loopback` for nginx on the same host). Behind a proxy the client IP comes from `X-Forwarded-For`; `false` there puts everyone in one rate-limit bucket. `true` is refused: it trusts any client-written header, so attackers can forge IPs and bypass the limit.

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

Primary CI, container image publishing and release delivery run on Forgejo (`.forgejo/workflows/`, see [ADR 0038](docs/adr/0038-forgejo-workflows-with-kaniko.md)). GitHub is strictly a mirror that runs CI checks only (`.github/workflows/ci.yml`) and no longer publishes or attests GHCR images.

Tests run on Vitest instead of Jest: NestJS 12 is ESM-only, which Vitest handles natively (Jest needed
`--experimental-vm-modules`). Vitest's default compiler (esbuild) does not emit decorator metadata, which Nest
dependency injection needs, so `unplugin-swc` compiles the TypeScript. E2E files run serially against real
PostgreSQL (see [0035](docs/adr/0035-vitest-with-swc-and-swagger-plugin-metadata.md)).

The `@nestjs/swagger` plugin infers DTO schemas from types and JSDoc, so DTOs need far fewer `@ApiProperty` decorators. It is a `tsc` transformer that SWC never runs, so `npm run swagger:metadata` (called by the `pre*` scripts of `lint`, `build`, `test`, `test:e2e` and `start:dev`, and by the Docker build) writes the git-ignored `src/metadata.ts`, which `setupSwagger` loads: build, tests and production serve the same OpenAPI document. If the generator cannot run yet, it first writes an empty stub so a fresh clone still compiles.

If your npm config has `ignore-scripts=true`, npm skips the `pre*` scripts and Prisma's postinstall, so run `npx prisma generate` and `npm run swagger:metadata` by hand after `npm ci` and whenever DTOs change. CI and the Docker build are not affected.

## Design decisions & known limitations

Each decision is recorded as an ADR in [docs/adr](docs/adr/README.md).

- Half-open ranges and the PostgreSQL EXCLUDE constraint: [0001](docs/adr/0001-half-open-date-ranges-and-exclude-constraint.md).
- Physical status vs calendar availability: [0002](docs/adr/0002-physical-status-vs-calendar-availability.md).
- Prisma 7 with hand-written SQL for constraints: [0003](docs/adr/0003-prisma-orm-with-handwritten-constraints.md).
- Strict TypeScript, CommonJS output: [0004](docs/adr/0004-strict-typescript-and-commonjs-output.md).
- Node 26 LTS everywhere and an npm release cooldown: [0005](docs/adr/0005-node-lts-and-npm-release-cooldown.md).
- Zod-validated environment behind AppConfigService: [0006](docs/adr/0006-zod-validated-config.md).
- Async module configuration with forRootAsync: [0007](docs/adr/0007-async-module-configuration.md).
- Global ValidationPipe: [0008](docs/adr/0008-global-validation-pipe.md).
- URI API versioning: [0009](docs/adr/0009-uri-api-versioning.md).
- Global guards with @Public, @Roles and @CurrentUser: [0010](docs/adr/0010-global-guards-and-auth-decorators.md).
- Stateless access tokens and rotated refresh tokens: [0011](docs/adr/0011-stateless-access-jwt-and-rotated-refresh-token.md).
- Refresh tokens in their own table, one session per row: [0012](docs/adr/0012-refresh-tokens-table-one-session-per-row.md).
- Argon2id password hashing: [0013](docs/adr/0013-argon2id-password-hashing.md).
- Dummy hash and generic error on login: [0014](docs/adr/0014-login-dummy-hash-against-user-enumeration.md).
- Passport and dotenv removed: [0015](docs/adr/0015-remove-passport-and-dotenv.md).
- Helmet with a nonce only for the API reference: [0016](docs/adr/0016-helmet-with-scalar-csp-nonce.md).
- Scalar instead of Swagger UI: [0017](docs/adr/0017-scalar-instead-of-swagger-ui.md).
- CORS exact origins and anchored patterns: [0018](docs/adr/0018-cors-exact-origins-and-anchored-patterns.md).
- TRUST_PROXY validation: [0019](docs/adr/0019-trust-proxy-validation.md).
- Per-IP rate limiting (superseded): [0020](docs/adr/0020-per-ip-rate-limiting.md).
- Two-layer rate limiting: [0021](docs/adr/0021-two-layer-rate-limiting.md).
- Audit written by services in the same transaction: [0022](docs/adr/0022-audit-written-by-services-in-transaction.md).
- pino logs to stdout, business audit in the database: [0023](docs/adr/0023-pino-stdout-logging.md).
- Liveness and readiness health checks: [0024](docs/adr/0024-liveness-and-readiness-health-checks.md).
- Idempotency interceptor with a database-claimed key: [0025](docs/adr/0025-idempotency-interceptor.md).
- Idempotency only on POST /rentals: [0026](docs/adr/0026-idempotency-only-on-post-rentals.md).
- Booking by model and a simulated web channel: [0027](docs/adr/0027-booking-by-model-and-web-channel.md).
- Maintenance overrun returns 409 on prepare: [0028](docs/adr/0028-maintenance-overrun-returns-409.md).
- Unit swap with an explicit unitId: [0029](docs/adr/0029-explicit-unit-id-on-swap.md).
- Demo reset on startup or by external trigger: [0030](docs/adr/0030-demo-reset-on-startup.md).
- No in-process cron: [0031](docs/adr/0031-no-in-process-cron.md).
- Static /demo playground page: [0032](docs/adr/0032-static-demo-page.md).
- Self-contained demo module: [0033](docs/adr/0033-self-contained-demo-module.md).
- Jest with e2e against real PostgreSQL (superseded): [0034](docs/adr/0034-jest-with-real-postgres.md).
- Vitest with SWC and Swagger plugin metadata: [0035](docs/adr/0035-vitest-with-swc-and-swagger-plugin-metadata.md).
- ADRs instead of tracker references: [0036](docs/adr/0036-adrs-instead-of-tracker-references.md).
- Signed-digest deployment, build commit in health and no-secrets-in-image check (GHCR publishing retired; partially superseded by [0038](docs/adr/0038-forgejo-workflows-with-kaniko.md)): [0037](docs/adr/0037-signed-image-published-from-ci-pulled-by-the-server.md).
- Forgejo workflows (kaniko build, publish from the checked layout, drop-off delivery): [0038](docs/adr/0038-forgejo-workflows-with-kaniko.md).

Known limitations:

- **Stateless access tokens.** Access tokens are not checked against the database, so after logout one stays valid until it expires (up to 15 minutes).
- **In-memory rate limiting.** Counters live in the process, so they are per instance and reset on restart.
- **Web channel without accounts.** A shared API key plus tax ID lookup stands in for an authenticated storefront; see [Web channel](#web-channel).
- **Playground fixtures.** The `/demo` page uses its own unit (`Sony FX6` serial `PG-01`) and client, never used by the guided flow in `requests.http`. Each run cancels the orders it created; if the rate limit interrupts a run, `POST /demo/reset` restores a clean unit.

## License

This project is licensed under the [MIT License](./LICENSE).
