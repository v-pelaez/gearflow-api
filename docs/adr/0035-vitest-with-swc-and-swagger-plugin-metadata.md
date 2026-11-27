# 35. Vitest with unplugin-swc, and the Swagger plugin through generated metadata

## Status

Accepted

## Context

Supersedes [0034](0034-jest-with-real-postgres.md). NestJS 12 is ESM-only; Jest needed `--experimental-vm-modules`, a recent Node and code workarounds. Separately, the `@nestjs/swagger` CLI plugin removes many repeated decorators but, as a `tsc` transformer, only acts during `nest build`, so tests would see a different OpenAPI document.

## Decision

Run tests with Vitest, which handles ESM natively and is faster. Its esbuild transform does not emit decorator metadata that Nest DI needs, so `unplugin-swc` compiles the code (the recipe from the NestJS docs). E2E tests keep running against real PostgreSQL, serially, with the same global setup. For Swagger, `PluginMetadataGenerator` produces a `metadata.ts` that the app loads with `SwaggerModule.loadPluginMetadata()`, so build, tests and production share one document. Composite decorators (`applyDecorators`) cover repeated responses (401, 403, pagination).

## Alternatives considered

- Stay on Jest with `--experimental-vm-modules`.
- Native `node:test`.
- The plugin only in `nest build`: documents differ between environments.
- Composite decorators only, no plugin.

## Consequences

Simpler ESM story and faster feedback; one more build step to generate metadata. Vitest comes first, the plugin after. See also [0004](0004-strict-typescript-and-commonjs-output.md).
