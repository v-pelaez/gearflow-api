# 14. Login verifies a dummy hash and returns a generic error

## Status

Accepted

## Context

If an unknown email answers in about 1 ms while a known one takes tens of milliseconds of Argon2 work, timing reveals which emails are registered.

## Decision

When the user does not exist, `AuthService.login()` verifies the password against a dummy Argon2 hash (computed once, lazily, as a stored promise) so the work is similar. The message is always `Invalid credentials`, including for the `WEB_CHANNEL` system user, which cannot log in. The login route is also limited to 5 attempts per minute per IP.

## Alternatives considered

- Return early for unknown users: leaks via timing.
- Different messages for unknown email and wrong password: leaks directly.
- Random artificial delay: adds noise but does not remove the average difference.

## Consequences

The large timing gap disappears. It is not perfectly constant time (the database query varies), so the rate limit complements it.
