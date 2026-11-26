# 19. TRUST_PROXY accepts false, a hop count or a subnet list; true is rejected

## Status

Accepted

## Context

Behind a reverse proxy the TCP peer is the proxy and the real client address travels in `X-Forwarded-For`. With `trust proxy` off, all clients share one rate-limit bucket. With `true`, Express trusts the leftmost value, which the client controls, so an attacker can dodge limits with a fake address per request.

## Decision

`TRUST_PROXY` accepts `false` (default), a hop count (`1` is typical on a PaaS) or a list of addresses, CIDR subnets or Express presets (`loopback`, `uniquelocal`). `true` is rejected at startup with an explanation. The README documents the value per platform.

## Alternatives considered

- Keep a boolean: either blocks everyone or can be forged.
- Accept `true` with a warning: dangerous by default.
- Read a provider-specific header such as `CF-Connecting-IP`: ties the app to one provider.

## Consequences

Dangerous values cannot be set by accident. Operators must know their proxy topology. Rate limiting depends on this being right ([0021](0021-two-layer-rate-limiting.md)).
