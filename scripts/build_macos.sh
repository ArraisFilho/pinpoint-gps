#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT_DIR="$(pwd)"

if [[ "${1:-}" != "--skip-sidecar" ]]; then
  echo "==> 1/4: Compilando sidecar Python standalone com Entitlements..."
  ./sidecar/build_sidecar.sh
fi

echo "==> 2/4: Compilando PinPoint GPS.app (Release)..."
npm run tauri build -- --bundles app

APP_PATH="$ROOT_DIR/src-tauri/target/release/bundle/macos/PinPoint GPS.app"
ENTITLEMENTS="$ROOT_DIR/src-tauri/Entitlements.plist"

echo "==> 3/4: Assinando sidecar e bundle .app com Entitlements..."
codesign --force --options runtime --entitlements "$ENTITLEMENTS" --sign - "$APP_PATH/Contents/MacOS/gps-bridge"
codesign --force --options runtime --entitlements "$ENTITLEMENTS" --sign - "$APP_PATH/Contents/MacOS/PinPoint-GPS"
codesign --force --options runtime --entitlements "$ENTITLEMENTS" --sign - "$APP_PATH"
codesign --verify --deep --strict "$APP_PATH"

echo "==> Testando sidecar empacotado dentro do .app..."
SIDECAR_TEST_OUT="$(env -i HOME="$HOME" USER="$USER" TMPDIR="${TMPDIR:-/tmp}" PATH="/usr/bin:/bin:/usr/sbin:/sbin" \
  "$APP_PATH/Contents/MacOS/gps-bridge" <<'EOF'
{"id":1,"method":"list_devices","params":{}}
{"id":2,"method":"shutdown","params":{}}
EOF
)"
echo "$SIDECAR_TEST_OUT" | grep -q '"pymobiledevice3_installed": true'
echo "    Sidecar validado com sucesso:"
echo "$SIDECAR_TEST_OUT" | head -n 1 | cut -c1-240

echo "==> 4/4: Gerando instalador .dmg limpo (com seta e sem .VolumeIcon.icns)..."
DMG_DIR="$ROOT_DIR/src-tauri/target/release/bundle/dmg"
mkdir -p "$DMG_DIR"
DMG_OUT="$DMG_DIR/PinPoint GPS_0.2.0_aarch64.dmg"
rm -f "$DMG_OUT"

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT
cp -R "$APP_PATH" "$STAGE_DIR/PinPoint GPS.app"

BUNDLE_DMG_SCRIPT="$DMG_DIR/bundle_dmg.sh"
if [[ ! -x "$BUNDLE_DMG_SCRIPT" ]]; then
  # Gera o script auxiliar do Tauri caso a pasta tenha sido limpa
  npm run tauri build -- --bundles dmg
  rm -f "$DMG_OUT"
fi

# Desmonta eventual DMG anterior de mesmo nome para evitar conflito no AppleScript do Finder
for vol in "/Volumes/PinPoint GPS" "/Volumes/PinPoint GPS 1"; do
  if [[ -d "$vol" ]]; then
    hdiutil detach "$vol" -force >/dev/null 2>&1 || true
  fi
done

"$BUNDLE_DMG_SCRIPT" \
  --volname "PinPoint GPS" \
  --background "$ROOT_DIR/src-tauri/icons/dmg-background.png" \
  --window-pos 200 160 \
  --window-size 660 400 \
  --icon-size 120 \
  --text-size 13 \
  --icon "PinPoint GPS.app" 175 185 \
  --hide-extension "PinPoint GPS.app" \
  --app-drop-link 485 185 \
  --no-internet-enable \
  "$DMG_OUT" \
  "$STAGE_DIR"

echo "==> Concluído:"
echo "    App: $APP_PATH"
echo "    DMG: $DMG_OUT"
