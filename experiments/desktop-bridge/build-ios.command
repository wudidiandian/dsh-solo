#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/app"
flutter pub get
flutter test test/project_picker_test.dart test/workstation_test.dart
flutter build ios --release --no-codesign --build-name=0.1.10 --build-number=36 --dart-define-from-file=../.generated/flutter-defines.json
echo "已完成未签名 iOS 检查。真机或 TestFlight 需要在 Xcode 配置签名，请使用未占用的构建号。"
