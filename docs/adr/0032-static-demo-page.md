# 32. The playground is one static page at /demo

## Status

Accepted

## Context

Evaluators benefit from a place to try the main flows without installing a client, but a front-end project would dwarf the API.

## Decision

Serve plain HTML, CSS and JS from `public/demo`, with no framework or build step, registered only when `DEMO_MODE=true`. It sits behind Helmet and inherits the strict CSP ([0016](0016-helmet-with-scalar-csp-nonce.md)). It uses its own fixtures, never those of the guided `requests.http` flow.

## Alternatives considered

- A separate SPA project: far more to build and host.
- Relying only on the API reference: harder to show the end-to-end story.

## Consequences

Tiny, auditable and cheap to maintain, though limited in UI polish.
