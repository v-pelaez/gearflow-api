# 34. Jest with unit tests beside the code and e2e tests against real PostgreSQL

## Status

Superseded by [0035](0035-vitest-with-swc-and-swagger-plugin-metadata.md)

## Context

The main guarantees (anti double-booking, CHECK constraints, unique idempotency keys) live in the database, so tests have to exercise a real one.

## Decision

Unit `*.spec.ts` files sit next to the code and cover pure logic (ranges, transitions, allocation, error mapping). E2E `test/*.e2e-spec.ts` use supertest against real PostgreSQL in Docker on port 5433, with migrations applied by a `globalSetup`, run serially, and built with the same `configureApp()` as production. Jest was the default of the Nest ecosystem and ts-jest respects `emitDecoratorMetadata`, which Nest dependency injection needs.

## Alternatives considered

- Vitest with `unplugin-swc`: evaluated as a future migration.
- Native `node:test`.
- E2E with a mocked database or SQLite: would not test the constraints.

## Consequences

Real guarantees are tested. With ESM-only NestJS 12, Jest needs `--experimental-vm-modules` and a recent Node. Replaced by [0035](0035-vitest-with-swc-and-swagger-plugin-metadata.md).
