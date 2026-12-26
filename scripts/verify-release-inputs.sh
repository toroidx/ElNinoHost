#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="ElNinoHost"
ENTRY_FILE="tools/host.js"
APK_PATH=""
STRICT_16KB="${STRICT_16KB_ALIGN:-false}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --project-dir) PROJECT_DIR="$2"; shift 2 ;;
    --entry)       ENTRY_FILE="$2"; shift 2 ;;
    --apk)         APK_PATH="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

ASSETS_DIR="${PROJECT_DIR}/app/src/main/assets/elnino-host"
LIBNODE_SO="${PROJECT_DIR}/app/src/main/jniLibs/arm64-v8a/libnode.so"
NODE_HEADER="${PROJECT_DIR}/app/src/main/cpp/include/node/node.h"
ENTRY_PATH="${ASSETS_DIR}/${ENTRY_FILE}"
CERT_PATH="${ASSETS_DIR}/certs/localhost.pem"
ELFLDR_PATH="${ASSETS_DIR}/elfldr.elf"
BRIDGE_PATH="${ASSETS_DIR}/android-bridge.js"

fail=0
err() { echo "ERROR: $*" >&2; fail=1; }

[ -f "$LIBNODE_SO" ]  || err "Missing $LIBNODE_SO"
[ -f "$NODE_HEADER" ] || err "Missing $NODE_HEADER"
[ -f "$ENTRY_PATH" ]  || err "Missing original ElNino entry file: $ENTRY_PATH"
[ -f "$CERT_PATH" ]   || err "Missing original TLS cert: $CERT_PATH"
[ -f "$ELFLDR_PATH" ] || err "Missing original elfldr.elf: $ELFLDR_PATH"
[ -f "$BRIDGE_PATH" ] || err "Missing bridge script: $BRIDGE_PATH"

if [ -f "$LIBNODE_SO" ]; then
  if command -v llvm-readelf >/dev/null 2>&1; then
    READELF="llvm-readelf"
  elif [ -n "${ANDROID_NDK_HOME:-}" ]; then
    READELF="$(find "$ANDROID_NDK_HOME/toolchains/llvm/prebuilt" -name llvm-readelf -type f | head -n 1 || true)"
  else
    READELF="$(command -v readelf || true)"
  fi

  if [ -n "${READELF:-}" ]; then
    if ! "$READELF" -h "$LIBNODE_SO" | grep -qi 'AArch64'; then
      err "$LIBNODE_SO is NOT an ARM64 (AArch64) ELF binary."
    else
      echo "OK: libnode.so ELF architecture is AArch64."
    fi

    ALIGN_VALUES="$("$READELF" -lW "$LIBNODE_SO" | awk '$1=="LOAD"{print $NF}' | sort -u)"
    BAD_ALIGN=0
    for align in $ALIGN_VALUES; do
      DEC_ALIGN="$((align))"
      if [ "$DEC_ALIGN" -lt 16384 ]; then
        BAD_ALIGN=1
        echo "NOTE: libnode.so LOAD alignment is $align ($DEC_ALIGN bytes, below 16 KB / 0x4000)." >&2
      fi
    done
    if [ "$BAD_ALIGN" -eq 1 ]; then
      if [ "$STRICT_16KB" = "true" ]; then
        err "$LIBNODE_SO fails strict 16 KB page alignment check (set STRICT_16KB_ALIGN=false or supply a 16 KB-aligned rebuild)."
      else
        echo "::warning::libnode.so LOAD alignment is 4 KB (0x1000). Works on 4 KB kernels/compat mode; strict 16 KB kernels require a custom 16 KB-aligned rebuild."
      fi
    else
      echo "OK: libnode.so LOAD segments are 16 KB aligned (>= 0x4000)."
    fi
  fi
fi

if [ -n "$APK_PATH" ]; then
  [ -f "$APK_PATH" ] || err "APK not found: $APK_PATH"
  if [ -f "$APK_PATH" ]; then
    LISTING="$(unzip -Z1 "$APK_PATH")"
    check_apk() {
      if ! printf '%s\n' "$LISTING" | grep -qx "$1"; then
        err "APK missing required file: $1"
      else
        echo "OK: APK contains $1"
      fi
    }
    check_apk "lib/arm64-v8a/libnode.so"
    check_apk "lib/arm64-v8a/libelnino-node-bridge.so"
    check_apk "lib/arm64-v8a/libc++_shared.so"
    check_apk "assets/elnino-host/${ENTRY_FILE}"
    check_apk "assets/elnino-host/certs/localhost.pem"
    check_apk "assets/elnino-host/elfldr.elf"
    check_apk "assets/elnino-host/android-bridge.js"

    if printf '%s\n' "$LISTING" | grep -qE '^lib/(armeabi-v7a|x86|x86_64)/'; then
      err "APK contains non-ARM64 native libraries."
    else
      echo "OK: APK contains only arm64-v8a native libraries."
    fi
  fi
fi

[ "$fail" -eq 0 ] || exit 1
echo "All release verification checks passed."
