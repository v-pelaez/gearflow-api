# 15. Remove Passport and dotenv in favour of built-in alternatives

## Status

Accepted

## Context

With a single JWT bearer strategy, Passport added four packages and a mixin indirection. `dotenv` was only needed by the Prisma config and seed because the Prisma 7 CLI no longer loads `.env`.

## Decision

`JwtAuthGuard` extracts the bearer token and calls `jwtService.verifyAsync(token, { secret })` itself, handling `@Public()`. `dotenv` is replaced by Node's `process.loadEnvFile()` in `prisma.config.ts` and `prisma/seed.ts`, tolerating a missing file so CI and production can rely on real environment variables. This updates [0010](0010-global-guards-and-auth-decorators.md) and [0006](0006-zod-validated-config.md).

## Alternatives considered

- Keep Passport as the best-known pattern: more layers than one strategy justifies.
- Keep dotenv.
- `node --env-file` in npm scripts.

## Consequences

The auth flow reads in about thirty lines and there are fewer dependencies and less supply-chain surface. If OAuth is ever added, Passport can return.
