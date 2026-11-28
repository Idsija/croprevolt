#!/usr/bin/env bash
# Batch-optimize raw AI-generated 3D clay models (raw_models/*.glb) into lightweight
# WebGL-ready 60 FPS assets (public/models/*.glb) using gltf-transform (Meshopt + WebP).
#
# Usage:
#   bash scripts/optimize-models.sh           # optimizes new/updated files in raw_models/
#   bash scripts/optimize-models.sh --force   # re-optimizes all files
#   bash scripts/optimize-models.sh cow       # optimizes raw_models/cow.glb only

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RAW_DIR="$ROOT_DIR/raw_models"
OUT_DIR="$ROOT_DIR/public/models"
SIMPLIFY_RATIO="${SIMPLIFY_RATIO:-0.025}"
TEXTURE_SIZE="${TEXTURE_SIZE:-1024}"

if ! command -v gltf-transform >/dev/null 2>&1; then
  echo "Error: gltf-transform is not installed. Run: npm install -g @gltf-transform/cli" >&2
  exit 1
fi

mkdir -p "$RAW_DIR" "$OUT_DIR"

FORCE=0
FILTER=""
for arg in "$@"; do
  if [ "$arg" = "--force" ]; then
    FORCE=1
  else
    FILTER="$arg"
  fi
done

shopt -s nullglob
FILES=("$RAW_DIR"/*.glb)
if [ ${#FILES[@]} -eq 0 ]; then
  echo "No .glb files found in $RAW_DIR yet."
  echo "Generate a raw model first (e.g. raw_models/cow.glb) and re-run this script!"
  exit 0
fi

COUNT=0
for src in "${FILES[@]}"; do
  base="$(basename "$src" .glb)"
  if [ -n "$FILTER" ] && [ "$base" != "$FILTER" ]; then
    continue
  fi
  dst="$OUT_DIR/${base}.glb"
  if [ "$FORCE" -eq 0 ] && [ -f "$dst" ] && [ "$dst" -nt "$src" ]; then
    echo "Skipping $base.glb (up to date)"
    continue
  fi
  echo "Optimizing $base.glb (simplify=$SIMPLIFY_RATIO, webp=${TEXTURE_SIZE}px, meshopt)..."
  gltf-transform optimize "$src" "$dst" \
    --compress meshopt \
    --simplify-ratio "$SIMPLIFY_RATIO" \
    --texture-compress webp \
    --texture-size "$TEXTURE_SIZE"
  ls -lh "$src" "$dst"
  COUNT=$((COUNT + 1))
done

echo "Done! Optimized $COUNT model(s) into $OUT_DIR."
