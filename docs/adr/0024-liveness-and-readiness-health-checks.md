# 24. Separate liveness and readiness health checks

## Status

Accepted

## Context

A health check that touches the database makes an orchestrator restart the API when Postgres is down, which does not help and causes restart loops.

## Decision

Add a public `GET /api/v1/health/live` that answers 200 without touching the database, used by the image `HEALTHCHECK` (via `node -e "fetch(...)"`, because the Alpine image may lack curl). `GET /api/v1/health` keeps the database ping and acts as readiness. Compose uses `restart: unless-stopped` and a healthcheck. Compose does not restart unhealthy containers, only exited ones; orchestrators such as Swarm, Kubernetes or Render do react to health.

## Alternatives considered

- One `/health` with a database check as liveness: restart loops.
- Changing `/health` to liveness: breaks existing consumers.
- Installing curl or wget in the image.
- An autoheal container for Compose.

## Consequences

The distinction is documented in the README. Existing users of `/health` are unaffected.
