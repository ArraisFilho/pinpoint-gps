#!/usr/bin/env bash
set -euo pipefail

# Compila o sidecar Python em um binário standalone para empacotamento com Tauri
cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi

source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

TRIPLE="$(rustc -vV | sed -n 's|host: ||p')"
mkdir -p ../src-tauri/binaries

pyinstaller --noconfirm --onefile --clean \
  --name "gps-bridge-${TRIPLE}" \
  --distpath "../src-tauri/binaries" \
  gps_bridge.py

echo "Sidecar compilado em: src-tauri/binaries/gps-bridge-${TRIPLE}"
