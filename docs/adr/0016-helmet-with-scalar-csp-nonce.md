# 16. Helmet with the default CSP and a per-request nonce for the API reference page only

## Status

Accepted

## Context

The API serves two HTML pages, `/api/docs` and the `/demo` playground, and security headers are cheap hygiene anyway.

## Decision

Enable Helmet app-wide (CSP, HSTS, `nosniff`, frame protection, no `X-Powered-By`). Scalar starts with an inline script, so instead of relaxing the policy, its bundle is served by the API itself and only `/api/docs` receives a random nonce authorising that script (`src/swagger.ts`). `/demo` is registered after Helmet so it inherits the strict policy, with one opt-in exception: in production, when `UMAMI_WEBSITE_ID` is set, the page also allows `https://stats.vpelaez.com` (self-hosted, cookieless Umami analytics) in `script-src` and `connect-src`.

## Alternatives considered

- No headers for a JSON API: leaves the HTML pages exposed.
- Headers in a reverse proxy: not present in local or Compose setups.
- `unsafe-inline` or a CDN allowance for Scalar: weakens the CSP.

## Consequences

Strict CSP everywhere with two narrow, audited exceptions. Related: [0017](0017-scalar-instead-of-swagger-ui.md).
