import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Bike,
  Bookmark,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  Crosshair,
  Download,
  FastForward,
  FolderOpen,
  Footprints,
  Laptop,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Route,
  Smartphone,
  Sun,
  Timer,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { MapView } from "./components/MapView";
import { Joystick } from "./components/Joystick";
import { SearchBox } from "./components/SearchBox";
import { FlagBR, FlagES, FlagUS } from "./components/Flags";
import {
  apiClearLocationMulti,
  apiGetFavoritesStorageInfo,
  apiListDevices,
  apiLoadFavorites,
  apiSaveFavorites,
  apiSetLocationMulti,
  subscribeTrayEvents,
} from "./api";
import { detectDefaultLocale, TRANSLATIONS, type Translations } from "./i18n";
import type {
  CameraCommand,
  Coordinates,
  DeviceInfo,
  LocaleCode,
  MapStyleId,
  ResolvedAddress,
  RouteStop,
  SavedPlace,
  SearchSuggestion,
  SimulationMode,
  ThemePreference,
} from "./types";
import {
  distanceMeters,
  exportToGpx,
  fetchStreetGeometry,
  interpolateCoords,
  mapStopsToGeometryVertices,
  moveByBearing,
  parseGpx,
  recommendedCooldownMinutes,
  routeDistanceMeters,
} from "./utils/geo";
import { reverseGeocode } from "./utils/geocoder";

const DEFAULT_START: Coordinates = { lat: -23.561414, lng: -46.655881 }; // Av. Paulista, SP
const PAUSE_OPTIONS = [0, 5, 15, 30, 60, 120];

const PRESET_PLACES: SavedPlace[] = [
  {
    id: "sp-paulista",
    name: "Av. Paulista, São Paulo",
    coords: { lat: -23.561414, lng: -46.655881 },
    createdAt: "Preset",
  },
  {
    id: "sp-ibirapuera",
    name: "Parque Ibirapuera, São Paulo",
    coords: { lat: -23.587416, lng: -46.657634 },
    createdAt: "Preset",
  },
  {
    id: "rj-ipanema",
    name: "Ipanema, Rio de Janeiro",
    coords: { lat: -22.98645, lng: -43.205995 },
    createdAt: "Preset",
  },
  {
    id: "ny-central-park",
    name: "Central Park, New York",
    coords: { lat: 40.782865, lng: -73.965355 },
    createdAt: "Preset",
  },
  {
    id: "madrid-retiro",
    name: "Parque del Retiro, Madrid",
    coords: { lat: 40.41526, lng: -3.6845 },
    createdAt: "Preset",
  },
];

type StatusRecord =
  | { kind: "ready" }
  | { kind: "selected"; detail: string }
  | { kind: "applied"; detail: string }
  | { kind: "stopped" }
  | { kind: "saved" }
  | { kind: "routeFinished" }
  | { kind: "gpxImported"; count: number }
  | { kind: "gpxExported"; count: number }
  | { kind: "gpxInvalid" }
  | { kind: "noDevice" }
  | { kind: "error"; detail: string };

function formatStatus(
  status: StatusRecord,
  t: Translations
): { text: string; tone: "info" | "ok" | "error" } {
  switch (status.kind) {
    case "ready":
      return { text: t.readyPrompt, tone: "info" };
    case "selected":
      return { text: `${t.selectedPlace}: ${status.detail}`, tone: "info" };
    case "applied":
      return { text: `${t.appliedLocation}: ${status.detail}`, tone: "ok" };
    case "stopped":
      return { text: t.simulationStopped, tone: "info" };
    case "saved":
      return { text: t.savedSuccess, tone: "ok" };
    case "routeFinished":
      return { text: t.routeFinished, tone: "ok" };
    case "gpxImported":
      return { text: `${t.gpxImported} (${status.count}).`, tone: "ok" };
    case "gpxExported":
      return { text: `${t.gpxExported} (${status.count}).`, tone: "ok" };
    case "gpxInvalid":
      return { text: t.gpxInvalid, tone: "error" };
    case "noDevice":
      return { text: t.noDeviceSelected, tone: "error" };
    case "error":
      return { text: status.detail, tone: "error" };
  }
}

function makeStop(coords: Coordinates, pauseSec = 0, label?: string): RouteStop {
  return {
    id: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    coords,
    label,
    pauseSec,
  };
}

export const App: React.FC = () => {
  // Theme
  const [themePref, setThemePref] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem("pinpoint_theme") as ThemePreference | null;
    return saved && ["system", "light", "dark"].includes(saved) ? saved : "system";
  });
  const [systemIsDark, setSystemIsDark] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false
  );

  // Language
  const [locale, setLocale] = useState<LocaleCode>(() => {
    const saved = localStorage.getItem("pinpoint_locale") as LocaleCode | null;
    return saved && ["pt-BR", "es", "en"].includes(saved) ? saved : detectDefaultLocale();
  });

  const t = TRANSLATIONS[locale];
  const effectiveDark = themePref === "system" ? systemIsDark : themePref === "dark";

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (e: MediaQueryListEvent) => setSystemIsDark(e.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", effectiveDark);
    localStorage.setItem("pinpoint_theme", themePref);
  }, [effectiveDark, themePref]);

  useEffect(() => {
    document.documentElement.lang = locale;
    localStorage.setItem("pinpoint_locale", locale);
  }, [locale]);

  // Multi-Device state
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([]);
  const [refreshingDevices, setRefreshingDevices] = useState(false);

  // Map & Fixed Point state
  const [mapStyle, setMapStyle] = useState<MapStyleId>("vector-auto");
  const [followCurrent, setFollowCurrent] = useState<boolean>(false);
  const [cameraCommand, setCameraCommand] = useState<CameraCommand | null>(null);
  const [mode, setMode] = useState<SimulationMode>("fixed");
  const [currentLocation, setCurrentLocation] = useState<Coordinates>(DEFAULT_START);
  const [targetLocation, setTargetLocation] = useState<Coordinates>({
    lat: -23.55652,
    lng: -46.66211,
  });
  const [resolvedAddress, setResolvedAddress] = useState<ResolvedAddress | null>(null);
  const [resolvingAddr, setResolvingAddr] = useState<boolean>(false);
  const [selectedPlaceName, setSelectedPlaceName] = useState<string>("");
  const [isSpoofing, setIsSpoofing] = useState(false);

  // Editable Lat/Lng buffers
  const [latInput, setLatInput] = useState<string>(targetLocation.lat.toFixed(6));
  const [lngInput, setLngInput] = useState<string>(targetLocation.lng.toFixed(6));

  useEffect(() => {
    setLatInput(targetLocation.lat.toFixed(6));
    setLngInput(targetLocation.lng.toFixed(6));
  }, [targetLocation]);

  // Route & Scheduled Stop Pauses state
  const [routeStops, setRouteStops] = useState<RouteStop[]>([makeStop(DEFAULT_START, 0)]);
  const [defaultPauseSec, setDefaultPauseSec] = useState<number>(0);
  const [showStopsList, setShowStopsList] = useState<boolean>(false);
  const [routeGeometry, setRouteGeometry] = useState<Coordinates[]>([DEFAULT_START]);
  const [snapToStreets, setSnapToStreets] = useState<boolean>(true);
  const [routingLoading, setRoutingLoading] = useState<boolean>(false);
  const [routeProgressPct, setRouteProgressPct] = useState<number>(0);
  const [dwellCountdown, setDwellCountdown] = useState<{
    stopNumber: number;
    remainingSec: number;
  } | null>(null);

  // Movement controls
  const [speedKmh, setSpeedKmh] = useState<number>(16);
  const [naturalJitter, setNaturalJitter] = useState<boolean>(true);
  const [routeRunning, setRouteRunning] = useState<boolean>(false);
  const [loopRoute, setLoopRoute] = useState<boolean>(false);

  // Cooldown & localized status
  const [cooldownSec, setCooldownSec] = useState<number>(0);
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [status, setStatus] = useState<StatusRecord>({ kind: "ready" });

  // Favorites & Recents
  const [showSavedPopover, setShowSavedPopover] = useState(false);
  const [savedTab, setSavedTab] = useState<"favorites" | "recents">("favorites");
  const [favorites, setFavorites] = useState<SavedPlace[]>(PRESET_PLACES);
  const [favoritesLoaded, setFavoritesLoaded] = useState(false);
  const [storagePathInfo, setStoragePathInfo] = useState<string>("");
  const [addingFavorite, setAddingFavorite] = useState(false);
  const [favoriteDraftName, setFavoriteDraftName] = useState("");
  const [history, setHistory] = useState<SavedPlace[]>([]);

  // Refs
  const currentLocRef = useRef<Coordinates>(currentLocation);
  currentLocRef.current = currentLocation;

  const reverseAbortRef = useRef<AbortController | null>(null);
  const joystickVecRef = useRef<{ bearingDeg: number; magnitude: number }>({
    bearingDeg: 0,
    magnitude: 0,
  });
  const routeProgressRef = useRef<{
    segIndex: number;
    segMeters: number;
    traveledMeters: number;
    pausedVertices: Set<number>;
  }>({
    segIndex: 0,
    segMeters: 0,
    traveledMeters: 0,
    pausedVertices: new Set(),
  });
  const dwellRemainingMsRef = useRef<number>(0);
  const gpxInputRef = useRef<HTMLInputElement | null>(null);
  const favImportInputRef = useRef<HTMLInputElement | null>(null);
  const savedPopoverRef = useRef<HTMLDivElement | null>(null);

  const stopCoordsList = useMemo(() => routeStops.map((s) => s.coords), [routeStops]);

  const flyTo = useCallback((coords: Coordinates, zoom?: number) => {
    setFollowCurrent(false);
    setCameraCommand((prev) => ({
      coords,
      zoom,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  // Reverse geocoding helper for clicked/dragged coordinates
  const lookupReverseAddress = useCallback(
    (coords: Coordinates) => {
      reverseAbortRef.current?.abort();
      const controller = new AbortController();
      reverseAbortRef.current = controller;
      setResolvingAddr(true);

      reverseGeocode(coords, locale, controller.signal)
        .then((addr) => {
          if (controller.signal.aborted) return;
          setResolvedAddress(addr);
          if (addr?.title) {
            setSelectedPlaceName(addr.title);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setResolvedAddress(null);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setResolvingAddr(false);
          }
        });
    },
    [locale]
  );

  // Resolve initial target address once on mount
  useEffect(() => {
    lookupReverseAddress(targetLocation);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load persisted favorites
  useEffect(() => {
    void (async () => {
      const [loaded, pathStr] = await Promise.all([
        apiLoadFavorites(PRESET_PLACES),
        apiGetFavoritesStorageInfo(),
      ]);
      setFavorites(loaded);
      setStoragePathInfo(pathStr);
      setFavoritesLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!favoritesLoaded) return;
    void apiSaveFavorites(favorites);
  }, [favorites, favoritesLoaded]);

  // Recompute street geometry when route stops change
  const stopCoordsSignature = useMemo(
    () => stopCoordsList.map((c) => `${c.lat},${c.lng}`).join("|"),
    [stopCoordsList]
  );

  useEffect(() => {
    routeProgressRef.current = {
      segIndex: 0,
      segMeters: 0,
      traveledMeters: 0,
      pausedVertices: new Set(),
    };
    dwellRemainingMsRef.current = 0;
    setDwellCountdown(null);
    setRouteProgressPct(0);

    if (!snapToStreets || stopCoordsList.length < 2 || stopCoordsList.length > 25) {
      setRouteGeometry(stopCoordsList);
      setRoutingLoading(false);
      return;
    }

    const controller = new AbortController();
    setRoutingLoading(true);

    fetchStreetGeometry(stopCoordsList, controller.signal)
      .then((streetPts) => {
        if (!controller.signal.aborted) {
          setRouteGeometry(streetPts && streetPts.length >= 2 ? streetPts : stopCoordsList);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRouteGeometry(stopCoordsList);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setRoutingLoading(false);
        }
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopCoordsSignature, snapToStreets]);

  // Map vertices -> stop index for scheduled stop pauses
  const vertexToStopMap = useMemo(
    () => mapStopsToGeometryVertices(stopCoordsList, routeGeometry),
    [stopCoordsList, routeGeometry]
  );

  // Dismiss saved popover on outside click
  useEffect(() => {
    if (!showSavedPopover) return;
    const onDown = (e: PointerEvent) => {
      if (savedPopoverRef.current && !savedPopoverRef.current.contains(e.target as Node)) {
        setShowSavedPopover(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [showSavedPopover]);

  const loadDevices = useCallback(async () => {
    setRefreshingDevices(true);
    try {
      const res = await apiListDevices();
      if (res.ok) {
        setDevices(res.devices);
        if (res.devices.length === 0) {
          setSelectedDeviceIds([]);
        } else {
          setSelectedDeviceIds((prev) => {
            const validPrev = prev.filter((id) => res.devices.some((d) => d.id === id));
            const physical = res.devices.find((d) => d.platform !== "mock");
            if (
              (validPrev.length === 0 ||
                (validPrev.length === 1 && validPrev[0].startsWith("mock:"))) &&
              physical
            ) {
              return [physical.id];
            }
            return validPrev.length > 0 ? validPrev : [res.devices[0].id];
          });
        }
      }
    } catch (err) {
      setStatus({ kind: "error", detail: String(err) });
    } finally {
      setRefreshingDevices(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  // Cooldown ticker
  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const applyCoordinates = useCallback(
    async (coords: Coordinates, recordHistoryLabel?: string) => {
      if (selectedDeviceIds.length === 0) {
        setStatus({ kind: "noDevice" });
        return false;
      }

      try {
        const res = await apiSetLocationMulti(selectedDeviceIds, coords.lat, coords.lng);
        if (!res.ok) {
          setStatus({ kind: "error", detail: res.error || "Error" });
          return false;
        }

        setCurrentLocation(coords);
        setIsSpoofing(true);
        const suffix = selectedDeviceIds.length > 1 ? ` ×${selectedDeviceIds.length}` : "";
        setStatus({
          kind: "applied",
          detail: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}${suffix}`,
        });

        if (recordHistoryLabel) {
          setHistory((prev) => [
            {
              id: `${Date.now()}`,
              name: recordHistoryLabel,
              coords,
              createdAt: new Date().toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              }),
            },
            ...prev.slice(0, 24),
          ]);
        }
        return true;
      } catch (err) {
        setStatus({ kind: "error", detail: String(err) });
        return false;
      }
    },
    [selectedDeviceIds]
  );

  // Restore real GPS
  const handleStopSimulation = useCallback(async () => {
    setRouteRunning(false);
    dwellRemainingMsRef.current = 0;
    setDwellCountdown(null);
    joystickVecRef.current = { bearingDeg: 0, magnitude: 0 };
    try {
      const res = await apiClearLocationMulti(selectedDeviceIds);
      setIsSpoofing(false);
      if (res.ok) {
        setStatus({ kind: "stopped" });
      } else {
        setStatus({ kind: "error", detail: res.error || "Error" });
      }
    } catch (err) {
      setStatus({ kind: "error", detail: String(err) });
    }
  }, [selectedDeviceIds]);

  // macOS Menu Bar / System Tray listeners
  useEffect(() => {
    let unlisteners: Array<() => void> = [];
    void subscribeTrayEvents({
      onToggleRoute: () => {
        setMode("route");
        setRouteRunning((prev) => !prev);
      },
      onRestoreGps: () => {
        setRouteRunning(false);
        dwellRemainingMsRef.current = 0;
        setDwellCountdown(null);
        setIsSpoofing(false);
        setStatus({ kind: "stopped" });
      },
    }).then((fns) => {
      unlisteners = fns;
    });

    return () => {
      for (const fn of unlisteners) fn();
    };
  }, []);

  // Append a route stop and resolve its street name in background
  const appendRouteStop = useCallback(
    (coords: Coordinates, knownLabel?: string) => {
      const newStop = makeStop(coords, defaultPauseSec, knownLabel);
      setRouteStops((prev) => [...prev, newStop]);

      if (!knownLabel) {
        void reverseGeocode(coords, locale).then((addr) => {
          if (addr?.title) {
            setRouteStops((prev) =>
              prev.map((s) => (s.id === newStop.id ? { ...s, label: addr.title } : s))
            );
          }
        });
      }
    },
    [defaultPauseSec, locale]
  );

  // Map interactions
  const handleMapClick = useCallback(
    (coords: Coordinates) => {
      if (mode === "fixed") {
        setTargetLocation(coords);
        setSelectedPlaceName("");
        lookupReverseAddress(coords);
      } else if (mode === "route") {
        appendRouteStop(coords);
      } else if (mode === "joystick") {
        void applyCoordinates(coords, `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`);
      }
    },
    [mode, lookupReverseAddress, appendRouteStop, applyCoordinates]
  );

  const handleStopDrag = useCallback(
    (idx: number, coords: Coordinates) => {
      setRouteStops((prev) =>
        prev.map((s, i) => (i === idx ? { ...s, coords, label: undefined } : s))
      );
      void reverseGeocode(coords, locale).then((addr) => {
        if (addr?.title) {
          setRouteStops((prev) =>
            prev.map((s, i) => (i === idx ? { ...s, label: addr.title } : s))
          );
        }
      });
    },
    [locale]
  );

  // Commit manual Lat/Lng edits
  const commitManualLatLng = () => {
    const parsedLat = Number(latInput.replace(",", "."));
    const parsedLng = Number(lngInput.replace(",", "."));
    if (
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng) &&
      parsedLat >= -90 &&
      parsedLat <= 90 &&
      parsedLng >= -180 &&
      parsedLng <= 180
    ) {
      const next = {
        lat: Number(parsedLat.toFixed(6)),
        lng: Number(parsedLng.toFixed(6)),
      };
      setTargetLocation(next);
      lookupReverseAddress(next);
      flyTo(next);
    } else {
      setLatInput(targetLocation.lat.toFixed(6));
      setLngInput(targetLocation.lng.toFixed(6));
    }
  };

  // Search selection
  const handleSearchSelect = useCallback(
    (item: SearchSuggestion) => {
      setTargetLocation(item.coords);
      setSelectedPlaceName(item.title);
      setResolvedAddress({ title: item.title, subtitle: item.subtitle });
      if (mode === "route") {
        appendRouteStop(item.coords, item.title);
      }
      flyTo(item.coords, 16);
      setStatus({ kind: "selected", detail: item.title });
    },
    [appendRouteStop, flyTo, mode]
  );

  const handleSelectSavedPlace = (place: SavedPlace) => {
    setTargetLocation(place.coords);
    setSelectedPlaceName(place.name);
    setResolvedAddress({ title: place.name, subtitle: "" });
    if (mode === "route") {
      appendRouteStop(place.coords, place.name);
    } else {
      setMode("fixed");
    }
    setShowSavedPopover(false);
    flyTo(place.coords, 15.5);
    setStatus({ kind: "selected", detail: place.name });
  };

  // Apply Fixed Point
  const handleApplyFixed = async () => {
    const dest = targetLocation;
    const jumpKm = distanceMeters(currentLocation, dest) / 1000;
    const label =
      selectedPlaceName ||
      resolvedAddress?.title ||
      `${dest.lat.toFixed(4)}, ${dest.lng.toFixed(4)}`;
    const ok = await applyCoordinates(dest, label);
    if (ok) {
      const recMinutes = recommendedCooldownMinutes(jumpKm);
      if (recMinutes > 0) {
        setCooldownSec(recMinutes * 60);
      }
      if (routeStops.length <= 1) {
        setRouteStops([makeStop(dest, 0, label)]);
      }
    }
  };

  const totalRouteMeters = useMemo(() => routeDistanceMeters(routeGeometry), [routeGeometry]);
  const totalRouteKm = totalRouteMeters / 1000;
  const totalPlannedPauseSec = useMemo(
    () => routeStops.slice(1).reduce((acc, s) => acc + (s.pauseSec || 0), 0),
    [routeStops]
  );

  // Route movement loop (500ms) with Scheduled Stop Pauses
  useEffect(() => {
    if (!routeRunning || mode !== "route" || routeGeometry.length < 2) return;

    const TICK_MS = 500;
    const timer = window.setInterval(() => {
      // 1. Handle active scheduled stop pause countdown
      if (dwellRemainingMsRef.current > 0) {
        dwellRemainingMsRef.current = Math.max(0, dwellRemainingMsRef.current - TICK_MS);
        const remSec = Math.ceil(dwellRemainingMsRef.current / 1000);
        setDwellCountdown((prev) =>
          prev ? (remSec > 0 ? { ...prev, remainingSec: remSec } : null) : null
        );
        return;
      }

      const jitterFactor = naturalJitter ? 0.9 + Math.random() * 0.2 : 1.0;
      const metersPerSec = (speedKmh / 3.6) * jitterFactor;
      let stepMeters = metersPerSec * (TICK_MS / 1000);

      let { segIndex, segMeters, traveledMeters } = routeProgressRef.current;
      const { pausedVertices } = routeProgressRef.current;

      while (stepMeters > 0 && segIndex < routeGeometry.length - 1) {
        const a = routeGeometry[segIndex];
        const b = routeGeometry[segIndex + 1];
        const segLen = Math.max(0.1, distanceMeters(a, b));
        const remaining = segLen - segMeters;

        if (stepMeters < remaining) {
          segMeters += stepMeters;
          traveledMeters += stepMeters;
          stepMeters = 0;
        } else {
          stepMeters -= remaining;
          traveledMeters += remaining;
          segIndex += 1;
          segMeters = 0;

          // Check if reached vertex corresponds to a stop with a scheduled pause
          const stopIdx = vertexToStopMap.get(segIndex);
          const isFinalVertex = segIndex >= routeGeometry.length - 1;
          if (
            stopIdx !== undefined &&
            !pausedVertices.has(segIndex) &&
            (!isFinalVertex || loopRoute)
          ) {
            const pauseSec = routeStops[stopIdx]?.pauseSec ?? 0;
            if (pauseSec > 0) {
              pausedVertices.add(segIndex);
              dwellRemainingMsRef.current = pauseSec * 1000;
              setDwellCountdown({ stopNumber: stopIdx + 1, remainingSec: pauseSec });
              stepMeters = 0;
              break;
            }
          }
        }
      }

      if (segIndex >= routeGeometry.length - 1 && dwellRemainingMsRef.current <= 0) {
        const lastPt = routeGeometry[routeGeometry.length - 1];
        void applyCoordinates(lastPt);
        routeProgressRef.current = {
          segIndex: 0,
          segMeters: 0,
          traveledMeters: 0,
          pausedVertices: new Set(),
        };
        if (loopRoute) {
          setRouteProgressPct(0);
        } else {
          setRouteProgressPct(100);
          setRouteRunning(false);
          setStatus({ kind: "routeFinished" });
        }
        return;
      }

      routeProgressRef.current = { segIndex, segMeters, traveledMeters, pausedVertices };
      if (totalRouteMeters > 0) {
        setRouteProgressPct(Math.min(99, Math.round((traveledMeters / totalRouteMeters) * 100)));
      }

      const a = routeGeometry[Math.min(segIndex, routeGeometry.length - 1)];
      const b = routeGeometry[Math.min(segIndex + 1, routeGeometry.length - 1)];
      const segLen = Math.max(0.1, distanceMeters(a, b));
      const nextPos = segIndex >= routeGeometry.length - 1 ? a : interpolateCoords(a, b, segMeters / segLen);
      void applyCoordinates(nextPos);
    }, TICK_MS);

    return () => window.clearInterval(timer);
  }, [
    routeRunning,
    mode,
    routeGeometry,
    routeStops,
    vertexToStopMap,
    totalRouteMeters,
    speedKmh,
    naturalJitter,
    loopRoute,
    applyCoordinates,
  ]);

  // Joystick movement loop (350ms)
  useEffect(() => {
    if (mode !== "joystick") return;
    const TICK_MS = 350;

    const timer = window.setInterval(() => {
      const { bearingDeg, magnitude } = joystickVecRef.current;
      if (magnitude <= 0.02) return;

      const jitterFactor = naturalJitter ? 0.9 + Math.random() * 0.2 : 1.0;
      const metersPerSec = (speedKmh / 3.6) * magnitude * jitterFactor;
      const distM = metersPerSec * (TICK_MS / 1000);
      const nextCoords = moveByBearing(currentLocRef.current, bearingDeg, distM);
      setFollowCurrent(true);
      void applyCoordinates(nextCoords);
    }, TICK_MS);

    return () => window.clearInterval(timer);
  }, [mode, speedKmh, naturalJitter, applyCoordinates]);

  // Favorites composer
  const openAddFavoriteComposer = () => {
    const coords = mode === "fixed" ? targetLocation : currentLocation;
    const suggested =
      selectedPlaceName ||
      resolvedAddress?.title ||
      `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`;
    setFavoriteDraftName(suggested);
    setAddingFavorite(true);
  };

  const confirmSaveFavorite = (e: React.FormEvent) => {
    e.preventDefault();
    const coords = mode === "fixed" ? targetLocation : currentLocation;
    const label =
      favoriteDraftName.trim() || `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`;
    setFavorites((prev) => [
      {
        id: `fav-${Date.now()}`,
        name: label,
        coords,
        createdAt: new Date().toLocaleDateString(),
      },
      ...prev,
    ]);
    setAddingFavorite(false);
    setStatus({ kind: "saved" });
  };

  const handleExportFavoritesJson = () => {
    const blob = new Blob([JSON.stringify(favorites, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pinpoint-favorites.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFavoritesJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "[]")) as SavedPlace[];
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (item) =>
              item &&
              typeof item.name === "string" &&
              item.coords &&
              Number.isFinite(item.coords.lat) &&
              Number.isFinite(item.coords.lng)
          );
          if (valid.length > 0) {
            setFavorites(valid);
            setStatus({ kind: "saved" });
          }
        }
      } catch {
        // ignore invalid json
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // GPX Export & Import
  const handleExportGpx = () => {
    const pts = routeGeometry.length >= 2 ? routeGeometry : [currentLocation];
    const xml = exportToGpx(pts, "PinPoint GPS Route");
    const blob = new Blob([xml], { type: "application/gpx+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pinpoint-route-${Date.now()}.gpx`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus({ kind: "gpxExported", count: pts.length });
  };

  const handleImportGpx = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      const pts = parseGpx(content);
      if (pts.length === 0) {
        setStatus({ kind: "gpxInvalid" });
        return;
      }
      setMode("route");
      if (pts.length > 25) {
        setSnapToStreets(false);
      }
      setRouteStops(pts.map((c, i) => makeStop(c, i === 0 ? 0 : defaultPauseSec)));
      flyTo(pts[0], 14);
      setStatus({ kind: "gpxImported", count: pts.length });
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleCopyCurrentCoords = async () => {
    const text = `${currentLocation.lat.toFixed(6)}, ${currentLocation.lng.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFlag(true);
      setTimeout(() => setCopiedFlag(false), 1500);
    } catch {
      // ignore
    }
  };

  const toggleDeviceSelection = (id: string) => {
    setSelectedDeviceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDefaultPauseChange = (newSec: number) => {
    setDefaultPauseSec(newSec);
    // Apply to existing stops (>0) that still had the old default
    setRouteStops((prev) =>
      prev.map((s, idx) => (idx === 0 ? s : { ...s, pauseSec: newSec }))
    );
  };

  const estimatedMinutes = useMemo(() => {
    if (totalRouteKm <= 0 || speedKmh <= 0) return 0;
    const travelMin = (totalRouteKm / speedKmh) * 60;
    return Math.ceil(travelMin + totalPlannedPauseSec / 60);
  }, [totalRouteKm, speedKmh, totalPlannedPauseSec]);

  const jumpDistKm = distanceMeters(currentLocation, targetLocation) / 1000;
  const renderedStatus = formatStatus(status, t);

  const formatCooldown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F5F5F7] text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
      {/* PAINEL LATERAL FIXO */}
      <aside className="flex h-full w-[340px] shrink-0 flex-col border-r border-zinc-200/90 bg-[#F5F5F7] dark:border-zinc-800 dark:bg-[#18181B]">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#007AFF] text-white shadow-2xs">
              <MapPin className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-[13px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                {t.appName}
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    isSpoofing ? "bg-[#007AFF]" : "bg-zinc-400 dark:bg-zinc-500"
                  }`}
                />
                <span className="truncate">
                  {isSpoofing ? t.statusSimulating : t.statusRealGps}
                </span>
              </div>
            </div>
          </div>

          {/* Idioma (Bandeiras BR / ES / US) + Tema */}
          <div className="flex shrink-0 items-center gap-1.5">
            <div
              role="group"
              aria-label={t.languageLabel}
              className="flex items-center rounded-md border border-zinc-300/80 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-800"
            >
              <button
                type="button"
                title="Português (Brasil)"
                aria-label="Português (Brasil)"
                onClick={() => setLocale("pt-BR")}
                className={`rounded px-1 py-1 transition ${
                  locale === "pt-BR"
                    ? "bg-zinc-200/90 shadow-2xs dark:bg-zinc-700"
                    : "opacity-55 hover:opacity-100"
                }`}
              >
                <FlagBR className="h-3 w-4" />
              </button>
              <button
                type="button"
                title="Español"
                aria-label="Español"
                onClick={() => setLocale("es")}
                className={`rounded px-1 py-1 transition ${
                  locale === "es"
                    ? "bg-zinc-200/90 shadow-2xs dark:bg-zinc-700"
                    : "opacity-55 hover:opacity-100"
                }`}
              >
                <FlagES className="h-3 w-4" />
              </button>
              <button
                type="button"
                title="English (US)"
                aria-label="English (US)"
                onClick={() => setLocale("en")}
                className={`rounded px-1 py-1 transition ${
                  locale === "en"
                    ? "bg-zinc-200/90 shadow-2xs dark:bg-zinc-700"
                    : "opacity-55 hover:opacity-100"
                }`}
              >
                <FlagUS className="h-3 w-4" />
              </button>
            </div>

            <div
              role="group"
              aria-label={t.themeLabel}
              className="flex items-center rounded-md border border-zinc-300/80 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-800"
            >
              <button
                type="button"
                title={`${t.themeLabel}: ${t.themeSystem}`}
                onClick={() => setThemePref("system")}
                className={`rounded p-1 transition ${
                  themePref === "system"
                    ? "bg-zinc-200/90 text-zinc-900 dark:bg-zinc-700 dark:text-white"
                    : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                }`}
              >
                <Laptop className="h-3 w-3" />
              </button>
              <button
                type="button"
                title={`${t.themeLabel}: ${t.themeLight}`}
                onClick={() => setThemePref("light")}
                className={`rounded p-1 transition ${
                  themePref === "light"
                    ? "bg-zinc-200/90 text-zinc-900 dark:bg-zinc-700 dark:text-white"
                    : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                }`}
              >
                <Sun className="h-3 w-3" />
              </button>
              <button
                type="button"
                title={`${t.themeLabel}: ${t.themeDark}`}
                onClick={() => setThemePref("dark")}
                className={`rounded p-1 transition ${
                  themePref === "dark"
                    ? "bg-zinc-200/90 text-zinc-900 dark:bg-zinc-700 dark:text-white"
                    : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                }`}
              >
                <Moon className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
          {/* Seção: Controle Simultâneo Multi-Dispositivo */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                <Smartphone className="h-3.5 w-3.5" />
                <span>
                  {t.deviceSection} ({selectedDeviceIds.length} {t.activeCountSuffix})
                </span>
              </span>

              <div className="flex items-center gap-1">
                {devices.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allSelected = selectedDeviceIds.length === devices.length;
                      setSelectedDeviceIds(allSelected ? [devices[0].id] : devices.map((d) => d.id));
                    }}
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-[#007AFF] hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                  >
                    {t.selectAllDevices}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadDevices()}
                  title={t.refreshDevices}
                  className="rounded p-1 text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingDevices ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            <div className="max-h-28 divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-zinc-300/90 bg-white shadow-2xs dark:divide-zinc-800 dark:border-zinc-700/90 dark:bg-zinc-800/80">
              {devices.length === 0 ? (
                <div className="px-2.5 py-2 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                  {t.noDevicesFound}
                </div>
              ) : (
                devices.map((d) => {
                  const checked = selectedDeviceIds.includes(d.id);
                  return (
                    <label
                      key={d.id}
                      className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDeviceSelection(d.id)}
                          className="accent-[#007AFF]"
                        />
                        <span className="truncate font-medium text-zinc-800 dark:text-zinc-100">
                          {d.name}
                        </span>
                      </span>
                      <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500 dark:bg-zinc-700/70 dark:text-zinc-300">
                        {d.connection}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </section>

          {/* Segmented Control (Ponto Fixo | Rota | Joystick) */}
          <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-zinc-200/80 p-0.5 dark:bg-zinc-800">
            <button
              type="button"
              onClick={() => {
                setRouteRunning(false);
                setMode("fixed");
              }}
              className={`flex items-center justify-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs font-medium transition ${
                mode === "fixed"
                  ? "bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.modeFixed}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("route")}
              className={`flex items-center justify-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs font-medium transition ${
                mode === "route"
                  ? "bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              <Route className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.modeRoute}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRouteRunning(false);
                setMode("joystick");
              }}
              className={`flex items-center justify-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs font-medium transition ${
                mode === "joystick"
                  ? "bg-white text-zinc-900 shadow-2xs dark:bg-zinc-700 dark:text-white"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              <Compass className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.modeJoystick}</span>
            </button>
          </div>

          {/* MODO: PONTO FIXO */}
          {mode === "fixed" && (
            <section className="space-y-3 rounded-xl border border-zinc-200/90 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-800/45">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {t.destinationCoords}
                </span>
                <button
                  type="button"
                  onClick={openAddFavoriteComposer}
                  className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#007AFF] hover:underline dark:text-blue-400"
                >
                  <Plus className="h-3 w-3" />
                  {t.addFavoriteBtn}
                </button>
              </div>

              {/* Endereço identificado por Geocodificação Reversa */}
              {(resolvingAddr || resolvedAddress) && (
                <div className="rounded-lg border border-zinc-200/70 bg-zinc-50/90 px-2.5 py-2 dark:border-zinc-700/60 dark:bg-zinc-900/50">
                  {resolvingAddr ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>{t.resolvingAddress}</span>
                    </div>
                  ) : (
                    resolvedAddress && (
                      <div>
                        <div className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                          {resolvedAddress.title}
                        </div>
                        {resolvedAddress.subtitle && (
                          <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {resolvedAddress.subtitle}
                          </div>
                        )}
                      </div>
                    )
                  )}
                </div>
              )}

              {addingFavorite && (
                <form
                  onSubmit={confirmSaveFavorite}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 dark:border-zinc-700 dark:bg-zinc-900/70"
                >
                  <input
                    type="text"
                    autoFocus
                    value={favoriteDraftName}
                    onChange={(e) => setFavoriteDraftName(e.target.value)}
                    placeholder={t.favoriteNamePlaceholder}
                    className="min-w-0 flex-1 bg-transparent px-1.5 text-xs text-zinc-900 focus:outline-none dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    className="rounded bg-[#007AFF] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#0066D6]"
                  >
                    {t.saveBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddingFavorite(false)}
                    className="rounded px-1.5 py-1 text-[11px] text-zinc-500 hover:text-zinc-800 dark:text-zinc-400"
                  >
                    {t.cancelBtn}
                  </button>
                </form>
              )}

              {/* Coordenadas editáveis */}
              <div className="grid grid-cols-2 gap-2">
                <label className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-2.5 py-1.5 focus-within:border-[#007AFF] dark:border-zinc-700/70 dark:bg-zinc-900/60">
                  <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                    {t.latitude}
                  </span>
                  <input
                    type="text"
                    value={latInput}
                    onChange={(e) => setLatInput(e.target.value)}
                    onBlur={commitManualLatLng}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitManualLatLng();
                    }}
                    className="w-full bg-transparent apple-num text-xs font-medium tabular-nums text-zinc-900 focus:outline-none dark:text-zinc-100"
                  />
                </label>
                <label className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-2.5 py-1.5 focus-within:border-[#007AFF] dark:border-zinc-700/70 dark:bg-zinc-900/60">
                  <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                    {t.longitude}
                  </span>
                  <input
                    type="text"
                    value={lngInput}
                    onChange={(e) => setLngInput(e.target.value)}
                    onBlur={commitManualLatLng}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitManualLatLng();
                    }}
                    className="w-full bg-transparent apple-num text-xs font-medium tabular-nums text-zinc-900 focus:outline-none dark:text-zinc-100"
                  />
                </label>
              </div>

              {/* Distância e Espera sugerida */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-zinc-200/70 bg-zinc-50/70 px-2.5 py-1.5 dark:border-zinc-700/50 dark:bg-zinc-900/40">
                  <span className="block truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                    {t.jumpDistance}
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                    {jumpDistKm.toFixed(2)} km
                  </span>
                </div>
                <div className="rounded-lg border border-zinc-200/70 bg-zinc-50/70 px-2.5 py-1.5 dark:border-zinc-700/50 dark:bg-zinc-900/40">
                  <span className="block truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                    {t.suggestedCooldown}
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                    {recommendedCooldownMinutes(jumpDistKm)} {t.minutesShort}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleApplyFixed()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#007AFF] py-2 text-xs font-semibold text-white transition hover:bg-[#0066D6] active:scale-[0.99]"
              >
                <MapPin className="h-3.5 w-3.5" />
                {t.applyFixedAction}
              </button>
            </section>
          )}

          {/* MODO: ROTA MULTIPONTO + PAUSAS PROGRAMADAS */}
          {mode === "route" && (
            <section className="space-y-3 rounded-xl border border-zinc-200/90 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-800/45">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {t.routeTitle} ({routeStops.length}{" "}
                  {routeStops.length === 1 ? t.stopSingular : t.stopPlural})
                </span>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={routeStops.length <= 1}
                    onClick={() => {
                      setRouteRunning(false);
                      setRouteStops((prev) => prev.slice(0, -1));
                    }}
                    title={t.undoPoint}
                    className="rounded p-1 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-35 dark:text-zinc-400 dark:hover:bg-zinc-700/60 dark:hover:text-zinc-100"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={routeStops.length < 2}
                    onClick={() => {
                      setRouteRunning(false);
                      setRouteStops((prev) => [...prev].reverse());
                    }}
                    title={t.reverseRoute}
                    className="rounded p-1 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-35 dark:text-zinc-400 dark:hover:bg-zinc-700/60 dark:hover:text-zinc-100"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={routeStops.length <= 1}
                    onClick={() => {
                      setRouteRunning(false);
                      setRouteStops([makeStop(currentLocation, 0)]);
                    }}
                    title={t.clearRoute}
                    className="rounded p-1 text-zinc-500 transition hover:bg-zinc-100 hover:text-red-600 disabled:opacity-35 dark:text-zinc-400 dark:hover:bg-zinc-700/60 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {routeStops.length < 2 ? (
                <p className="rounded-lg bg-zinc-50 p-2.5 text-[11px] leading-relaxed text-zinc-500 dark:bg-zinc-900/60 dark:text-zinc-400">
                  {t.routeEmptyHint}
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-2.5 py-1.5 dark:border-zinc-700/70 dark:bg-zinc-900/60">
                      <span className="block truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                        {t.totalDistance}
                      </span>
                      <span className="text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {totalRouteKm.toFixed(2)} km
                      </span>
                    </div>
                    <div className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-2.5 py-1.5 dark:border-zinc-700/70 dark:bg-zinc-900/60">
                      <span className="block truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                        {t.estimatedTime}
                      </span>
                      <span className="text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        ~{estimatedMinutes} {t.minutesShort}
                      </span>
                    </div>
                  </div>

                  {/* Contagem regressiva ao vivo de Pausa na Parada */}
                  {dwellCountdown && (
                    <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-100/90 px-2.5 py-1.5 text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800/90 dark:text-zinc-200">
                      <span className="flex items-center gap-1.5 font-medium tabular-nums">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                        {t.waitingAtStop} #{dwellCountdown.stopNumber} ({dwellCountdown.remainingSec}
                        {t.secondsShort})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          dwellRemainingMsRef.current = 0;
                          setDwellCountdown(null);
                        }}
                        className="inline-flex items-center gap-0.5 font-semibold text-[#007AFF] hover:underline dark:text-blue-400"
                      >
                        <FastForward className="h-3 w-3" />
                        {t.skipWaitBtn}
                      </button>
                    </div>
                  )}

                  {(routeRunning || routeProgressPct > 0) && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
                      <div
                        style={{ width: `${routeProgressPct}%` }}
                        className="h-full bg-[#007AFF] transition-all duration-300"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Pausa padrão por parada */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
                  <Clock className="h-3.5 w-3.5 text-zinc-400" />
                  <span>{t.defaultPauseLabel}</span>
                </span>
                <select
                  value={defaultPauseSec}
                  onChange={(e) => handleDefaultPauseChange(Number(e.target.value))}
                  className="rounded-md border border-zinc-300/90 bg-zinc-50 px-2 py-1 text-xs font-medium text-zinc-800 focus:border-[#007AFF] focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  {PAUSE_OPTIONS.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec === 0 ? t.noPause : `${sec} ${t.secondsShort}`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Lista expansível de paradas com pausa individual */}
              {routeStops.length >= 2 && routeStops.length <= 30 && (
                <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/70 dark:border-zinc-700/60 dark:bg-zinc-900/40">
                  <button
                    type="button"
                    onClick={() => setShowStopsList((v) => !v)}
                    className="flex w-full items-center justify-between px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    <span>
                      {t.stopsListLabel} ({routeStops.length})
                    </span>
                    {showStopsList ? (
                      <ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                    )}
                  </button>

                  {showStopsList && (
                    <div className="max-h-40 divide-y divide-zinc-200/60 overflow-y-auto border-t border-zinc-200/70 dark:divide-zinc-800 dark:border-zinc-800">
                      {routeStops.map((stop, idx) => (
                        <div
                          key={stop.id}
                          className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => flyTo(stop.coords, 16)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[10px] font-semibold text-white dark:bg-zinc-600">
                              {idx + 1}
                            </span>
                            <span className="truncate text-zinc-700 dark:text-zinc-200">
                              {stop.label ||
                                `${stop.coords.lat.toFixed(4)}, ${stop.coords.lng.toFixed(4)}`}
                            </span>
                          </button>

                          {idx > 0 && (
                            <select
                              value={stop.pauseSec}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setRouteStops((prev) =>
                                  prev.map((s, i) => (i === idx ? { ...s, pauseSec: val } : s))
                                );
                              }}
                              className="rounded border border-zinc-300 bg-white px-1 py-0.5 text-[10px] tabular-nums text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                            >
                              {PAUSE_OPTIONS.map((sec) => (
                                <option key={sec} value={sec}>
                                  {sec === 0 ? "0s" : `${sec}s`}
                                </option>
                              ))}
                            </select>
                          )}

                          {routeStops.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setRouteStops((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="rounded p-0.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {routeStops.length <= 25 && (
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <span className="flex items-center gap-1.5">
                    <span>{t.snapToStreets}</span>
                    {routingLoading && <Loader2 className="h-3 w-3 animate-spin text-zinc-400" />}
                  </span>
                  <input
                    type="checkbox"
                    checked={snapToStreets}
                    onChange={(e) => setSnapToStreets(e.target.checked)}
                    className="accent-[#007AFF]"
                  />
                </label>
              )}

              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                <span>{t.loopRoute}</span>
                <input
                  type="checkbox"
                  checked={loopRoute}
                  onChange={(e) => setLoopRoute(e.target.checked)}
                  className="accent-[#007AFF]"
                />
              </label>

              <button
                type="button"
                disabled={routeGeometry.length < 2 || routingLoading}
                onClick={() => setRouteRunning((v) => !v)}
                className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  routeRunning
                    ? "bg-zinc-800 hover:bg-zinc-700 dark:bg-zinc-700 dark:hover:bg-zinc-600"
                    : "bg-[#007AFF] hover:bg-[#0066D6]"
                }`}
              >
                {routeRunning ? (
                  <>
                    <Pause className="h-3.5 w-3.5" /> {t.pauseRoute}
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" /> {t.startRoute}
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <input
                  ref={gpxInputRef}
                  type="file"
                  accept=".gpx,application/gpx+xml,text/xml"
                  onChange={handleImportGpx}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => gpxInputRef.current?.click()}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-300/90 bg-zinc-50 px-2 py-1.5 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.importGpx}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportGpx}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-300/90 bg-zinc-50 px-2 py-1.5 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.exportGpx}</span>
                </button>
              </div>
            </section>
          )}

          {/* MODO: JOYSTICK */}
          {mode === "joystick" && (
            <section className="rounded-xl border border-zinc-200/90 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-800/45">
              <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                {t.joystickTitle}
              </span>
              <Joystick
                enabled={mode === "joystick"}
                t={t}
                onVectorChange={(vec) => {
                  joystickVecRef.current = vec;
                }}
              />
            </section>
          )}

          {/* VELOCIDADE */}
          {(mode === "route" || mode === "joystick") && (
            <section className="space-y-2.5 rounded-xl border border-zinc-200/90 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-800/45">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                  {t.speedTitle}
                </span>
                <span className="apple-num font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {speedKmh} km/h
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setSpeedKmh(5)}
                  className={`flex flex-col items-center justify-center rounded-lg border py-1.5 text-[11px] transition ${
                    speedKmh === 5
                      ? "border-[#007AFF] bg-blue-50 text-[#007AFF] dark:bg-blue-950/50 dark:text-blue-400"
                      : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-400 dark:hover:text-zinc-200"
                  }`}
                >
                  <span className="flex items-center gap-1 font-medium">
                    <Footprints className="h-3 w-3" /> {t.speedWalk}
                  </span>
                  <span className="text-[10px] tabular-nums opacity-75">5 km/h</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSpeedKmh(16)}
                  className={`flex flex-col items-center justify-center rounded-lg border py-1.5 text-[11px] transition ${
                    speedKmh === 16
                      ? "border-[#007AFF] bg-blue-50 text-[#007AFF] dark:bg-blue-950/50 dark:text-blue-400"
                      : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-400 dark:hover:text-zinc-200"
                  }`}
                >
                  <span className="flex items-center gap-1 font-medium">
                    <Bike className="h-3 w-3" /> {t.speedBike}
                  </span>
                  <span className="text-[10px] tabular-nums opacity-75">16 km/h</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSpeedKmh(60)}
                  className={`flex flex-col items-center justify-center rounded-lg border py-1.5 text-[11px] transition ${
                    speedKmh === 60
                      ? "border-[#007AFF] bg-blue-50 text-[#007AFF] dark:bg-blue-950/50 dark:text-blue-400"
                      : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-400 dark:hover:text-zinc-200"
                  }`}
                >
                  <span className="flex items-center gap-1 font-medium">
                    <Car className="h-3 w-3" /> {t.speedCar}
                  </span>
                  <span className="text-[10px] tabular-nums opacity-75">60 km/h</span>
                </button>
              </div>

              <input
                type="range"
                min={2}
                max={120}
                value={speedKmh}
                onChange={(e) => setSpeedKmh(Number(e.target.value))}
                className="w-full accent-[#007AFF]"
              />

              <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>{t.naturalVariation}</span>
                <input
                  type="checkbox"
                  checked={naturalJitter}
                  onChange={(e) => setNaturalJitter(e.target.checked)}
                  className="accent-[#007AFF]"
                />
              </label>
            </section>
          )}
        </div>

        {/* Rodapé */}
        <div className="shrink-0 space-y-2.5 border-t border-zinc-200/90 bg-white/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-zinc-500 dark:text-zinc-400">{t.activeGpsLabel}</span>
            <button
              type="button"
              onClick={() => void handleCopyCurrentCoords()}
              title={t.copyCoords}
              className="inline-flex shrink-0 items-center gap-1 apple-num font-medium tabular-nums text-zinc-800 hover:text-[#007AFF] dark:text-zinc-200 dark:hover:text-blue-400"
            >
              <span>
                {currentLocation.lat.toFixed(6)}, {currentLocation.lng.toFixed(6)}
              </span>
              {copiedFlag ? (
                <Check className="h-3 w-3 text-emerald-600" />
              ) : (
                <Copy className="h-3 w-3 text-zinc-400" />
              )}
            </button>
          </div>

          {cooldownSec > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-zinc-200/90 bg-zinc-100/85 px-2.5 py-1.5 text-[11px] text-zinc-700 dark:border-zinc-700/80 dark:bg-zinc-800/80 dark:text-zinc-200">
              <span className="flex items-center gap-1.5 font-medium">
                <Timer className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                <span className="truncate">{t.cooldownActive}</span>
              </span>
              <span className="apple-num font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatCooldown(cooldownSec)}
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={!isSpoofing && !routeRunning}
            onClick={() => void handleStopSimulation()}
            className={`flex w-full items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium transition ${
              isSpoofing || routeRunning
                ? "border-zinc-300 bg-white text-zinc-800 shadow-2xs hover:bg-zinc-100 active:bg-zinc-200/70 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
                : "cursor-not-allowed border-zinc-200/80 bg-zinc-100/70 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-800/40 dark:text-zinc-500"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t.restoreRealGps}</span>
          </button>

          <p
            className={`line-clamp-2 text-[11px] leading-snug ${
              renderedStatus.tone === "error"
                ? "text-zinc-700 font-medium dark:text-zinc-300"
                : "text-zinc-500 dark:text-zinc-400"
            }`}
          >
            {renderedStatus.text}
          </p>
        </div>
      </aside>

      {/* ÁREA DO MAPA */}
      <main className="relative h-full min-w-0 flex-1">
        <MapView
          currentLocation={currentLocation}
          targetLocation={targetLocation}
          stops={stopCoordsList}
          routeGeometry={routeGeometry}
          mode={mode}
          effectiveDark={effectiveDark}
          mapStyle={mapStyle}
          followCurrent={followCurrent}
          cameraCommand={cameraCommand}
          onMapClick={handleMapClick}
          onTargetDrag={(coords) => {
            setTargetLocation(coords);
            setSelectedPlaceName("");
            lookupReverseAddress(coords);
          }}
          onStopDrag={handleStopDrag}
        />

        {/* Barra superior sobre o mapa */}
        <div className="pointer-events-none absolute top-3.5 right-3.5 left-3.5 z-20 flex items-start justify-between gap-2.5">
          <div className="pointer-events-auto min-w-0 flex-1">
            <SearchBox
              currentLocation={currentLocation}
              locale={locale}
              t={t}
              onSelect={handleSearchSelect}
            />
          </div>

          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
            {/* Popover de Favoritos e Recentes */}
            <div ref={savedPopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setShowSavedPopover((v) => !v)}
                className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium shadow-sm backdrop-blur-md transition ${
                  showSavedPopover
                    ? "border-[#007AFF] bg-white text-[#007AFF] dark:bg-zinc-900 dark:text-blue-400"
                    : "border-zinc-300/90 bg-white/95 text-zinc-700 hover:bg-white dark:border-zinc-700/90 dark:bg-zinc-900/95 dark:text-zinc-200"
                }`}
              >
                <Bookmark className="h-3.5 w-3.5 shrink-0" />
                <span>{t.savedPlacesBtn}</span>
              </button>

              {showSavedPopover && (
                <div className="absolute top-11 right-0 z-50 w-80 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                  <div className="grid grid-cols-2 border-b border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <button
                      type="button"
                      onClick={() => setSavedTab("favorites")}
                      className={`rounded-md py-1 text-xs font-medium transition ${
                        savedTab === "favorites"
                          ? "bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-white"
                          : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400"
                      }`}
                    >
                      {t.favoritesTab} ({favorites.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavedTab("recents")}
                      className={`rounded-md py-1 text-xs font-medium transition ${
                        savedTab === "recents"
                          ? "bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-white"
                          : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400"
                      }`}
                    >
                      {t.recentsTab} ({history.length})
                    </button>
                  </div>

                  <div className="max-h-68 divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
                    {savedTab === "favorites" ? (
                      favorites.length === 0 ? (
                        <div className="p-4 text-center text-xs text-zinc-500">
                          {t.noFavorites}
                        </div>
                      ) : (
                        favorites.map((fav) => (
                          <div
                            key={fav.id}
                            className="flex items-center justify-between px-3 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectSavedPlace(fav)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                                {fav.name}
                              </div>
                              <div className="apple-num text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
                                {fav.coords.lat.toFixed(4)}, {fav.coords.lng.toFixed(4)}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFavorites((prev) => prev.filter((f) => f.id !== fav.id))
                              }
                              className="ml-2 rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-700 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )
                    ) : history.length === 0 ? (
                      <div className="p-4 text-center text-xs text-zinc-500">{t.noRecents}</div>
                    ) : (
                      history.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectSavedPlace(item)}
                          className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                        >
                          <span className="truncate text-xs text-zinc-800 dark:text-zinc-200">
                            {item.name}
                          </span>
                          <span className="ml-2 shrink-0 text-[10px] tabular-nums text-zinc-400">
                            {item.createdAt}
                          </span>
                        </button>
                      ))
                    )}
                  </div>

                  {savedTab === "favorites" && (
                    <div className="space-y-1.5 border-t border-zinc-200 bg-zinc-50/90 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                      <div
                        className="flex items-start gap-1.5 text-[10px] leading-tight text-zinc-500 dark:text-zinc-400"
                        title={storagePathInfo}
                      >
                        <FolderOpen className="mt-0.5 h-3 w-3 shrink-0" />
                        <span className="break-all">
                          {t.storageLocationLabel}: {storagePathInfo}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          ref={favImportInputRef}
                          type="file"
                          accept=".json,application/json"
                          onChange={handleImportFavoritesJson}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => favImportInputRef.current?.click()}
                          className="rounded border border-zinc-300 bg-white py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                        >
                          {t.importFavorites}
                        </button>
                        <button
                          type="button"
                          onClick={handleExportFavoritesJson}
                          className="rounded border border-zinc-300 bg-white py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                        >
                          {t.exportFavorites}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Seletor de camada */}
            <div className="flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300/90 bg-white/95 px-2.5 text-xs shadow-sm backdrop-blur-md dark:border-zinc-700/90 dark:bg-zinc-900/95">
              <Layers className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <select
                value={mapStyle}
                onChange={(e) => setMapStyle(e.target.value as MapStyleId)}
                className="bg-transparent font-medium text-zinc-700 focus:outline-none dark:text-zinc-200"
              >
                <option value="vector-auto">{t.mapLayerAuto}</option>
                <option value="vector-liberty">{t.mapLayerDetailed}</option>
                <option value="osm-standard">{t.mapLayerOsm}</option>
                <option value="satellite">{t.mapLayerSatellite}</option>
              </select>
            </div>

            {/* Centralizar */}
            <button
              type="button"
              onClick={() => flyTo(currentLocation, 15.5)}
              title={t.recenterMap}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-300/90 bg-white/95 text-zinc-700 shadow-sm backdrop-blur-md transition hover:bg-white dark:border-zinc-700/90 dark:bg-zinc-900/95 dark:text-zinc-200"
            >
              <Crosshair className="h-4 w-4" />
            </button>

            {/* Seguir automaticamente */}
            <button
              type="button"
              onClick={() => setFollowCurrent((v) => !v)}
              title={t.followCamera}
              className={`flex h-9 w-9 items-center justify-center rounded-lg border shadow-sm backdrop-blur-md transition ${
                followCurrent
                  ? "border-[#007AFF] bg-[#007AFF] text-white"
                  : "border-zinc-300/90 bg-white/95 text-zinc-700 hover:bg-white dark:border-zinc-700/90 dark:bg-zinc-900/95 dark:text-zinc-200"
              }`}
            >
              <LocateFixed className="h-4 w-4" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};

export default App;
