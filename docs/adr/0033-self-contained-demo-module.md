# 33. Demo module is self-contained: register() and its own static page

## Status

Accepted

## Context

Demo features should not leak into the production application, and removing them should be a one-line change.

## Decision

A `DemoModule.register()` method decides whether demo features exist, returning the full module only when demo mode is on and an empty one otherwise, so `AppModule` imports it unconditionally (the one early read of the environment, see [0006](0006-zod-validated-config.md)). The module owns its controller, reset logic and static page ([0032](0032-static-demo-page.md)) so nothing outside it depends on demo code.

## Alternatives considered

- Demo code spread across the app with runtime flags: harder to remove or review.
- A separate demo repository: duplicates the setup.

## Consequences

Demo code is isolated and removable. The registration needs a small early environment check.
