import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { ListDevicesResponse, LocationResponse, SavedPlace } from "./types";

const LS_FAVORITES_KEY = "pinpoint_favorites";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function apiListDevices(): Promise<ListDevicesResponse> {
  if (!isTauriRuntime()) {
    return {
      ok: true,
      devices: [
        {
          id: "mock:web-iphone",
          raw_id: "web-iphone",
          name: "iPhone 17 Pro — Preview 1",
          platform: "mock",
          connection: "USB",
          status: "ready",
        },
        {
          id: "mock:web-ipad",
          raw_id: "web-ipad",
          name: "iPad Pro — Preview 2",
          platform: "mock",
          connection: "Wi-Fi",
          status: "ready",
        },
      ],
      capabilities: {
        ok: true,
        os: "web",
        python: "browser-fallback",
        pymobiledevice3_installed: false,
        adb_installed: false,
        active_spoof_count: 0,
      },
    };
  }

  return await invoke<ListDevicesResponse>("list_devices");
}

export async function apiSetLocationMulti(
  deviceIds: string[],
  lat: number,
  lng: number
): Promise<LocationResponse> {
  if (deviceIds.length === 0) {
    return { ok: false, error: "No device selected" };
  }

  if (!isTauriRuntime()) {
    return {
      ok: true,
      device_id: deviceIds.join(","),
      lat,
      lng,
      mode: "browser-mock",
      message: `${lat.toFixed(6)}, ${lng.toFixed(6)} (${deviceIds.length})`,
    };
  }

  if (deviceIds.length === 1) {
    return await invoke<LocationResponse>("set_location", {
      deviceId: deviceIds[0],
      lat,
      lng,
    });
  }

  return await invoke<LocationResponse>("set_location_multi", {
    deviceIds,
    lat,
    lng,
  });
}

export async function apiClearLocationMulti(deviceIds?: string[]): Promise<LocationResponse> {
  if (!isTauriRuntime()) {
    return { ok: true };
  }

  if (!deviceIds || deviceIds.length === 0 || deviceIds.length > 1) {
    // Clearing with null clears all active sessions cleanly in GPSBridge
    return await invoke<LocationResponse>("clear_location", {
      deviceId: null,
    });
  }

  return await invoke<LocationResponse>("clear_location", {
    deviceId: deviceIds[0],
  });
}

export async function apiGetFavoritesStorageInfo(): Promise<string> {
  if (!isTauriRuntime()) {
    return "Browser localStorage (pinpoint_favorites)";
  }
  try {
    return await invoke<string>("get_favorites_path");
  } catch {
    return "localStorage";
  }
}

export async function apiLoadFavorites(fallbackPresets: SavedPlace[]): Promise<SavedPlace[]> {
  if (isTauriRuntime()) {
    try {
      const diskData = await invoke<SavedPlace[] | null>("load_favorites");
      if (Array.isArray(diskData)) {
        return diskData;
      }
    } catch {
      // fallback below
    }
  }

  try {
    const raw = localStorage.getItem(LS_FAVORITES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedPlace[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }

  return fallbackPresets;
}

export async function apiSaveFavorites(places: SavedPlace[]): Promise<void> {
  try {
    localStorage.setItem(LS_FAVORITES_KEY, JSON.stringify(places));
  } catch {
    // ignore
  }

  if (isTauriRuntime()) {
    try {
      await invoke<string>("save_favorites", { favorites: places });
    } catch {
      // ignore
    }
  }
}

export async function subscribeTrayEvents(handlers: {
  onToggleRoute: () => void;
  onRestoreGps: () => void;
}): Promise<UnlistenFn[]> {
  if (!isTauriRuntime()) return [];

  const u1 = await listen("tray://toggle-route", () => handlers.onToggleRoute());
  const u2 = await listen("tray://restore-gps", () => handlers.onRestoreGps());
  return [u1, u2];
}
