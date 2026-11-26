# 18. CORS with an exact origin list and mandatory anchored patterns

## Status

Accepted

## Context

Browsers block cross-origin JavaScript calls unless the API allows the origin. Preview deployments (`https://pr-123.app.example.com`) make an exact list impractical, but loose regexes are a classic flaw. CORS only concerns browsers and is not authentication.

## Decision

`CORS_ORIGIN` is a comma-separated allow-list. An entry written `/.../` is a regular expression and must start with `^` and end with `$`, otherwise the app refuses to start. Entries are passed to Nest's native `enableCors` as `(string | RegExp)[]`. Never `*` with credentials.

## Alternatives considered

- Exact list only: does not cover preview subdomains.
- Free regex without anchoring checks: `/example\.com/` also matches `https://example.com.attacker.io`.
- A custom origin function.
- Allow any origin.

## Consequences

Safe defaults and a mistake that cannot reach production silently. Writing patterns needs slightly more care.
