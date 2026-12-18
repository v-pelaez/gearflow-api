#!/usr/bin/env bash
# Fails when the application part of a built image contains secrets or repository metadata.
#
# Usage: scripts/check-image-contents.sh <image-ref>
#        scripts/check-image-contents.sh --from-listing <file>   (tar-style listing, one path per line)
#        scripts/check-image-contents.sh --from-oci-layout <dir> (OCI image layout directory; needs no Docker)
#
# Scope: only /app, and not /app/node_modules. Dependencies legitimately ship files such as .gitignore,
# .github folders or .env.example samples, so scanning them would fail on every build; the risk this guards
# against is our own COPY steps (or a loosened .dockerignore) pulling a .env file or the .git folder into the image.
#
# The OCI layout mode lists every layer, not the merged filesystem: a file that a later layer deletes still ships
# inside the earlier layer's blob, so anyone pulling the image can read it.
#
# Keep this file POSIX sh compatible (no arrays, no [[ ]]): the OCI layout mode also runs under busybox sh in the
# kaniko build container, which has no bash.
set -eu
# Not every sh has pipefail; where it exists a failing `docker export` must not be hidden by the pipe.
if (set -o pipefail) 2>/dev/null; then set -o pipefail; fi

if [ "$#" -lt 1 ]; then
  echo "usage: $0 <image-ref> | --from-listing <file> | --from-oci-layout <dir>" >&2
  exit 2
fi

workdir="$(mktemp -d)"
container=""
cleanup() {
  if [ -n "$container" ]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi
  rm -rf "$workdir"
}
trap cleanup EXIT

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

# Prints every sha256 digest in a JSON file, one per line, whatever the whitespace. Without jq: the layout files
# are machine-written JSON and the digests are the only strings of the form "sha256:<64 hex>".
digests_of() {
  tr -d ' \t\r\n' <"$1" | grep -Eo '"digest":"sha256:[0-9a-f]{64}"' | sed 's/^"digest":"sha256://; s/"$//'
}

# Adds the paths of one layer blob to $1. Paths are written without "./" or leading "/" so that they compare
# equal to what `tar -t` prints for `docker export`.
list_layer() {
  blob="$2"
  [ -f "$blob" ] || fail "layer blob $blob is missing from the layout"
  # gzip magic number 1f 8b; anything else is read as an uncompressed tar, which fails loudly if it is not one.
  magic="$(head -c 2 "$blob" | od -An -tx1 | tr -d ' \n')"
  if [ "$magic" = "1f8b" ]; then flags="-tzf"; else flags="-tf"; fi
  tar "$flags" "$blob" >"$workdir/layer.txt" || fail "layer $blob cannot be read"
  sed -e 's#^\./##' -e 's#^/##' "$workdir/layer.txt" >>"$1"
}

listing="$workdir/listing.txt"
case "$1" in
  --from-listing)
    cp "${2:?missing listing file}" "$listing"
    ;;
  --from-oci-layout)
    layout="${2:?missing layout directory}"
    [ -f "$layout/index.json" ] || fail "$layout is not an OCI layout (no index.json)"
    digests_of "$layout/index.json" >"$workdir/index-digests.txt" || true
    [ "$(wc -l <"$workdir/index-digests.txt" | tr -d ' ')" = 1 ] \
      || fail "the layout must hold exactly one image, index.json lists $(wc -l <"$workdir/index-digests.txt" | tr -d ' ') entries"
    manifest="$layout/blobs/sha256/$(cat "$workdir/index-digests.txt")"
    [ -f "$manifest" ] || fail "manifest blob $manifest is missing from the layout"
    tr -d ' \t\r\n' <"$manifest" >"$workdir/manifest.json"
    # A nested index would hide the layers one level further down.
    if grep -q '"manifests":' "$workdir/manifest.json"; then
      fail "the layout entry is an image index, not a single image manifest"
    fi
    # Everything after "layers": the config digest comes before it and is not a layer.
    sed 's/.*"layers":\[//' "$workdir/manifest.json" >"$workdir/layers.json"
    digests_of "$workdir/layers.json" >"$workdir/layer-digests.txt" || true
    [ -s "$workdir/layer-digests.txt" ] || fail "the image manifest lists no layers"
    : >"$listing"
    while read -r digest; do
      list_layer "$listing" "$layout/blobs/sha256/$digest"
    done <"$workdir/layer-digests.txt"
    echo "Read $(wc -l <"$workdir/layer-digests.txt" | tr -d ' ') layers of the layout."
    ;;
  *)
    # `docker create` does not start the container, so nothing of the image runs. The export is written to a file
    # first: piping it straight into grep -q could end the pipe early and fail the script through pipefail.
    container="$(docker create "$1")"
    docker export "$container" | tar -t >"$listing"
    ;;
esac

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
