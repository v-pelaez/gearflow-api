# 8. Global ValidationPipe with whitelist, forbidNonWhitelisted and transform

## Status

Accepted

## Context

Request bodies and queries must be validated consistently, protected from mass assignment, and documented in OpenAPI from the same source.

## Decision

Install `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` globally in `src/app.setup.ts`. DTOs use class-validator. `whitelist` strips undecorated properties (a client cannot set `role` or `status`), `forbidNonWhitelisted` answers 400 listing unknown properties so typos surface, and `transform` converts query strings and dates into typed values and applies defaults.

## Alternatives considered

- `whitelist` alone: silently drops fields, hiding client bugs.
- Manual validation in services: repetitive and inconsistent.
- Zod pipes (nestjs-zod): not understood out of the box by the Swagger integration.

## Consequences

One DTO class validates and documents. Clients sending extra fields get a 400 rather than a silent ignore.
