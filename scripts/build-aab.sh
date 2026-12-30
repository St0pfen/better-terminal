#!/usr/bin/env bash
# Build the release Android App Bundle (AAB) for the Play Store, signed with the
# release keystore referenced by keystore.properties in the repo root
# (gitignored; keep a backup of the keystore and passwords).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

export JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-21-openjdk-amd64}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export NDK_HOME="${NDK_HOME:-$ANDROID_HOME/ndk/29.0.13846066}"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"

if [ ! -f "$ROOT/keystore.properties" ]; then
  echo "error: $ROOT/keystore.properties missing (release keystore config)" >&2
  exit 1
fi

VERSION="$(sed -n 's/.*"version" *: *"\(.*\)".*/\1/p' "$ROOT/src-tauri/tauri.conf.json" | head -n 1)"
OUT_DIR="$ROOT/dist"
OUT_AAB="$OUT_DIR/better-terminal-${VERSION}-release.aab"

cd "$ROOT"
cargo tauri android build --aab

SRC="$(find "$ROOT/src-tauri/gen/android/app/build/outputs/bundle" -name '*.aab' -print | sort | tail -n 1)"
if [ -z "$SRC" ]; then
  echo "error: no AAB found under src-tauri/gen/android/app/build/outputs/bundle" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
cp "$SRC" "$OUT_AAB"
echo "Release AAB: $OUT_AAB"
