# 5. Node on Active LTS everywhere and an npm release cooldown

## Status

Accepted

## Context

CI ran Node 24 (needed to load ESM-only NestJS) while the Dockerfile and `engines` said Node 22, so production ran a version CI never tested. Separately, supply-chain attacks often publish a malicious version that is pulled within days.

## Decision

Use Node 26 (Active LTS) in the Dockerfile (both stages), CI, `engines`, `.nvmrc` and `@types/node`, and raise the TypeScript target and lib to ES2024. Set `min-release-age=7` in `.npmrc` so npm will not resolve versions younger than seven days. `npm ci` is unaffected because the lockfile already pins versions.

## Alternatives considered

- Stay on Node 22: end of life in April 2027 and npm 10 lacks the cooldown option.
- Node 24: already in maintenance.
- Switch to pnpm for its `minimumReleaseAge`: a tooling change for one feature.

## Consequences

What CI tests is what ships. The cooldown shrinks the window for poisoned releases. Risk: the native `argon2` module needs a prebuilt Alpine (musl) binary for the chosen Node version, so it must be checked when upgrading.
