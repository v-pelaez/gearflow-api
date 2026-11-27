# 11. Stateless access JWT and a separately signed, rotated refresh JWT

## Status

Accepted

## Context

The API needs cheap per-request authentication and a way to keep sessions alive without long-lived access tokens.

## Decision

The access token is an HS256 JWT valid for 15 minutes with payload `sub` (user id), `role` and `sid` (session id); the guard checks only signature and expiry. The refresh token is a JWT signed with a different secret (`JWT_REFRESH_SECRET`, 7 days), stored hashed with Argon2 (see [0012](0012-refresh-tokens-table-one-session-per-row.md)). `POST /auth/refresh` revokes the used token and issues a new pair, and reuse is rejected. Logout revokes only the current session.

## Alternatives considered

- Opaque database sessions with a cookie: immediate revocation but a query per request.
- A single secret for both tokens: an access token could pass as a refresh token.
- Checking every access token against the database: defeats statelessness.
- RS256 key pair: useful when other services verify without signing; here one service does both.
- Refresh tokens without rotation.

## Consequences

No database hit per request. Accepted cost: after logout an access token stays valid until it expires (up to 15 minutes), which the short lifetime limits. Rotating a JWT secret invalidates all sessions.
