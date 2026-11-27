# 9. URI versioning through enableVersioning with default version 1

## Status

Accepted

## Context

A global prefix of `api/v1` would force changing every route (or running a second app) to introduce v2.

## Decision

Set the global prefix to `api` and call `enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })`. Controllers inherit v1; a breaking change is a new `@Controller({ path, version: '2' })` coexisting with v1. Public URLs stay `/api/v1/...`. `/demo` and `/api/docs` are outside versioning.

## Alternatives considered

- Keep `setGlobalPrefix('api/v1')`: blocks coexisting versions.
- Write `v1/` in every controller path: error-prone.
- Header or media-type versioning: less visible and harder to cache or test in a browser.
- A separate app per version.

## Consequences

Adding a version is local to the controllers that change. URI versions are visible and cache-friendly, at the cost of version strings in URLs.
