import { ProjectFile } from './types';

export const releasePipelineFiles: ProjectFile[] = [
  {
    path: '.github/workflows/release-apk.yml',
    category: 'Release & CI',
    language: 'yaml',
    description: 'Reproducible GitHub Actions workflow that verifies ARM64 libnode.so (16 KB check) + original tools/host.js, builds a signed standalone release APK, inspects APK contents, and publishes to GitHub Releases on v* tags.',
    content: `name: Build & Release Standalone ARM64 APK

on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:
    inputs:
      strict_16kb_align:
        description: 'Fail if libnode.so LOAD segment alignment is below 0x4000 (16 KB)'
        type: boolean
        default: true

permissions:
  contents: write

env:
  ANDROID_COMPILE_SDK: '36'
  ANDROID_BUILD_TOOLS: '36.0.0'
  ANDROID_NDK_VERSION: '27.2.12479018'
  CMAKE_VERSION: '3.22.1'
  GRADLE_VERSION: '8.11.1'
  ELNINO_ENTRY_FILE: 'tools/host.js'

jobs:
  build-release-apk:
    name: Build Signed Standalone ARM64 APK
    runs-on: ubuntu-latest
    timeout-minutes: 45

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Set up Android SDK, NDK, and CMake
        uses: android-actions/setup-android@v3
        with:
          packages: |
            platform-tools
            platforms;android-\${{ env.ANDROID_COMPILE_SDK }}
            build-tools;\${{ env.ANDROID_BUILD_TOOLS }}
            ndk;\${{ env.ANDROID_NDK_VERSION }}
            cmake;\${{ env.CMAKE_VERSION }}

      - name: Resolve Android NDK path
        run: |
          NDK_PATH="\${ANDROID_SDK_ROOT:-$ANDROID_HOME}/ndk/\${ANDROID_NDK_VERSION}"
          if [ ! -d "$NDK_PATH" ]; then
            echo "::error::Android NDK not found at $NDK_PATH"
            exit 1
          fi
          echo "ANDROID_NDK_HOME=$NDK_PATH" >> "$GITHUB_ENV"

      - name: Make verification scripts executable
        run: chmod +x scripts/fetch-libnode.sh scripts/verify-release-inputs.sh

      - name: Fetch ARM64 libnode.so & headers (if LIBNODE_RELEASE_URL is configured)
        env:
          LIBNODE_RELEASE_URL: \${{ vars.LIBNODE_RELEASE_URL }}
          LIBNODE_RELEASE_SHA256: \${{ vars.LIBNODE_RELEASE_SHA256 }}
        run: |
          if [ -f "app/src/main/jniLibs/arm64-v8a/libnode.so" ] && [ -f "app/src/main/cpp/include/node/node.h" ]; then
            echo "Using libnode.so and Node headers already present in repository."
          elif [ -n "$LIBNODE_RELEASE_URL" ]; then
            ./scripts/fetch-libnode.sh
          else
            echo "::error::Missing app/src/main/jniLibs/arm64-v8a/libnode.so and app/src/main/cpp/include/node/node.h, and repository variable LIBNODE_RELEASE_URL is not set."
            exit 1
          fi

      - name: Verify embedded Node.js runtime & original ElNino assets before build
        env:
          STRICT_16KB_ALIGN: \${{ github.event.inputs.strict_16kb_align || vars.STRICT_16KB_ALIGN || 'true' }}
        run: |
          ./scripts/verify-release-inputs.sh --entry "\${ELNINO_ENTRY_FILE}"

      - name: Reject stub builds in release pipeline
        run: |
          if grep -Eiq '^\\s*elnino\\.allowStubBuild\\s*=\\s*true' gradle.properties; then
            echo "::error::gradle.properties sets elnino.allowStubBuild=true. Release builds MUST link real libnode.so."
            exit 1
          fi

      - name: Ensure Gradle wrapper exists
        run: |
          if [ ! -f "./gradlew" ]; then
            uses_sys_gradle="$(command -v gradle || true)"
            if [ -n "$uses_sys_gradle" ]; then
              gradle wrapper --gradle-version "\${GRADLE_VERSION}"
            else
              curl -fsSL "https://services.gradle.org/distributions/gradle-\${GRADLE_VERSION}-bin.zip" -o "$RUNNER_TEMP/gradle.zip"
              unzip -q "$RUNNER_TEMP/gradle.zip" -d "$RUNNER_TEMP"
              "$RUNNER_TEMP/gradle-\${GRADLE_VERSION}/bin/gradle" wrapper --gradle-version "\${GRADLE_VERSION}"
            fi
          fi
          chmod +x ./gradlew

      - name: Decode Android release signing keystore from GitHub Secrets
        id: signing
        env:
          ANDROID_KEYSTORE_BASE64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          ANDROID_KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          ANDROID_KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          ANDROID_KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          if [ -z "$ANDROID_KEYSTORE_BASE64" ] || [ -z "$ANDROID_KEYSTORE_PASSWORD" ] || [ -z "$ANDROID_KEY_ALIAS" ] || [ -z "$ANDROID_KEY_PASSWORD" ]; then
            echo "::error::Missing signing secrets. Configure ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, and ANDROID_KEY_PASSWORD in GitHub repository secrets."
            exit 1
          fi
          KEYSTORE_FILE="$RUNNER_TEMP/elnino-release.jks"
          printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$KEYSTORE_FILE"
          echo "ELNINO_KEYSTORE_PATH=$KEYSTORE_FILE" >> "$GITHUB_ENV"

      - name: Build signed standalone ARM64 release APK
        env:
          ELNINO_KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          ELNINO_KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          ELNINO_KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
          ELNINO_DEFAULT_ENTRY_FILE: \${{ env.ELNINO_ENTRY_FILE }}
        run: |
          ./gradlew clean assembleRelease \\
            --no-daemon \\
            --stacktrace \\
            -Pelnino.allowStubBuild=false \\
            -Pelnino.entryFile="\${ELNINO_ENTRY_FILE}"

      - name: Locate & verify packaged release APK contents
        id: apk
        env:
          STRICT_16KB_ALIGN: \${{ github.event.inputs.strict_16kb_align || vars.STRICT_16KB_ALIGN || 'true' }}
        run: |
          APK_PATH="$(find app/build/outputs/apk/release -maxdepth 1 -name '*.apk' | head -n 1)"
          if [ -z "$APK_PATH" ] || [ ! -f "$APK_PATH" ]; then
            echo "::error::Release APK was not produced under app/build/outputs/apk/release/"
            exit 1
          fi
          ./scripts/verify-release-inputs.sh --entry "\${ELNINO_ENTRY_FILE}" --apk "$APK_PATH"
          VERSION_TAG="\${GITHUB_REF_NAME#v}"
          OUT_NAME="ElNinoHost-\${VERSION_TAG:-dev}-arm64-v8a-release.apk"
          mkdir -p dist
          cp "$APK_PATH" "dist/\${OUT_NAME}"
          (cd dist && sha256sum "\${OUT_NAME}" > SHA256SUMS.txt)
          echo "apk_path=dist/\${OUT_NAME}" >> "$GITHUB_OUTPUT"
          echo "apk_name=\${OUT_NAME}" >> "$GITHUB_OUTPUT"
          cat dist/SHA256SUMS.txt

      - name: Verify APK signature with apksigner
        run: |
          APKSIGNER="\${ANDROID_SDK_ROOT:-$ANDROID_HOME}/build-tools/\${ANDROID_BUILD_TOOLS}/apksigner"
          "$APKSIGNER" verify --verbose --print-certs "\${{ steps.apk.outputs.apk_path }}"

      - name: Upload APK build artifact
        uses: actions/upload-artifact@v4
        with:
          name: ElNinoHost-arm64-release
          path: |
            \${{ steps.apk.outputs.apk_path }}
            dist/SHA256SUMS.txt
          retention-days: 30

      - name: Publish GitHub Release (on version tags)
        if: startsWith(github.ref, 'refs/tags/v')
        uses: softprops/action-gh-release@v2
        with:
          generate_release_notes: true
          fail_on_unmatched_files: true
          files: |
            \${{ steps.apk.outputs.apk_path }}
            dist/SHA256SUMS.txt

      - name: Clean up decoded signing keystore
        if: always()
        run: |
          if [ -n "\${ELNINO_KEYSTORE_PATH:-}" ] && [ -f "$ELNINO_KEYSTORE_PATH" ]; then
            rm -f "$ELNINO_KEYSTORE_PATH"
          fi
`,
  },
  {
    path: 'scripts/fetch-libnode.sh',
    category: 'Release & CI',
    language: 'shell',
    description: 'Downloads and extracts ARM64 libnode.so and Node.js C/C++ headers from a configured archive URL with optional SHA-256 verification.',
    content: `#!/usr/bin/env bash
set -euo pipefail

# Downloads a prebuilt Android ARM64 libnode.so + matching Node.js headers archive
# (for example, a 16 KB page-aligned nodejs-mobile release zip).
# Required env: LIBNODE_RELEASE_URL
# Optional env: LIBNODE_RELEASE_SHA256

if [ -z "\${LIBNODE_RELEASE_URL:-}" ]; then
  echo "ERROR: LIBNODE_RELEASE_URL is not set." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

ARCHIVE="$TMP_DIR/libnode-archive"
echo "Downloading ARM64 Node.js runtime archive..."
curl -fL --retry 3 --retry-delay 2 "$LIBNODE_RELEASE_URL" -o "$ARCHIVE"

if [ -n "\${LIBNODE_RELEASE_SHA256:-}" ]; then
  echo "\${LIBNODE_RELEASE_SHA256}  $ARCHIVE" | sha256sum -c -
else
  echo "WARNING: LIBNODE_RELEASE_SHA256 not set; skipping checksum verification." >&2
fi

EXTRACT_DIR="$TMP_DIR/extract"
mkdir -p "$EXTRACT_DIR"

case "$LIBNODE_RELEASE_URL" in
  *.tar.gz|*.tgz) tar -xzf "$ARCHIVE" -C "$EXTRACT_DIR" ;;
  *.tar.xz)       tar -xJf "$ARCHIVE" -C "$EXTRACT_DIR" ;;
  *)              unzip -q "$ARCHIVE" -d "$EXTRACT_DIR" ;;
esac

FOUND_SO="$(find "$EXTRACT_DIR" -type f -path '*/arm64-v8a/libnode.so' | head -n 1 || true)"
FOUND_HDR="$(find "$EXTRACT_DIR" -type f -path '*/include/node/node.h' | head -n 1 || true)"

if [ -z "$FOUND_SO" ]; then
  echo "ERROR: Could not find arm64-v8a/libnode.so inside downloaded archive." >&2
  exit 1
fi
if [ -z "$FOUND_HDR" ]; then
  echo "ERROR: Could not find include/node/node.h inside downloaded archive." >&2
  exit 1
fi

HDR_ROOT="$(dirname "$FOUND_HDR")"

mkdir -p app/src/main/jniLibs/arm64-v8a app/src/main/cpp/include/node
cp -f "$FOUND_SO" app/src/main/jniLibs/arm64-v8a/libnode.so
rm -rf app/src/main/cpp/include/node/*
cp -R "$HDR_ROOT"/. app/src/main/cpp/include/node/

echo "Installed app/src/main/jniLibs/arm64-v8a/libnode.so and app/src/main/cpp/include/node/"
`,
  },
  {
    path: 'scripts/verify-release-inputs.sh',
    category: 'Release & CI',
    language: 'shell',
    description: 'Strict verification script checking ARM64 libnode.so ELF architecture, 16 KB LOAD alignment, Node headers, original tools/host.js, and final APK contents.',
    content: `#!/usr/bin/env bash
set -euo pipefail

ENTRY_FILE="tools/host.js"
APK_PATH=""
STRICT_16KB="\${STRICT_16KB_ALIGN:-true}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --entry) ENTRY_FILE="$2"; shift 2 ;;
    --apk)   APK_PATH="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

LIBNODE_SO="app/src/main/jniLibs/arm64-v8a/libnode.so"
NODE_HEADER="app/src/main/cpp/include/node/node.h"
ENTRY_PATH="app/src/main/assets/elnino-host/\${ENTRY_FILE}"
BRIDGE_PATH="app/src/main/assets/elnino-host/android-bridge.js"

fail=0
err() { echo "ERROR: $*" >&2; fail=1; }

[ -f "$LIBNODE_SO" ]  || err "Missing $LIBNODE_SO (ARM64 Node.js runtime)."
[ -f "$NODE_HEADER" ] || err "Missing $NODE_HEADER (Node.js C/C++ headers)."
[ -f "$ENTRY_PATH" ]  || err "Missing original ElNino entry file: $ENTRY_PATH"
[ -f "$BRIDGE_PATH" ] || err "Missing bridge script: $BRIDGE_PATH"

if [ -f "$LIBNODE_SO" ]; then
  if command -v llvm-readelf >/dev/null 2>&1; then
    READELF="llvm-readelf"
  elif [ -n "\${ANDROID_NDK_HOME:-}" ]; then
    READELF="$(find "$ANDROID_NDK_HOME/toolchains/llvm/prebuilt" -name llvm-readelf -type f | head -n 1 || true)"
  else
    READELF="$(command -v readelf || true)"
  fi

  if [ -n "\${READELF:-}" ]; then
    if ! "$READELF" -h "$LIBNODE_SO" | grep -qi 'AArch64'; then
      err "$LIBNODE_SO is NOT an ARM64 (AArch64) ELF binary."
    else
      echo "OK: libnode.so ELF architecture is AArch64."
    fi

    # Check every LOAD segment alignment >= 0x4000 (16384 bytes) for Android 15-17 16 KB page support.
    MIN_ALIGN_HEX="$("$READELF" -lW "$LIBNODE_SO" | awk '$1=="LOAD"{print $NF}' | sort -u)"
    BAD_ALIGN=0
    for align in $MIN_ALIGN_HEX; do
      DEC_ALIGN="$((align))"
      if [ "$DEC_ALIGN" -lt 16384 ]; then
        BAD_ALIGN=1
        echo "LOAD segment alignment too small: $align ($DEC_ALIGN bytes, requires >= 16384)" >&2
      fi
    done
    if [ "$BAD_ALIGN" -eq 1 ]; then
      if [ "$STRICT_16KB" = "true" ]; then
        err "$LIBNODE_SO fails Android 15-17 16 KB page alignment check. Rebuild libnode.so with NDK r27+ and -Wl,-z,max-page-size=16384."
      else
        echo "WARNING: $LIBNODE_SO has < 16 KB LOAD alignment (allowed only because STRICT_16KB_ALIGN=$STRICT_16KB)." >&2
      fi
    else
      echo "OK: libnode.so LOAD segments are 16 KB aligned (>= 0x4000)."
    fi
  else
    echo "WARNING: readelf/llvm-readelf not found; skipping ELF arch & 16 KB alignment check." >&2
  fi
fi

if [ -n "$APK_PATH" ]; then
  if [ ! -f "$APK_PATH" ]; then
    err "APK not found: $APK_PATH"
  else
    LISTING="$(unzip -Z1 "$APK_PATH")"
    check_apk_entry() {
      if ! printf '%s\\n' "$LISTING" | grep -qx "$1"; then
        err "APK missing required entry: $1"
      else
        echo "OK: APK contains $1"
      fi
    }
    check_apk_entry "lib/arm64-v8a/libnode.so"
    check_apk_entry "lib/arm64-v8a/libelnino-node-bridge.so"
    check_apk_entry "assets/elnino-host/\${ENTRY_FILE}"
    check_apk_entry "assets/elnino-host/android-bridge.js"

    if printf '%s\\n' "$LISTING" | grep -qE '^lib/(armeabi-v7a|x86|x86_64)/'; then
      err "APK contains non-ARM64 native libraries; expected standalone arm64-v8a build only."
    else
      echo "OK: APK contains only arm64-v8a native libraries."
    fi
  fi
fi

if [ "$fail" -ne 0 ]; then
  exit 1
fi
echo "All release verification checks passed."
`,
  },
  {
    path: 'app/src/main/assets/elnino-host/DROP_ELNINO_FILES_HERE.txt',
    category: 'Release & CI',
    language: 'text',
    description: 'Placement guide for bundling the real original ElNino server files (including tools/host.js, certificates, and payloads) inside the APK.',
    content: `Place the ORIGINAL ElNino Node.js host directory inside this folder before building a release APK.

Expected entry point (default):
  app/src/main/assets/elnino-host/tools/host.js

Keep all companion directories, payloads, DNS logic, HTTPS certificates, and config files
in their exact original relative paths alongside tools/host.js.

Do NOT commit mock or replacement server files here.
Both Gradle (verifyStandaloneReleaseInputs) and GitHub Actions (.github/workflows/release-apk.yml)
will fail the release build until tools/host.js exists in this folder.
`,
  },
];
