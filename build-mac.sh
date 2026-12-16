#!/bin/sh
set -eu
cd "$(dirname "$0")"
bundle=${POCKET_LAB_BUNDLE:-"Longevidence Lab.app"}
app="$bundle/Contents"
mkdir -p "$app/MacOS" "$app/Resources/lab"
if [ "${UNIVERSAL:-0}" = 1 ]; then
  for cpu in arm64 x86_64; do
    swiftc -parse-as-library -O -target "$cpu-apple-macos13.0" PocketLab.swift -o "$app/MacOS/$cpu"
  done
  lipo -create "$app/MacOS/arm64" "$app/MacOS/x86_64" -output "$app/MacOS/PocketLab"
  unlink "$app/MacOS/arm64"
  unlink "$app/MacOS/x86_64"
else
  swiftc -parse-as-library -O PocketLab.swift -o "$app/MacOS/PocketLab"
fi
cp index.html lab.css lab.js models.js sketch.js manifest.webmanifest lab-*.png rooms.js flask.svg nunito.woff2 nunito-OFL.txt lab.py "$app/Resources/lab/"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>PocketLab</string>
  <key>CFBundleIdentifier</key><string>org.longevidence.pocketlab</string>
  <key>CFBundleName</key><string>Longevidence Lab</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
if [ "${UNIVERSAL:-0}" = 1 ]; then
  plutil -replace CFBundleIdentifier -string org.longevidence.pocketlab.launcher "$app/Info.plist"
  plutil -insert LSMinimumSystemVersion -string 13.0 "$app/Info.plist"
fi
codesign --force --sign - "$bundle"
