#!/bin/sh
# Render preview.png, the card herdr.dev/layouts shows (also the README's top image),
# from scripts/hero.svg and the plain app screenshot in screenshot.png.
# Needs rsvg-convert and magick (Homebrew: librsvg, imagemagick), macOS fonts.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# rsvg-convert only loads images from the SVG's own folder, so stage everything there.
cp scripts/hero.svg "$tmp/"
cp mods/eva-custom-chrome/wallpaper.png "$tmp/wall.png"
cp screenshot.png "$tmp/shot.png"
rsvg-convert "$tmp/hero.svg" -o "$tmp/hero.png"
magick "$tmp/hero.png" -strip -define png:compression-level=9 preview.png
echo "wrote preview.png"
