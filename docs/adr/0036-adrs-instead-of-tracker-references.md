# 36. Decisions live in the repository as ADRs, not in a private tracker

## Status

Accepted

## Context

README text and a few comments cited codes from a private tracker that outside readers cannot open, so the repository did not explain itself.

## Decision

Record decisions as ADRs in `docs/adr/NNNN-title.md`, in English, with the sections Status, Context, Decision, Alternatives considered and Consequences (Michael Nygard's format). No tracker code appears in code, README, Swagger text or `CLAUDE.md`; cross-references use ADR file names. The tracker config file is not versioned; it is ignored locally through `.git/info/exclude`. `CLAUDE.md` stays versioned as shared project instructions for the AI assistant used openly in this project; only the line pointing at the tracker was replaced. Git history was rewritten once, before publishing, to remove tracker references and the personal email address; commit dates, merge structure and AI co-author trailers were kept.

## Alternatives considered

- Keep tracker codes in the README: unreadable to reviewers.
- Remove `CLAUDE.md` from the repository: hides the AI usage and loses shared instructions.
- Leave history untouched: does not break existing clones, but old commits would keep the tracker references and the personal email address.
- One `DECISIONS.md` file: harder to link, supersede and review individually.

## Consequences

The repository is self-explanatory, at the price of some duplication with the tracker. The rewrite changed every commit hash, so clones and hash links made before publishing no longer match.
