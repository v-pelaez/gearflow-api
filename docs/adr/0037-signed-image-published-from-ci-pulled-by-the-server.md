# 37. CI publishes an attested image; the server pulls it by an owner-signed digest

## Status

Accepted

## Context

The demo runs on a server I control. Deploying by pushing to it from CI would need server credentials (an SSH key or a webhook token) stored in GitHub, so anyone who can change a workflow or merge to `main` could run code on the server. A merge alone should not change what runs there.

## Decision

- CI only produces and attests the image. The `Publish image` workflow runs after the `CI` workflow completed successfully for a push to `main` (trigger `workflow_run`, not `push`, because a `push` trigger starts in parallel with CI and could publish a commit whose tests fail). It builds the commit CI validated, not the tip of `main`, and pushes `ghcr.io/v-pelaez/gearflow-api:sha-<full commit sha>`. There is no `latest` tag. Publishes are serialized in one concurrency group and never cancelled midway.
- A build provenance attestation (`actions/attest-build-provenance`, stored in the registry next to the image) records which repository, workflow and commit produced the digest. The pushed artifact is a single manifest (BuildKit's own provenance is turned off) so the attestation names exactly one digest.
- This repository holds no deploy step, no SSH, no server secret. The workflow only uses the automatic `GITHUB_TOKEN`, scoped by job permissions (`packages: write`, `id-token: write`, `attestations: write`, `contents: read`), to log in to the registry and sign.
- Deployment is the server pulling: the owner signs a tag that names an image digest, and the server only runs a digest named by such a tag (and can verify the attestation). Compromising the repository can therefore produce a bad image but cannot make the server run it. The server side lives outside this repository.
- A successful `GET /api/v1/health` (200) returns `commit`, the Git commit the image was built from (Docker build argument `GIT_COMMIT`, environment variable `GIT_COMMIT`, `unknown` when unset). The owner can compare it with the signed tag to see what is really running. The 503 sent when the database is down uses the API's standard error envelope, which the global exception filter builds for every error, so it carries no `commit`. `/health/live`, used by the image `HEALTHCHECK`, is unchanged and stays free of I/O.
- No secrets in the image. The Dockerfile copies explicit paths only and takes no secret build arguments (the commit is public). `.dockerignore` additionally excludes `.env*` and `.git` at any depth, `.github` and local tooling folders. `scripts/check-image-contents.sh` exports the built image's filesystem, lists it in the job log and fails on any `.env*` file or `.git` entry under `/app`, ignoring `/app/node_modules` because dependencies legitimately ship files such as `.gitignore` or `.env.example`. It also fails if anything under `/app`, `node_modules` included, is writable by any user. CI runs it on every pull request and push, and the publish workflow runs it on the freshly built image before anything is pushed.
- GitHub creates a package private on its first push. After the first publish the owner must make the `gearflow-api` package public in its settings so the server can pull it without credentials.

## Alternatives considered

- Deploy over SSH from CI: needs a long-lived server secret in GitHub and makes every merge a deployment.
- Trigger on `push` to `main` with a `needs` on CI: not possible across workflows; duplicating the CI steps in the publish workflow would let the two drift.
- A `latest` tag that the server follows: the server could not tell which commit it runs, and a bad push would be deployed automatically.
- Only the CI contents check, not the check before pushing: a push-time check costs one extra cached build step and covers the case where the publish workflow differs from CI.

## Consequences

Releasing needs one manual, deliberate step by the owner (signing the tag), which is the point. The publish workflow can only be re-run for a commit whose CI run succeeded. If two publishes queue up, GitHub keeps only the newest pending run, so an intermediate commit's image may never be published; re-running that CI run republishes it.
