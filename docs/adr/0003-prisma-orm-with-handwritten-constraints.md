# 3. Prisma 7 as ORM, with unmodellable constraints in hand-written SQL

## Status

Accepted

## Context

The project needs strong typing end to end and readable migrations, while relying on PostgreSQL features (EXCLUDE, CHECK) that ORMs rarely model.

## Decision

Use Prisma 7 with the `@prisma/adapter-pg` driver adapter. `prisma/schema.prisma` is the source of truth and generates SQL migrations and a typed client in `src/generated/prisma`. Constraints Prisma cannot express live in the `_constraints` migration as plain SQL. `src/common/filters/postgres-error.ts` maps both Prisma codes (P2002, P2025) and PostgreSQL SQLSTATEs (23P01, 23505, 23514) to 409, 404 or 400.

## Alternatives considered

- TypeORM: decorated entities and weaker result typing (easy to return fields that were not loaded).
- Drizzle: closer to SQL and lighter, the serious alternative today.
- MikroORM, Knex or raw `pg`: more manual typing and mapping.

## Consequences

Precise result types and plain-SQL migrations. Hand-written SQL must be protected when regenerating migrations, and error mapping has to understand two error vocabularies.
