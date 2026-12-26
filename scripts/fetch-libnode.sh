#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="ElNinoHost"
while [ "$#" -gt 0 ]; do
  case "$1" in
    --project-dir) PROJECT_DIR="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

DEFAULT_URL="https://github.com/nodejs-mobile/nodejs-mobile/releases/download/v18.20.4/nodejs-mobile-v18.20.4-android.zip"
DEFAULT_SHA256="bd7321eaa1a7602fbe0bb87302df2d79d87835cf4363fbdd17c350dbb485c2af"

URL="${LIBNODE_RELEASE_URL:-$DEFAULT_URL}"
SHA256="${LIBNODE_RELEASE_SHA256:-}"
if [ -z "${LIBNODE_RELEASE_URL:-}" ] && [ -z "$SHA256" ]; then
  SHA256="$DEFAULT_SHA256"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

ARCHIVE="$TMP_DIR/libnode-archive"
echo "Downloading ARM64 Node.js runtime from: $URL"
curl -fL --retry 3 --retry-delay 2 "$URL" -o "$ARCHIVE"

if [ -n "$SHA256" ]; then
  echo "$SHA256  $ARCHIVE" | sha256sum -c -
else
  echo "WARNING: LIBNODE_RELEASE_SHA256 not set; skipping checksum verification." >&2
fi

EXTRACT_DIR="$TMP_DIR/extract"
mkdir -p "$EXTRACT_DIR"
case "$URL" in
  *.tar.gz|*.tgz) tar -xzf "$ARCHIVE" -C "$EXTRACT_DIR" ;;
  *.tar.xz)       tar -xJf "$ARCHIVE" -C "$EXTRACT_DIR" ;;
  *)              unzip -q "$ARCHIVE" -d "$EXTRACT_DIR" ;;
esac

FOUND_SO="$(find "$EXTRACT_DIR" -type f -path '*/arm64-v8a/libnode.so' | head -n 1 || true)"
FOUND_HDR="$(find "$EXTRACT_DIR" -type f -path '*/include/node/node.h' | head -n 1 || true)"

[ -n "$FOUND_SO" ]  || { echo "ERROR: arm64-v8a/libnode.so not found in archive." >&2; exit 1; }
[ -n "$FOUND_HDR" ] || { echo "ERROR: include/node/node.h not found in archive." >&2; exit 1; }

HDR_ROOT="$(dirname "$FOUND_HDR")"
DEST_SO="${PROJECT_DIR}/app/src/main/jniLibs/arm64-v8a"
DEST_HDR="${PROJECT_DIR}/app/src/main/cpp/include/node"

mkdir -p "$DEST_SO" "$DEST_HDR"
cp -f "$FOUND_SO" "${DEST_SO}/libnode.so"
rm -rf "${DEST_HDR:?}/"*
cp -R "$HDR_ROOT"/. "$DEST_HDR/"

echo "Installed ${DEST_SO}/libnode.so and ${DEST_HDR}/"
