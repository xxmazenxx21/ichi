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

compress() {
  local name=$1 in=$raw/$1.glb
  if [[ $name == cup-hot-chocolate-lite ]]; then # the one lite cup with a texture
    npx --no-install gltf-transform resize "$in" "$tmp/small.glb" --width 1024 --height 1024
    in=$tmp/small.glb
  fi
  npx --no-install gltf-transform webp "$in" "$tmp/$name.glb" --quality 92
  # finer than the defaults: the print must stay sharp, glossy plastic shows stepped normals, and
  # dark drinks show stepped colours
  npx --no-install gltf-transform meshopt "$tmp/$name.glb" "$out/$name.glb" \
    --quantize-texcoord 16 --quantize-normal 12 --quantize-color 16
}
export -f compress
export raw tmp out
# four at a time; xargs fails if one of them does
printf '%s\n' cup-hot cup-iced-{empty,drink,lite} cup-hot-chocolate{,-lite} cup-iced-{rose,matcha}{,-lite} |
  xargs -P 4 -I{} bash -euo pipefail -c 'compress {}' >"$tmp/log" || { cat "$tmp/log"; exit 1; }

# the wave on its own: color = mix(base, mustard, mask * progress). Both use cup_body's UVs (flipY = false).
node -e "require('sharp')('brand/print/cup-hot-wrap-base.png').webp({quality:92}).toFile('$out/textures/cup-hot-wrap-base.webp')"
node -e "require('sharp')('brand/print/cup-hot-wave-mask.png').toColourspace('b-w').webp({lossless:true,effort:6}).toFile('$out/textures/cup-hot-wave-mask.webp')"
ls -l "$out"/*.glb "$out"/textures/*
