#!/bin/sh
# Copy the Eva Custom layout from the live Herdr home into this repo.
# Develop in ~/.config/herdr-app (Herdr doesn't follow symlinks), then run this.
set -eu
HERDR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODS="eva-custom-tabs eva-custom-pane eva-custom-chrome eva-custom-status eva-custom-spaces eva-custom-agents eva-custom-files eva-custom-changes eva-custom-launch eva-custom-toast eva-custom-switch"

# Every mod carries its own eva.js (mods import only from their own folder): they must match.
first=""
for m in $MODS; do
  [ -z "$first" ] && first="$HERDR/mods/$m/eva.js" && continue
  cmp -s "$first" "$HERDR/mods/$m/eva.js" || { echo "eva.js differs in $m: copy one to all first" >&2; exit 1; }
done

mkdir -p "$ROOT/layouts" "$ROOT/themes" "$ROOT/mods"
cp "$HERDR/layouts/eva-custom.json" "$HERDR/layouts/eva-custom.png" "$ROOT/layouts/"
cp "$HERDR/themes/eva-custom.json" "$ROOT/themes/"
for m in $MODS; do
  rsync -a --delete --exclude gpui-kit.d.ts --exclude jsconfig.json --exclude '.*' "$HERDR/mods/$m/" "$ROOT/mods/$m/"
done
"$ROOT/scripts/checksums.sh"
echo "exported: layouts/eva-custom.*, themes/eva-custom.json, $MODS"
