# 37. CI publishes an attested image; the server pulls it by an owner-signed digest

## Status

Partially superseded by [0038](0038-forgejo-workflows-with-kaniko.md)

## Context

The demo runs on a server I control. Deploying by pushing to it from CI would need server credentials (an SSH key or a webhook token) stored in GitHub, so anyone who can change a workflow or merge to `main` could run code on the server. A merge alone should not change what runs there.

Later revised by [0038](0038-forgejo-workflows-with-kaniko.md): once Forgejo's build, registry publishing and drop-off delivery pipeline had completed two production deployments, the GitHub GHCR publishing and attestation workflow was retired. GitHub is now strictly a mirror running CI checks only; the signed-digest deployment model, `GIT_COMMIT` health field and image contents check below remain in effect.

## Decision

- GitHub GHCR publishing and attestation (retired): originally, a GitHub `Publish image` workflow ran after `CI` completed successfully for a push to `main` (trigger `workflow_run`, not `push`), built the commit CI validated and pushed `ghcr.io/v-pelaez/gearflow-api:sha-<full commit sha>` (no `latest` tag, single manifest with BuildKit provenance turned off, serialized in one concurrency group, and attested with `actions/attest-build-provenance` using the scoped `GITHUB_TOKEN`, with the GHCR package made public once after the first push). That workflow has been removed: GitHub is strictly a mirror running `.github/workflows/ci.yml` only and no longer publishes or attests container images. Image publishing and delivery now run solely on Forgejo ([0038](0038-forgejo-workflows-with-kaniko.md)). Existing images previously pushed to GHCR are left in place.
- This repository holds no deploy step, no SSH and no server secret. Deployment remains driven by an owner-signed tag that names an image digest (`image=<registry>/<owner>/<repo>@sha256:<digest>`), and the server only runs a digest named by such a tag (delivered via Forgejo in [0038](0038-forgejo-workflows-with-kaniko.md)). Compromising the repository can therefore produce a bad image but cannot make the server run it. The server side lives outside this repository.
- A successful `GET /api/v1/health` (200) returns `commit`, the Git commit the image was built from (Docker build argument `GIT_COMMIT`, environment variable `GIT_COMMIT`, `unknown` when unset). The owner can compare it with the signed tag to see what is really running. The 503 sent when the database is down uses the API's standard error envelope, which the global exception filter builds for every error, so it carries no `commit`. `/health/live`, used by the image `HEALTHCHECK`, is unchanged and stays free of I/O.
- No secrets in the image. The Dockerfile copies explicit paths only and takes no secret build arguments (the commit is public). `.dockerignore` additionally excludes `.env*` and `.git` at any depth, `.github`, `.forgejo` and local tooling folders. `scripts/check-image-contents.sh` inspects the built image (via `docker export` or `--from-oci-layout`), lists `/app` outside `node_modules` in the job log and fails on any `.env*` file or `.git` entry under `/app`, ignoring `/app/node_modules` because dependencies legitimately ship files such as `.gitignore` or `.env.example`. It also fails if anything under `/app`, `node_modules` included, is writable by any user. Both `.github/workflows/ci.yml` and `.forgejo/workflows/ci.yml` run it on pull requests and pushes, and Forgejo's `publish-image.yml` repeats it on the OCI layout before anything is pushed.

## Alternatives considered

- Deploy over SSH from CI: needs a long-lived server secret in GitHub and makes every merge a deployment.
- Trigger on `push` to `main` with a `needs` on CI: not possible across workflows; duplicating the CI steps in the publish workflow would let the two drift.
- A `latest` tag that the server follows: the server could not tell which commit it runs, and a bad push would be deployed automatically.
- Only the CI contents check, not the check before pushing: a push-time check costs one extra cached build step and covers the case where the publish workflow differs from CI.

## Consequences

Releasing still needs one manual, deliberate step by the owner (signing the tag), which is the point. GitHub GHCR publishing and build provenance attestation are retired in favour of Forgejo ([0038](0038-forgejo-workflows-with-kaniko.md)); existing GHCR images stay in place untouched, while GitHub acts strictly as a mirror running `CI` (`.github/workflows/ci.yml`) only.
