# 4. Strict TypeScript with CommonJS output loading ESM-only NestJS

## Status

Accepted

## Context

NestJS 12 ships as ESM-only, while the project wants the strictest compiler settings and a simple build.

## Decision

Compile with `strict: true` plus `noUncheckedIndexedAccess` (not part of `strict`; it makes `arr[0]` possibly `undefined`). Emit CommonJS (`module: nodenext` and no `"type": "module"`) and let Node load the ESM-only framework through `require(esm)`. Redundant flags already implied by `strict` are not repeated in `tsconfig.json`.

## Alternatives considered

- Full ESM project: larger migration of imports and tooling for little gain.
- Stay on NestJS 11 (CommonJS): avoids the problem but falls behind.

## Consequences

`require(esm)` needs a recent Node, which is why the toolchain is pinned in [0005](0005-node-lts-and-npm-release-cooldown.md). Under Jest it required `--experimental-vm-modules` and some workarounds, one reason for [0035](0035-vitest-with-swc-and-swagger-plugin-metadata.md). The compile target was ES2022 and later raised to ES2024 along with the Node upgrade.
