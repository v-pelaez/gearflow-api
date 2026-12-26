# 32. The playground is one static page at /demo

## Status

Accepted

## Context

Evaluators benefit from a place to try the main flows without installing a client, but a front-end project would dwarf the API.

## Decision

Serve plain HTML, CSS and JS from `public/demo`, with no framework or build step, registered only when `DEMO_MODE=true`. It sits behind Helmet and inherits the strict CSP ([0016](0016-helmet-with-scalar-csp-nonce.md)). To measure the public site, production adds the self-hosted, cookieless Umami script when `UMAMI_WEBSITE_ID` is set, and widens `script-src` and `connect-src` for that page only; without it the page and its policy are unchanged. Only the page and its known assets are served, so no spelling of a URL can return the page without that treatment. It uses its own fixtures, never those of the guided `requests.http` flow.

## Alternatives considered

- A separate SPA project: far more to build and host.
- Relying only on the API reference: harder to show the end-to-end story.

## Consequences

Tiny, auditable and cheap to maintain, though limited in UI polish.
