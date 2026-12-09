#!/usr/bin/env bash
# Fails when the application part of a built image contains secrets or repository metadata.
#
# Usage: scripts/check-image-contents.sh <image-ref>
#        scripts/check-image-contents.sh --from-listing <file>   (tar-style listing, one path per line)
#
# Scope: only /app, and not /app/node_modules. Dependencies legitimately ship files such as .gitignore,
# .github folders or .env.example samples, so scanning them would fail on every build; the risk this guards
# against is our own COPY steps (or a loosened .dockerignore) pulling a .env file or the .git folder into the image.
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: $0 <image-ref> | --from-listing <file>" >&2
  exit 2
fi

workdir="$(mktemp -d)"
container=""
cleanup() {
  if [ -n "$container" ]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi
  rm -rf "$workdir"
}
trap cleanup EXIT

listing="$workdir/listing.txt"
if [ "$1" = "--from-listing" ]; then
  cp "${2:?missing listing file}" "$listing"
else
  # `docker create` does not start the container, so nothing of the image runs. The export is written to a file
  # first: piping it straight into grep -q could end the pipe early and fail the script through pipefail.
  container="$(docker create "$1")"
  docker export "$container" | tar -t >"$listing"
fi

# Paths from tar have no leading slash ("app/package.json").
scoped="$workdir/scoped.txt"
grep -E '^app(/|$)' "$listing" | grep -Ev '^app/node_modules(/|$)' >"$scoped" || true

# The whole image has tens of thousands of entries (mostly node_modules), which would bury the log, so only the
# checked scope is listed.
echo "::group::Image listing: /app outside node_modules ($(wc -l <"$listing" | tr -d ' ') entries in the whole image)"
cat "$scoped"
echo "::endgroup::"

if [ ! -s "$scoped" ]; then
  echo "ERROR: no /app entries found in the listing; the check would pass vacuously" >&2
  exit 1
fi

# A path component named exactly ".git" (a file or folder, so .gitignore and .github do not match), or any
# component whose name starts with ".env" (.env, .env.local, .env.example, ...).
violations="$(grep -E '(^|/)(\.git|\.env[^/]*)(/|$)' "$scoped" || true)"

if [ -n "$violations" ]; then
  echo "ERROR: the image contains files that must never be shipped:" >&2
  echo "$violations" >&2
  exit 1
fi

echo "OK: no .env* or .git entries under /app (outside node_modules); $(wc -l <"$scoped" | tr -d ' ') paths checked."
