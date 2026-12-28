#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
NODE="$(node -p 'if(+process.versions.node.split(".")[0]<20)throw Error("Node 20+ required");process.execPath')"
TARGET="$(uname -m)-apple-macosx13.0"
APP="$PWD/DSH-SOLO.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
xcrun swiftc -swift-version 5 -target "$TARGET" -parse-as-library -O Mac.swift -o "$APP/Contents/MacOS/DSH-SOLO"
mkdir -p Workstation.iconset
for n in 16 32 128 256 512; do
  sips -z "$n" "$n" Workstation.png --out "Workstation.iconset/icon_${n}x${n}.png" >/dev/null
  sips -z "$((2*n))" "$((2*n))" Workstation.png --out "Workstation.iconset/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns Workstation.iconset -o "$APP/Contents/Resources/Workstation.icns"
cp Info.plist "$APP/Contents/"
cp control.cjs nodes.json codex.png antigravity.png deepseek.png LICENSE NOTICES.txt "$APP/Contents/Resources/"
printf '%s' "$NODE" > "$APP/Contents/Resources/node-path.txt"
plutil -lint "$APP/Contents/Info.plist"
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"
echo "已生成 $APP"
