#!/bin/sh
set -eu
cd "$(dirname "$0")"
app="Pocket Lab.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources/lab"
swiftc -parse-as-library -O PocketLab.swift -o "$app/MacOS/PocketLab"
cp index.html lab.css lab.js models.js sprites.js sketch.js room.js rooms.js flask.svg *.woff2 *-OFL.txt lab.py "$app/Resources/lab/"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>PocketLab</string>
  <key>CFBundleIdentifier</key><string>org.longevidence.pocketlab</string>
  <key>CFBundleName</key><string>Pocket Lab</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --force --sign - "Pocket Lab.app"
