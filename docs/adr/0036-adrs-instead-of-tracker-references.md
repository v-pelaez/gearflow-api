# 36. Decisions live in the repository as ADRs, not in a private tracker

## Status

Accepted

## Context

README text and a few comments cited codes from a private tracker that outside readers cannot open, so the repository did not explain itself.

## Decision

Record decisions as ADRs in `docs/adr/NNNN-title.md`, in English, with the sections Status, Context, Decision, Alternatives considered and Consequences (Michael Nygard's format). No tracker code appears in code, README, Swagger text or `CLAUDE.md`; cross-references use ADR file names. The tracker config file is git-ignored and untracked. `CLAUDE.md` stays versioned as shared project instructions for the AI assistant used openly in this project; only the line pointing at the tracker was replaced. Git history is not rewritten.

## Alternatives considered

- Keep tracker codes in the README: unreadable to reviewers.
- Remove `CLAUDE.md` from the repository: hides the AI usage and loses shared instructions.
- Rewrite history to remove codes: destructive and breaks clones.
- One `DECISIONS.md` file: harder to link, supersede and review individually.

## Consequences

The repository is self-explanatory, at the price of some duplication with the tracker. Old commit subjects keep their codes.
