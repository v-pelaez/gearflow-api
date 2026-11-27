# 10. Secure-by-default authentication with global guards and metadata decorators

## Status

Accepted

## Context

Every route should be protected unless explicitly opened, and authorisation rules should sit next to the handlers they protect.

## Decision

`app.module.ts` registers three `APP_GUARD`s in order: throttler, JWT authentication, roles. `@Public()` and `@Roles(...)` are metadata read through `Reflector`. `@CurrentUser()` is a parameter decorator that only reads `req.user` and injects a typed `AuthUser { id, role, sessionId }`. Guards, not middleware, because middleware runs before Nest resolves the handler and cannot see the metadata. Throttling goes first so floods are rejected before any signature check, then authenticate, then authorise. Later revised by [0015](0015-remove-passport-and-dotenv.md) (no Passport) and [0021](0021-two-layer-rate-limiting.md) (rate limiting layers).

## Alternatives considered

- Express middleware validating the JWT: cannot read `@Public()` or `@Roles()`.
- `@Req()` in every controller: couples handlers to Express.
- Opt-in auth per controller: a forgotten decorator leaves a route open.
- Passport LocalStrategy for login: login needs custom logic (see [0014](0014-login-dummy-hash-against-user-enumeration.md)).

## Consequences

New routes are protected without effort and public ones are explicit. The decorator does not authenticate; security lives in the global guard.
