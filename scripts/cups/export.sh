#!/usr/bin/env bash
# Compress the raw GLBs from build.py into public/models/ (meshopt, WebP textures), plus the wave's textures.
#   bash scripts/cups/export.sh <folder with the raw GLBs>
# webp + meshopt rather than `optimize`: that one joins and renames parts, and the page needs the names.
set -euo pipefail
raw=$(realpath "${1:?folder with the raw GLBs}")
cd "$(dirname "$0")/../.."
out=public/models
tmp=$(mktemp -d)
trap 'rm -r "$tmp"' EXIT
mkdir -p "$out/textures"
for name in cup-hot cup-iced-empty cup-iced-drink cup-iced-lite; do
  npx --no-install gltf-transform webp "$raw/$name.glb" "$tmp/$name.glb" --quality 92
  # finer than the defaults: the print must stay sharp and glossy plastic shows stepped normals
  npx --no-install gltf-transform meshopt "$tmp/$name.glb" "$out/$name.glb" \
    --quantize-texcoord 16 --quantize-normal 12
done
# the wave on its own: color = mix(base, mustard, mask * progress). Both use cup_body's UVs (flipY = false).
node -e "require('sharp')('brand/print/cup-hot-wrap-base.png').webp({quality:92}).toFile('$out/textures/cup-hot-wrap-base.webp')"
node -e "require('sharp')('brand/print/cup-hot-wave-mask.png').toColourspace('b-w').webp({lossless:true,effort:6}).toFile('$out/textures/cup-hot-wave-mask.webp')"
ls -l "$out"/*.glb "$out"/textures/*
