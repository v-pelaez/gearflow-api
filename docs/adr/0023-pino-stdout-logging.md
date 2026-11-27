# 23. Technical logs to stdout with pino; only business audit in the database

## Status

Accepted

## Context

Operations need request logs, while the business needs a queryable history of important actions.

## Decision

`nestjs-pino` writes to stdout: JSON in production, `pino-pretty` in development, level from `LOG_LEVEL`. Each line carries `X-Request-Id` (reused if valid, generated otherwise). Authorization, cookies, `X-Api-Key`, `X-Demo-Reset-Token`, passwords and refresh tokens are redacted. Business events go to the `audit_logs` table ([0022](0022-audit-written-by-services-in-transaction.md)), queryable by admins at `GET /audit-logs`.

## Alternatives considered

- A technical-log table in PostgreSQL: high volume on the database serving the app, and logs vanish when the database is down.
- Log files inside the container.
- Nest default logger: no JSON or redaction.
- winston: slower than pino.

## Consequences

Follows twelve-factor practice: the platform collects and retains logs. The module is configured through [0007](0007-async-module-configuration.md). Request logs are not queryable through the API.
