# 6. Environment validated with Zod and read only through AppConfigService

## Status

Accepted

## Context

Missing or malformed environment variables should stop the app at startup with a clear message, and the rest of the code should get typed values.

## Decision

A Zod schema in `src/config/env.validation.ts` is run by `ConfigModule` at startup; an invalid variable aborts boot and the error names it. `AppConfigService.get(...)` returns typed values (`Env` is inferred from the schema). `process.env` is read only inside `src/config/` (the one exception, `isDemoModeEnabled()`, runs before the container exists). Empty values count as absent, booleans accept only `true/false/1/0`, and cross-field rules use `refine` (for example a reset token is required when demo mode is on). `.env` is for local development only; deployed environments inject variables, and secrets must be at least 32 characters.

## Alternatives considered

- Joi (Nest's example): no type inference.
- class-validator for env: awkward for cross-field rules.
- envalid, or reading `process.env` directly: untyped and scattered.
- A secrets-manager SDK at boot: unnecessary coupling for the app.

## Consequences

One schema gives validation, coercion and types. The project now has two validation libraries (Zod for env, class-validator for DTOs, see [0008](0008-global-validation-pipe.md)). Loading `.env` without `dotenv` is covered in [0015](0015-remove-passport-and-dotenv.md).
