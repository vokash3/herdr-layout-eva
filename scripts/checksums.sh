#!/bin/sh
# Keep the portable installer independent of Git and the test toolchain.
set -eu
cd "$(dirname "$0")/.."
if command -v shasum >/dev/null 2>&1; then
  set -- shasum -a 256
else
  set -- sha256sum
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
find Install.command README.md layouts/eva-custom.json layouts/eva-custom.png \
  mods/eva-custom-* themes/eva-custom.json \
  \( -name '.*' -o -name jsconfig.json -o -name gpui-kit.d.ts \) -prune -o \
  -type f -exec "$@" {} + > "$tmp"
LC_ALL=C sort -k2 "$tmp" > SHA256SUMS
