#!/usr/bin/env bash
set -euo pipefail

# Compila o sidecar Python em um binário standalone para empacotamento com Tauri.
# O resultado é gravado em src-tauri/binaries/gps-bridge-<target-triple>.
cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi

# shellcheck disable=SC1091
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

TRIPLE="$(rustc -vV | sed -n 's|host: ||p')"
mkdir -p ../src-tauri/binaries

EXTRA_ARGS=()
if [[ "$(uname -s)" == "Darwin" ]] && [[ -f "../src-tauri/Entitlements.plist" ]]; then
  EXTRA_ARGS+=(--codesign-identity "-" --osx-entitlements-file "../src-tauri/Entitlements.plist")
fi

pyinstaller --noconfirm --onefile --clean \
  --name "gps-bridge-${TRIPLE}" \
  --distpath "../src-tauri/binaries" \
  --workpath "build" \
  --specpath "build" \
  --collect-all pymobiledevice3 \
  "${EXTRA_ARGS[@]}" \
  gps_bridge.py

echo "Sidecar compilado em: src-tauri/binaries/gps-bridge-${TRIPLE}"
