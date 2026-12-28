# PinPoint GPS

Desktop GPS location simulator for **iOS** and **Android** devices — built with **Tauri v2 (Rust)**, **React 19**, **TypeScript**, **MapLibre GL JS**, and **Python (`pymobiledevice3`)**.

Designed primarily for **macOS** (Apple Silicon & Intel) with full cross-platform compatibility for **Windows** and **Linux**, following Apple Human Interface Guidelines (sober system palette, native San Francisco typography on macOS with bundled Inter Variable fallback on Windows/Linux, and native Menu Bar / System Tray controls).

---

## Features

- **Keyless 60fps Vector & Satellite Maps:** Powered by **MapLibre GL JS** + **OpenFreeMap** (*Standard Light/Dark*, *Detailed Liberty*), **OpenStreetMap Street**, and **Esri World Imagery** — zero API keys or registration required.
- **Instant Typeahead Search & Reverse Geocoding:** Live search-as-you-type via **Photon (Komoot / OSM)** with **Nominatim** fallback, spatial deduplication, direct `lat, lng` parsing, and automatic reverse geocoding when clicking or dragging markers on the map.
- **Three Simulation Modes:**
  - **Fixed Point:** Place device GPS at an exact coordinate with distance and suggested cooldown calculation.
  - **Multi-Stop Street Route:** Snap paths to real street networks (OSRM), drag stops on the map, configure **scheduled dwell pauses per stop** with live countdown, loop routes, and import/export `.gpx` tracks.
  - **360° Manual Joystick:** Real-time directional movement via pointer/touch or `WASD` / Arrow keys with speed presets (*Walk*, *Cycle*, *Drive*), continuous slider (2–120 km/h), and natural speed variation (±10%).
- **USB & Wireless (Wi-Fi) iOS Connectivity:** Automatic USB (`userspace` tunnel) and wireless Wi-Fi discovery/simulation on macOS via Apple CoreDevice (`remotepairingd` / `NativeRemotedTunnel`, no `sudo` required), plus cross-platform `RemotePairing` / `tunneld` and Android `adb` support.
- **Simultaneous Multi-Device Control:** Target one or multiple connected iOS/Android devices concurrently.
- **Persistent Favorites & JSON Backup:** Native atomic persistence in the OS application config directory (`favorites.json`) with JSON import/export.
- **Native macOS Menu Bar / System Tray:** Quick menu to open the window, pause/resume routes, restore original GPS, or quit cleanly.
- **Multi-Language & System Theme:** Automatic OS Light/Dark synchronization (with manual override) and 1-click localization in **Português (Brasil)**, **Español**, and **English (US)**.
- **Safe Lifecycle Management:** Strict coordinate & device-ID validation in Rust; automatically clears simulated GPS and terminates child processes on exit.

---

## Architecture

```mermaid
flowchart LR
  UI["React 19 + MapLibre GL (TypeScript + Tailwind v4)"] <-->|"Typed Tauri IPC"| Core["Rust Core (Tauri v2: Validation, Tray, Storage)"]
  Core <-->|"Async JSON-RPC (stdin / stdout)"| Bridge["Python Sidecar (gps_bridge.py)"]
  Bridge -->|"Persistent DVT (Userspace / Tunneld)"| iOS["iOS 16 - 17+ Devices (pymobiledevice3)"]
  Bridge -->|"ADB Geo Fix"| Android["Android Devices / Emulators (adb)"]
```

---

## Prerequisites

- **Node.js** `20+` and **npm**
- **Rust** (`rustup` stable toolchain)
- **Python** `3.11+`
- **Platform notes for physical iOS devices:**
  - Enable **Developer Mode** on the iPhone/iPad (*Settings → Privacy & Security → Developer Mode*).
  - **Windows only:** Install *Apple Devices* / *iTunes* so `usbmuxd` USB drivers are present.
  - **Linux only:** Install and start `usbmuxd` (`sudo apt install usbmuxd`).

---

## Development Setup

1. **Install frontend dependencies:**
   ```bash
   npm install
   ```

2. **Set up the Python sidecar environment (required for physical iPhones/iPads):**
   ```bash
   python3 -m venv sidecar/.venv
   source sidecar/.venv/bin/activate   # Windows: sidecar\.venv\Scripts\activate
   pip install -r sidecar/requirements.txt
   ```
   > Modern `pymobiledevice3` automatically establishes a no-root userspace tunnel on iOS 17.4+. If needed on older versions, you can also run `sudo sidecar/.venv/bin/pymobiledevice3 remote tunneld`.

3. **Run the native desktop application:**
   ```bash
   npm run tauri dev
   ```

---

## Production Build

### macOS (Signed `.app` + Clean `.dmg` Installer)
Run the automated build script, which bundles the standalone Python sidecar with `Entitlements.plist`, builds `PinPoint GPS.app`, validates sidecar health, and packages the Retina `.dmg` installer:
```bash
./scripts/build_macos.sh
```

### Cross-Platform Manual Build (Windows / Linux / macOS)
1. Bundle the Python sidecar into a standalone executable via PyInstaller:
   ```bash
   ./sidecar/build_sidecar.sh
   ```
2. Build the native installer (`.dmg` / `.app` on macOS, `.msi` / `.exe` on Windows, `.AppImage` / `.deb` on Linux):
   ```bash
   npm run tauri build
   ```

---

## License & Attribution

Licensed under the **Apache License, Version 2.0** (see [LICENSE](./LICENSE)).
Redistributions and derivative works must preserve the attribution notice in [NOTICE](./NOTICE) pursuant to Section 4(d) of the License.
