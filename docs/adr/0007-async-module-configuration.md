# 7. Config-dependent modules use forRootAsync with a factory

## Status

Accepted

## Context

The logger needs `LOG_LEVEL` and `NODE_ENV`, which are only trustworthy after the environment was validated.

## Decision

Register such modules with `forRootAsync({ inject: [AppConfigService], useFactory })`. Nest runs the factory while building the container. Modules whose settings are code constants (`ThrottlerModule.forRoot`) or per-call (`JwtModule.register({})`, secrets passed on each sign or verify) stay static.

## Alternatives considered

- `forRoot({...})` reading `process.env`: evaluated at import time, unvalidated, and it breaks the rule from [0006](0006-zod-validated-config.md).
- Hard-coded values.

## Consequences

Configuration flows through one typed service. The factory style is slightly more verbose than a plain object.
