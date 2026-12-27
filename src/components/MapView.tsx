import React, { useCallback, useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type { MapMouseEvent, StyleSpecification } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { CameraCommand, Coordinates, MapStyleId, SimulationMode } from "../types";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface MapViewProps {
  currentLocation: Coordinates;
  targetLocation: Coordinates | null;
  stops: Coordinates[];
  routeGeometry: Coordinates[];
  mode: SimulationMode;
  effectiveDark: boolean;
  mapStyle: MapStyleId;
  followCurrent: boolean;
  cameraCommand: CameraCommand | null;
  onMapClick: (coords: Coordinates) => void;
  onTargetDrag: (coords: Coordinates) => void;
  onStopDrag: (index: number, coords: Coordinates) => void;
}

const OPENFREEMAP_LIGHT = "https://tiles.openfreemap.org/styles/bright";
const OPENFREEMAP_DARK = "https://tiles.openfreemap.org/styles/dark";
const OPENFREEMAP_LIBERTY = "https://tiles.openfreemap.org/styles/liberty";

const OSM_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    "osm-tiles": {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxzoom: 19,
    },
  },
  layers: [
    {
      id: "osm-tiles-layer",
      type: "raster",
      source: "osm-tiles",
    },
  ],
};

const ESRI_SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    "esri-sat": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      attribution: "Tiles &copy; Esri",
      maxzoom: 19,
    },
  },
  layers: [
    {
      id: "esri-sat-layer",
      type: "raster",
      source: "esri-sat",
    },
  ],
};

function resolveStyle(mapStyle: MapStyleId, effectiveDark: boolean): string | StyleSpecification {
  if (mapStyle === "vector-liberty") return OPENFREEMAP_LIBERTY;
  if (mapStyle === "osm-standard") return OSM_RASTER_STYLE;
  if (mapStyle === "satellite") return ESRI_SATELLITE_STYLE;
  return effectiveDark ? OPENFREEMAP_DARK : OPENFREEMAP_LIGHT;
}

const LINE_SOURCE_ID = "pinpoint-line-source";
const LINE_LAYER_ID = "pinpoint-line-layer";

export const MapView: React.FC<MapViewProps> = ({
  currentLocation,
  targetLocation,
  stops,
  routeGeometry,
  mode,
  effectiveDark,
  mapStyle,
  followCurrent,
  cameraCommand,
  onMapClick,
  onTargetDrag,
  onStopDrag,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const currentMarkerRef = useRef<maplibregl.Marker | null>(null);
  const extraMarkersRef = useRef<maplibregl.Marker[]>([]);
  const appliedStyleKeyRef = useRef<string>("");

  const onMapClickRef = useRef(onMapClick);
  const onTargetDragRef = useRef(onTargetDrag);
  const onStopDragRef = useRef(onStopDrag);
  onMapClickRef.current = onMapClick;
  onTargetDragRef.current = onTargetDrag;
  onStopDragRef.current = onStopDrag;

  const latestOverlayDataRef = useRef({
    mode,
    currentLocation,
    targetLocation,
    routeGeometry,
  });
  latestOverlayDataRef.current = {
    mode,
    currentLocation,
    targetLocation,
    routeGeometry,
  };

  const syncLineOverlay = useCallback(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const { mode: m, routeGeometry: path } = latestOverlayDataRef.current;

    const coords: [number, number][] =
      m === "route" && path.length >= 2 ? path.map((p) => [p.lng, p.lat]) : [];

    const geojson = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "LineString" as const,
        coordinates: coords,
      },
    };

    const existing = map.getSource(LINE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(geojson);
    } else {
      map.addSource(LINE_SOURCE_ID, {
        type: "geojson",
        data: geojson,
      });
    }

    if (!map.getLayer(LINE_LAYER_ID)) {
      map.addLayer({
        id: LINE_LAYER_ID,
        type: "line",
        source: LINE_SOURCE_ID,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#007AFF",
          "line-width": 3.75,
          "line-opacity": 0.88,
        },
      });
    }
  }, []);

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialStyleKey = `${mapStyle}:${effectiveDark}`;
    appliedStyleKeyRef.current = initialStyleKey;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: resolveStyle(mapStyle, effectiveDark),
      center: [currentLocation.lng, currentLocation.lat],
      zoom: 14.5,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }),
      "bottom-right"
    );
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");

    const el = document.createElement("div");
    el.className = "pinpoint-current-dot";
    const curMarker = new maplibregl.Marker({ element: el })
      .setLngLat([currentLocation.lng, currentLocation.lat])
      .addTo(map);

    map.on("click", (e: MapMouseEvent) => {
      onMapClickRef.current({
        lat: Number(e.lngLat.lat.toFixed(6)),
        lng: Number(e.lngLat.lng.toFixed(6)),
      });
    });

    map.on("style.load", () => {
      syncLineOverlay();
    });

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    ro.observe(containerRef.current);

    mapRef.current = map;
    currentMarkerRef.current = curMarker;

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update map style when user switches layer or theme
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const nextKey = `${mapStyle}:${effectiveDark}`;
    if (appliedStyleKeyRef.current === nextKey) return;
    appliedStyleKeyRef.current = nextKey;
    map.setStyle(resolveStyle(mapStyle, effectiveDark));
  }, [mapStyle, effectiveDark]);

  // Update current GPS marker & follow mode
  useEffect(() => {
    const map = mapRef.current;
    const marker = currentMarkerRef.current;
    if (!map || !marker) return;

    marker.setLngLat([currentLocation.lng, currentLocation.lat]);
    if (followCurrent) {
      map.easeTo({
        center: [currentLocation.lng, currentLocation.lat],
        duration: 300,
      });
    }
  }, [currentLocation, followCurrent]);

  // Explicit camera flyTo commands
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraCommand) return;

    map.flyTo({
      center: [cameraCommand.coords.lng, cameraCommand.coords.lat],
      zoom: cameraCommand.zoom ?? Math.max(map.getZoom(), 15),
      duration: 850,
      essential: true,
    });
  }, [cameraCommand]);

  // Update destination / route stop markers & line overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of extraMarkersRef.current) {
      m.remove();
    }
    extraMarkersRef.current = [];

    if (mode === "fixed" && targetLocation) {
      const pin = document.createElement("div");
      pin.className = "pinpoint-target-pin";
      const m = new maplibregl.Marker({ element: pin, draggable: true })
        .setLngLat([targetLocation.lng, targetLocation.lat])
        .addTo(map);

      m.on("dragend", () => {
        const pos = m.getLngLat();
        onTargetDragRef.current({
          lat: Number(pos.lat.toFixed(6)),
          lng: Number(pos.lng.toFixed(6)),
        });
      });

      extraMarkersRef.current.push(m);
    } else if (mode === "route" && stops.length > 0) {
      // Se for uma trilha GPX grande (>30 pontos), mostra apenas Início e Fim para manter o mapa limpo
      const indicesToRender =
        stops.length <= 30
          ? stops.map((_, i) => i)
          : [0, stops.length - 1];

      for (const idx of indicesToRender) {
        const wp = stops[idx];
        const isFirst = idx === 0;
        const isLast = idx === stops.length - 1 && stops.length > 1;
        const badge = document.createElement("div");
        badge.className = `pinpoint-waypoint ${
          isFirst ? "is-start" : isLast ? "is-end" : "is-mid"
        }`;
        badge.textContent = String(idx + 1);

        const draggable = stops.length <= 30;
        const m = new maplibregl.Marker({ element: badge, draggable })
          .setLngLat([wp.lng, wp.lat])
          .addTo(map);

        if (draggable) {
          m.on("dragend", () => {
            const pos = m.getLngLat();
            onStopDragRef.current(idx, {
              lat: Number(pos.lat.toFixed(6)),
              lng: Number(pos.lng.toFixed(6)),
            });
          });
        }

        extraMarkersRef.current.push(m);
      }
    }

    syncLineOverlay();
  }, [mode, targetLocation, stops, routeGeometry, currentLocation, syncLineOverlay]);

  return <div ref={containerRef} className="h-full w-full select-none" />;
};
