# 13. Argon2id for passwords and refresh-token hashes

## Status

Accepted

## Context

Passwords and long refresh JWTs must be stored so that a database leak is hard to exploit.

## Decision

Use the `argon2` package (argon2id). It is memory-hard, so GPU or ASIC attacks need RAM as well as CPU, and the hash embeds algorithm, parameters and salt, so costs can be raised later. It also has no 72-byte input limit, which matters because long refresh JWTs are hashed too.

## Alternatives considered

- bcrypt: CPU-only and truncates input at 72 bytes.
- scrypt from `node:crypto`: memory-hard without a native dependency but less ergonomic.
- PBKDF2: FIPS-accepted but not memory-hard.

## Consequences

Strong default recommended by OWASP. It is a native module, so prebuilt binaries per platform matter (Alpine uses musl; check on Node upgrades). Each login uses memory, which the 5 per minute login limit keeps harmless at this scale.
