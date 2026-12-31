# Architecture decision records

Each file records one decision in the format Status, Context, Decision, Alternatives considered, Consequences.
Superseded records stay in place and link to their replacement.

| # | Title | Status |
| --- | --- | --- |
| 0001 | [Half-open date ranges and a PostgreSQL EXCLUDE constraint prevent double booking](0001-half-open-date-ranges-and-exclude-constraint.md) | Accepted |
| 0002 | [Physical status and calendar availability are separate concepts](0002-physical-status-vs-calendar-availability.md) | Accepted |
| 0003 | [Prisma 7 as ORM, with unmodellable constraints in hand-written SQL](0003-prisma-orm-with-handwritten-constraints.md) | Accepted |
| 0004 | [Strict TypeScript with CommonJS output loading ESM-only NestJS](0004-strict-typescript-and-commonjs-output.md) | Accepted |
| 0005 | [Node on Active LTS everywhere and an npm release cooldown](0005-node-lts-and-npm-release-cooldown.md) | Accepted |
| 0006 | [Environment validated with Zod and read only through AppConfigService](0006-zod-validated-config.md) | Accepted |
| 0007 | [Config-dependent modules use forRootAsync with a factory](0007-async-module-configuration.md) | Accepted |
| 0008 | [Global ValidationPipe with whitelist, forbidNonWhitelisted and transform](0008-global-validation-pipe.md) | Accepted |
| 0009 | [URI versioning through enableVersioning with default version 1](0009-uri-api-versioning.md) | Accepted |
| 0010 | [Secure-by-default authentication with global guards and metadata decorators](0010-global-guards-and-auth-decorators.md) | Accepted |
| 0011 | [Stateless access JWT and a separately signed, rotated refresh JWT](0011-stateless-access-jwt-and-rotated-refresh-token.md) | Accepted |
| 0012 | [Refresh tokens in their own table, one session per row](0012-refresh-tokens-table-one-session-per-row.md) | Accepted |
| 0013 | [Argon2id for passwords and refresh-token hashes](0013-argon2id-password-hashing.md) | Accepted |
| 0014 | [Login verifies a dummy hash and returns a generic error](0014-login-dummy-hash-against-user-enumeration.md) | Accepted |
| 0015 | [Remove Passport and dotenv in favour of built-in alternatives](0015-remove-passport-and-dotenv.md) | Accepted |
| 0016 | [Helmet with the default CSP and a per-request nonce for the API reference page only](0016-helmet-with-scalar-csp-nonce.md) | Accepted |
| 0017 | [Scalar instead of Swagger UI for the API reference](0017-scalar-instead-of-swagger-ui.md) | Accepted |
| 0018 | [CORS with an exact origin list and mandatory anchored patterns](0018-cors-exact-origins-and-anchored-patterns.md) | Accepted |
| 0019 | [TRUST_PROXY accepts false, a hop count or a subnet list; true is rejected](0019-trust-proxy-validation.md) | Accepted |
| 0020 | [Global per-IP rate limiting with in-memory storage](0020-per-ip-rate-limiting.md) | Superseded by [0021](0021-two-layer-rate-limiting.md) |
| 0021 | [Two-layer rate limiting: per-IP flood guard, then per-user quota](0021-two-layer-rate-limiting.md) | Accepted |
| 0022 | [Audit records written explicitly by services inside the same transaction](0022-audit-written-by-services-in-transaction.md) | Accepted |
| 0023 | [Technical logs to stdout with pino; only business audit in the database](0023-pino-stdout-logging.md) | Accepted |
| 0024 | [Separate liveness and readiness health checks](0024-liveness-and-readiness-health-checks.md) | Accepted |
| 0025 | [Idempotency as an interceptor whose key is claimed by a unique insert](0025-idempotency-interceptor.md) | Accepted |
| 0026 | [Idempotency only on POST /rentals](0026-idempotency-only-on-post-rentals.md) | Accepted |
| 0027 | [Rentals booked by model and quantity, plus a simulated web channel](0027-booking-by-model-and-web-channel.md) | Accepted |
| 0028 | [Prolonged maintenance or late return is a documented 409 on prepare](0028-maintenance-overrun-returns-409.md) | Accepted |
| 0029 | [Unit swap takes an explicit unitId](0029-explicit-unit-id-on-swap.md) | Accepted |
| 0030 | [Demo data reset on startup or by an external trigger](0030-demo-reset-on-startup.md) | Accepted |
| 0031 | [No in-process cron jobs](0031-no-in-process-cron.md) | Accepted |
| 0032 | [The playground is one static page at /demo](0032-static-demo-page.md) | Accepted |
| 0033 | [Demo module is self-contained: register() and its own static page](0033-self-contained-demo-module.md) | Accepted |
| 0034 | [Jest with unit tests beside the code and e2e tests against real PostgreSQL](0034-jest-with-real-postgres.md) | Superseded by [0035](0035-vitest-with-swc-and-swagger-plugin-metadata.md) |
| 0035 | [Vitest with unplugin-swc, and the Swagger plugin through generated metadata](0035-vitest-with-swc-and-swagger-plugin-metadata.md) | Accepted |
| 0036 | [Decisions live in the repository as ADRs, not in a private tracker](0036-adrs-instead-of-tracker-references.md) | Accepted |
| 0037 | [CI publishes an attested image; the server pulls it by an owner-signed digest](0037-signed-image-published-from-ci-pulled-by-the-server.md) | Partially superseded by [0038](0038-forgejo-workflows-with-kaniko.md) |
| 0038 | [Forgejo workflows: unprivileged image build, one image built once, delivery by drop-off](0038-forgejo-workflows-with-kaniko.md) | Accepted |
