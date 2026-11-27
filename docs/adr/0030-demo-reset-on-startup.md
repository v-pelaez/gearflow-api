# 30. Demo data reset on startup or by an external trigger

## Status

Accepted

## Context

Evaluators share the demo and may leave it in a mess. Free-tier hosts put idle instances to sleep.

## Decision

With `DEMO_MODE=true`, at startup the app checks the last-reset mark and, if it is older than 12 hours or data is missing, resets and seeds deterministic data. `POST /api/v1/demo/reset` with the `X-Demo-Reset-Token` header re-seeds on demand, for example from a free external scheduler. `docker compose up` is enough for a technical evaluator. Behind a proxy the throttler needs a correct `TRUST_PROXY` ([0019](0019-trust-proxy-validation.md)). Why not a timer: [0031](0031-no-in-process-cron.md).

## Alternatives considered

- Only an external trigger: a fresh clone would start unseeded.
- An in-process cron: unreliable on sleeping instances.

## Consequences

Works on sleeping hosts and locally. The first request after a long sleep pays the seed time.
