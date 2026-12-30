# GearFlow API

Stack: Node 26 (npm >= 11.10), NestJS, TypeScript (strict), Zod env validation, Vitest, ESLint (flat) + Prettier, Docker.

B2B equipment-rental REST API (NestJS + TypeScript + PostgreSQL 16 + Prisma) with PostgreSQL-enforced
anti double-booking. Portfolio demo. Scope and design decisions are documented in `docs/adr/` and the README.

## Conventions (mandatory)
- Everything in English: identifiers, files, routes, columns, code comments, README, Swagger text, error messages.
- Comments explain *why* only.
- TypeScript `strict: true`; no explicit `any` in `src/` or `test/` (`@typescript-eslint/no-explicit-any: error`).
- Domain modules in `src/modules/<domain>/`; cross-cutting code in `src/common/` (guards, decorators, filters, interceptors).
- Global prefix `api` + URI versioning (default v1): routes live at `/api/v1`; Swagger at `/api/docs`; health at `/api/v1/health`.
- Global `ValidationPipe` with `whitelist`, `forbidNonWhitelisted`, `transform`.
- Env vars validated at startup; the app must fail naming the missing variable.
- Env access goes through `AppConfigService` (typed); never read `process.env` outside `src/config/`.
- Prettier + ESLint; `npm run format` before committing. Imperative commit subjects.

## Commands
- Install: `npm ci`
- Lint: `npm run lint`
- Build: `npm run build`
- Unit tests: `npm test` (subset: `npm test -- <path-or-pattern>`)
- Prisma: `npx prisma migrate deploy` (apply), `npx prisma migrate dev --name <x>` (new migration, dev DB only), `npx prisma generate` (runs on `npm ci`; client output `src/generated/prisma`, git-ignored).
  Custom SQL (CHECKs, `no_overlapping_active_unit_bookings` EXCLUDE) lives in `prisma/migrations/*_constraints`; Prisma cannot model it, so never drop it when regenerating.
- E2E tests: `npm run test:e2e` (needs the test DB: `docker compose -f docker-compose.test.yml up -d`, Postgres on port 5433; `TEST_DATABASE_URL` overrides; migrations are applied automatically by the Vitest globalSetup; Vitest handles ESM natively, which NestJS 12 requires, and `unplugin-swc` emits the decorator metadata Nest DI needs)
- Swagger plugin metadata: `npm run swagger:metadata` writes the git-ignored `src/metadata.ts` (loaded by `src/swagger.ts`); the `pre*` scripts of `lint`, `build`, `test`, `test:e2e` and `start:dev` run it, so never edit or commit it. DTOs rely on the plugin: describe fields with JSDoc and keep `@ApiProperty` only for what types cannot express (examples, formats, enums, non-exported classes).
- **Check command (full):** `npm run lint && npm run build && npm test && npm run test:e2e`
- Pre-push: the full check command above (CI runs the same on Forgejo Actions).

## Ticket worktrees
Each ticket worktree needs its own `npm ci`, its own `.env` (copy `.env.example`), and a separate test database
name or port so parallel tickets don't clash (e.g. set `DATABASE_URL` to a ticket-specific database name).

## Git workflow
- `main`: released only. `dev`: integration. `epic/<slug>`: epic branch. `ticket/<slug>`: ticket branches.
- Pull requests are on **Forgejo** (`origin`), base `dev`. CI: Forgejo Actions `.forgejo/workflows/ci.yml`.
- GitHub (`github`) is strictly a mirror that Forgejo overwrites (runs `.github/workflows/ci.yml` checks only; no image publishing): never push or merge there.
