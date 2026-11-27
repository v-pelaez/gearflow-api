# 12. Refresh tokens in their own table, one session per row

## Status

Accepted

## Context

The demo accounts are shared by several evaluators at once. A single `User.refreshTokenHash` would be overwritten by each login and log the others out on their next refresh.

## Decision

A `refresh_tokens` table stores `id`, `userId`, `tokenHash` (Argon2), `expiresAt` and `revokedAt`. Each login creates a row, refresh rotates it, and logout revokes only the current session (see [0011](0011-stateless-access-jwt-and-rotated-refresh-token.md)).

## Alternatives considered

- One hash column per user: simpler but breaks concurrent sessions.

## Consequences

Concurrent sessions, per-session revocation and rotation, at the price of one extra table and a cleanup of expired rows.
