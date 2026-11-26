# 31. No in-process cron jobs

## Status

Accepted

## Context

Recurring work exists (demo reset, expiry of idempotency keys), but free-tier instances sleep when idle, so a timer inside the process does not run reliably.

## Decision

Do not use `@nestjs/schedule`. The demo reset runs on startup or on demand ([0030](0030-demo-reset-on-startup.md)), and expired idempotency keys are removed lazily on the next insert ([0025](0025-idempotency-interceptor.md)).

## Alternatives considered

- `@nestjs/schedule` every 12 hours: silently skipped on sleeping instances.
- Only an external scheduler: still available as an optional trigger.

## Consequences

Fewer moving parts and no dependence on uptime. Cleanup is eventual rather than exact.
