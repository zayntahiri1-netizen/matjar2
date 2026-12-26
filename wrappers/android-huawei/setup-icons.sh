#!/usr/bin/env bash
# Copies the generated brand icons into every Android density bucket + adaptive icons.
# Run from anywhere:  bash wrappers/android-huawei/setup-icons.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RES="$ROOT/wrappers/android-huawei/app/src/main/res"
SRC="$ROOT/public/icons"

echo "→ regenerating icons from src/app/icon.svg"
node "$ROOT/scripts/generate-icons.mjs" >/dev/null

copy() { mkdir -p "$RES/$1"; cp "$SRC/$2" "$RES/$1/ic_launcher.png"; cp "$SRC/$2" "$RES/$1/ic_launcher_round.png"; echo "  ✓ $1 ← $2"; }
copy mipmap-mdpi     icon-72.png
copy mipmap-hdpi     icon-96.png
copy mipmap-xhdpi    icon-144.png
copy mipmap-xxhdpi   icon-192.png
copy mipmap-xxxhdpi  icon-512.png

mkdir -p "$RES/mipmap-xxxhdpi"
cp "$SRC/monochrome-512.png" "$RES/mipmap-xxxhdpi/ic_launcher_foreground.png"
cp "$SRC/maskable-512.png"   "$RES/mipmap-xxxhdpi/ic_launcher_maskable.png"
echo "  ✓ foreground + maskable"

mkdir -p "$RES/drawable-nodpi"
cp "$SRC/icon-512.png" "$RES/drawable-nodpi/splash_logo.png"
echo "  ✓ splash logo"

mkdir -p "$RES/drawable"
cat > "$RES/drawable/ic_launcher_background.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <gradient android:angle="135" android:startColor="#071a34" android:centerColor="#0e7490" android:endColor="#2dd4bf" />
</shape>
XML

mkdir -p "$RES/mipmap-anydpi-v26"
cat > "$RES/mipmap-anydpi-v26/ic_launcher.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@drawable/ic_launcher_background" />
  <foreground android:drawable="@mipmap/ic_launcher_foreground" />
  <monochrome android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
XML
cp "$RES/mipmap-anydpi-v26/ic_launcher.xml" "$RES/mipmap-anydpi-v26/ic_launcher_round.xml"

echo "✓ done — open wrappers/android-huawei in Android Studio, or: cd wrappers/android-huawei && ./gradlew assembleRelease"
