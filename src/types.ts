export type SimulationMode = "fixed" | "route" | "joystick";

export type ThemePreference = "system" | "light" | "dark";

export type LocaleCode = "pt-BR" | "es" | "en";

export type MapStyleId = "vector-auto" | "vector-liberty" | "osm-standard" | "satellite";

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface RouteStop {
  id: string;
  coords: Coordinates;
  label?: string;
  pauseSec: number;
}

export interface ResolvedAddress {
  title: string;
  subtitle: string;
}

export interface CameraCommand {
  coords: Coordinates;
  zoom?: number;
  seq: number;
}

export interface SearchSuggestion {
  id: string;
  title: string;
  subtitle: string;
  coords: Coordinates;
  isCoordinate?: boolean;
}

export interface DeviceInfo {
  id: string;
  raw_id: string;
  name: string;
  platform: "ios" | "android" | "mock";
  connection: string;
  status: "ready" | "warning" | "error";
  note?: string;
}

export interface BridgeCapabilities {
  ok: boolean;
  os: string;
  python: string;
  pymobiledevice3_installed: boolean;
  adb_installed: boolean;
  active_spoof_count: number;
}

export interface ListDevicesResponse {
  ok: boolean;
  devices: DeviceInfo[];
  capabilities?: BridgeCapabilities;
  error?: string;
}

export interface LocationResponse {
  ok: boolean;
  device_id?: string;
  lat?: number;
  lng?: number;
  mode?: string;
  message?: string;
  error?: string;
}

export interface SavedPlace {
  id: string;
  name: string;
  coords: Coordinates;
  createdAt: string;
}
