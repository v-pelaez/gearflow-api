# 38. Forgejo workflows: unprivileged image build, one image built once, delivery by drop-off

## Status

Accepted

## Context

The owner runs a self-hosted Forgejo with its own registry and a runner, and originally added these workflows alongside [ADR 0037](0037-signed-image-published-from-ci-pulled-by-the-server.md) so the same commit could be built, checked and delivered without relying on GitHub. After two successful production deployments from Forgejo, the GitHub GHCR image publishing and attestation workflow was retired. Forgejo is now the sole image publishing and delivery path, and GitHub is strictly a mirror running CI checks only.

That runner is deliberately small: label `docker` (`node:22-bookworm`), one job at a time, jobs not privileged, no volumes, no Docker socket, and `network: host`, so `services:` containers cannot be reached by name. In short, an unprivileged runner without Docker. Pushing the write token of the registry to a job that runs `npm` and Docker build steps would also hand it to any code those steps run.

## Decision

- Forgejo reads `.forgejo/workflows` and ignores `.github/workflows` as soon as the first folder exists; GitHub ignores `.forgejo`. On the GitHub mirror, only `.github/workflows/ci.yml` remains (running checks, e2e tests and the local image build/contents check; GHCR publishing and attestation are retired). The two `ci.yml` workflows do not interact and must be kept equivalent by hand; `publish-image.yml` and `deploy.yml` exist only in `.forgejo/workflows`. `.forgejo` is in `.dockerignore` next to `.github`.
- `ci.yml` runs on pushes to `dev`, on pull requests, and as a reusable workflow. Pushes to `main` are checked by calling it from `publish-image.yml`, so a commit is not checked twice. Jobs: `check` (lint, build, unit tests), `e2e` and `image`.
- `e2e` installs PostgreSQL 16 from the official PGDG apt repository inside the job container, because `services:` cannot be reached. The role is a superuser, like the container GitHub CI uses.
- `image` builds with kaniko (the maintained `osscontainertools` fork, pinned by digest) in a container without privileges. It clones the exact commit itself (`git://` context, TLS verified, the automatic token) because the kaniko image has no git or node for `actions/checkout`, builds `linux/amd64` with OCI manifests, does not push, and writes an OCI layout. `scripts/check-image-contents.sh --from-oci-layout` then lists every layer of that layout. Every layer, not the merged filesystem: a file a later layer deletes still ships in the earlier layer's blob.
- For a push to `main` the layout is uploaded as an artifact (1 day, not compressed). `publish` (`needs: ci`, so it cannot start when any CI job failed) downloads it, repeats the contents check, verifies it is one OCI manifest for `linux/amd64` whose `GIT_COMMIT` is the commit, and copies it with `skopeo copy --preserve-digests` to `<REGISTRY_HOST>/<owner>/<repo>:sha-<commit>` (built from `vars.REGISTRY_HOST` and `GITHUB_REPOSITORY`). The published bytes are the ones CI built and checked: there is no second build. Publishing is serialized and never cancelled. The server's signer finds the run by the file name `publish-image.yml`, so the file must keep it.
- The write token (`REGISTRY_PUSH_TOKEN`) exists only in the `publish` job, in the environment of the push step, and is passed to skopeo through stdin and an auth file. That job never runs `npm` or image code. This matters because kaniko does not isolate `RUN` from itself: the `npm ci` of the Dockerfile runs as root in the job container, next to the automatic job token (a different, short-lived token that is not read-only: see Consequences).
- `deploy.yml` delivers a `deploy-gearflow-YYYYMMDD-HHMM` annotated tag: it validates `vars.REGISTRY_HOST`, `vars.VPS_HOST`, `vars.VPS_PORT`, `vars.DROPOFF_USER` and `vars.VPS_HOST_KEY`, only accepts an exact tag name and a message `image=<REGISTRY_HOST>/<owner>/<repo>@sha256:<digest>`, copies that image with `--preserve-digests` into an OCI archive, refuses an archive of 2 GB or more, and uploads archive and then tag bundle to the server's SFTP drop-off, with the server host key pinned from `vars.VPS_HOST_KEY` (one `known_hosts` line, `[<host>]:<port> <key type> <base64 key>`, or `<host> <key type> <base64 key>` when the port is 22: the workflow fails unless that host and port are `vars.VPS_HOST` and `vars.VPS_PORT`, compared without regard to case; a bare `<key type> <base64 key>` is accepted too, and the workflow adds the expected host and port). The server still verifies the signature of the tag; this workflow checks nothing about it.
- No `${{ }}` expression appears inside any `run:`; values go through `env`, because Forgejo pastes an expression into the script text before the shell reads it.

## Alternatives considered

- `docker build` or BuildKit in the job: there is no Docker daemon and no socket for jobs.
- Buildah (root and rootless, vfs storage, chroot isolation) and rootless BuildKit: with the default seccomp profile and capabilities buildah fails with `unshare(CLONE_NEWUSER): Operation not permitted`, and BuildKit with `fork/exec /proc/self/exe: operation not permitted`. Both need a relaxed seccomp profile, which the runner does not offer.
- Original `GoogleContainerTools/kaniko`: archived in June 2025. Chainguard's fork publishes no public images.
- A second build in the publish job: the pushed image would not be the one that was checked, and the build would run next to the write token.
- A `workflow_run` trigger like the former GitHub publish workflow used: the reusable workflow plus `needs` expresses the same rule within one run.

## Consequences

- Forgejo has no build provenance attestation: the image carries none. What protects the server is unchanged (the owner-signed tag names the digest); reviewing the run before signing is part of the routine.
- The runner starts job steps with `umask 000`, and `RUN` inherits the umask of the kaniko process: everything `npm ci` and the build wrote under `/app` came out `0666`/`0777`, so the unprivileged user of the container could rewrite the code it runs. The build step sets `umask 022`, and the contents check fails if anything under `/app`, `node_modules` included, is writable by any user. Files added by `COPY` were not affected.
- kaniko does not isolate `RUN` from the build container, so a malicious dependency could read what is in the build job's environment. That is why that job holds nothing but the automatic token.
- The automatic job token can write to the repository. Forgejo 17.0.3 documents it as read-only only for pull requests from forks; on pushes and same-repository pull requests it can push branches and tags and call the write API. The `permissions:` keyword does not narrow it: on 17.0.3 a test repository got the same read and write results with no `permissions:`, with `contents: read` at workflow or job level, with `permissions: {}`, and in reusable workflows whichever side declared it. The workflows therefore declare none, because a declaration that does nothing would only suggest a protection that is not there. The `image` job hands the token to kaniko (`GIT_PASSWORD`) and the Dockerfile's `npm ci` runs as root in the same container, so a compromised dependency could read it (for instance from `/proc/<pid>/environ`) for the minutes the job lives and push branches or tags. The owner bounds what that can reach with three mandatory protection rules in Forgejo (Settings, Branches and Tags): protect `main`, protect `**` (all branches), and protect the tag pattern `*` (all tags), allowing pushes/creation for the owner only (never listing an account the job token can act as). With those three rules in place the job token cannot push to any branch or create any tag, by git or by API. What remains is limited to the minutes of one job and first requires a compromised dependency in the Dockerfile's `npm ci`; a pinned lockfile and the review of dependency updates are the defence against that.
- The base image `node:26-alpine` is a floating tag, as in the GitHub CI build, so two builds of one commit made on different days can differ by the Node patch version.
- The kaniko image keeps `HEALTHCHECK` in the image configuration as the extra `Healthcheck` field, exactly as the BuildKit image does in GitHub CI, and Docker honours it. The server's compose file defines its own health check anyway.
- The Forgejo image has the same 71,818 filesystem paths as the BuildKit image built in GitHub CI. Their configurations differ only in field order, `ArgsEscaped` and the Node patch version. The result is an OCI manifest for `linux/amd64` with ten layers.
- A kaniko build takes about three minutes more than a cached BuildKit one, and the runner builds one job at a time.

## Setup the owner does in Forgejo

Actions must be enabled in the repository (Settings, Repository, Actions). Infrastructure topology stays out of the public repository and is configured as user-level Forgejo Actions variables (Settings, Actions, Variables) and repository/user secrets (Settings, Actions, Secrets).

### Variables (user level)

| Variable        | Holds                                                                                                                                            | Used by                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `REGISTRY_HOST` | registry hostname (with optional `:port`), no scheme or path                                                                                     | `publish-image.yml`, `deploy.yml` |
| `VPS_HOST`      | target server hostname or IPv4 address for SFTP drop-off                                                                                         | `deploy.yml`                      |
| `VPS_PORT`      | target server SSH/SFTP port (`1`..`65535`)                                                                                                       | `deploy.yml`                      |
| `DROPOFF_USER`  | SFTP drop-off username on the target server                                                                                                      | `deploy.yml`                      |
| `VPS_HOST_KEY`  | one `known_hosts` line, `[<host>]:<port> ssh-ed25519 AAAA...` (`<host> ssh-ed25519 AAAA...` on port 22); a bare `ssh-ed25519 AAAA...` also works | `deploy.yml`                      |

### Secrets

| Secret                | Holds                                       | Used by                                 | Minimum scope                                   |
| --------------------- | ------------------------------------------- | --------------------------------------- | ----------------------------------------------- |
| `REGISTRY_USER`       | the user name that owns the tokens          | `publish-image.yml`, `deploy.yml`       |                                                 |
| `REGISTRY_PUSH_TOKEN` | an access token that can push packages      | `publish-image.yml`, only the push step | `write:package`                                 |
| `REGISTRY_TOKEN`      | an access token that can only pull packages | `deploy.yml`                            | `read:package`                                  |
| `DROPOFF_SSH_KEY`     | the private key of the drop-off SFTP user   | `deploy.yml`                            | key authorised on the server for that user only |

### Protection rules (mandatory)

The automatic job token needs no setup. Nothing else is required of the runner, except the three mandatory protection rules in Forgejo (Settings, Branches and Tags), restricted to the owner only:

1. Branch protection on `main` (owner only).
2. Branch protection on `**` (all branches, owner only).
3. Tag protection on `*` (all tags, owner only).
