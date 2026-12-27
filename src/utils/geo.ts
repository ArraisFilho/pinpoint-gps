import type { Coordinates } from "../types";

const EARTH_RADIUS_M = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Distância Haversine em metros entre dois pontos */
export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distância total de uma lista de pontos em metros */
export function routeDistanceMeters(points: Coordinates[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distanceMeters(points[i - 1], points[i]);
  }
  return total;
}

/** Move uma coordenada por `distanceM` metros na direção `bearingDeg` (0 = Norte, 90 = Leste) */
export function moveByBearing(
  origin: Coordinates,
  bearingDeg: number,
  distanceM: number
): Coordinates {
  if (distanceM <= 0) return origin;
  const distRatio = distanceM / EARTH_RADIUS_M;
  const bearing = toRad(bearingDeg);
  const lat1 = toRad(origin.lat);
  const lng1 = toRad(origin.lng);

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(distRatio) +
      Math.cos(lat1) * Math.sin(distRatio) * Math.cos(bearing)
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(distRatio) * Math.cos(lat1),
      Math.cos(distRatio) - Math.sin(lat1) * Math.sin(lat2)
    );

  const normLng = ((toDeg(lng2) + 540) % 360) - 180;
  return {
    lat: Math.max(-89.9999, Math.min(89.9999, toDeg(lat2))),
    lng: normLng,
  };
}

/** Interpola linearmente entre dois pontos com fração t em [0, 1] */
export function interpolateCoords(a: Coordinates, b: Coordinates, t: number): Coordinates {
  const clamped = Math.max(0, Math.min(1, t));
  return {
    lat: a.lat + (b.lat - a.lat) * clamped,
    lng: a.lng + (b.lng - a.lng) * clamped,
  };
}

/** Calcula tempo recomendado de Cooldown (em minutos) com base na distância de salto (km) */
export function recommendedCooldownMinutes(distKm: number): number {
  if (distKm < 1) return 0;
  if (distKm <= 5) return 2;
  if (distKm <= 15) return 8;
  if (distKm <= 50) return 20;
  if (distKm <= 250) return 45;
  if (distKm <= 800) return 85;
  return 120;
}

/** Tenta interpretar string "lat, lng" diretamente */
export function parseCoordinateInput(text: string): Coordinates | null {
  const match = text
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/** Consulta OSRM gratuito (sem API Key) para traçar geometria real pelas ruas entre paradas */
export async function fetchStreetGeometry(
  stops: Coordinates[],
  signal?: AbortSignal
): Promise<Coordinates[] | null> {
  if (stops.length < 2 || stops.length > 25) return null;

  const coordPairStr = stops
    .map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`)
    .join(";");

  const url = `https://router.project-osrm.org/route/v1/driving/${coordPairStr}?overview=full&geometries=geojson`;
  const resp = await fetch(url, { signal });
  if (!resp.ok) return null;

  const data = (await resp.json()) as {
    code?: string;
    routes?: Array<{
      geometry?: {
        coordinates?: [number, number][];
      };
    }>;
  };

  const rawCoords = data.routes?.[0]?.geometry?.coordinates;
  if (!rawCoords || rawCoords.length < 2) return null;

  return rawCoords.map(([lng, lat]) => ({
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  }));
}

/**
 * Mapeia cada parada do usuário (índice >= 1) ao índice de vértice correspondente em `routeGeometry`,
 * permitindo pausas programadas precisas tanto em rotas por rua (OSRM) quanto em linha reta.
 */
export function mapStopsToGeometryVertices(
  stops: Coordinates[],
  routeGeometry: Coordinates[]
): Map<number, number> {
  const vertexToStopIdx = new Map<number, number>();
  if (stops.length < 2 || routeGeometry.length < 2) return vertexToStopIdx;

  let searchStart = 1;
  for (let s = 1; s < stops.length; s++) {
    if (s === stops.length - 1) {
      vertexToStopIdx.set(routeGeometry.length - 1, s);
      break;
    }

    let bestVertex = searchStart;
    let bestDist = Infinity;
    for (let v = searchStart; v < routeGeometry.length - 1; v++) {
      const d = distanceMeters(stops[s], routeGeometry[v]);
      if (d < bestDist) {
        bestDist = d;
        bestVertex = v;
      }
    }
    vertexToStopIdx.set(bestVertex, s);
    searchStart = Math.min(routeGeometry.length - 1, bestVertex + 1);
  }

  return vertexToStopIdx;
}

/** Exporta lista de coordenadas como XML GPX 1.1 */
export function exportToGpx(points: Coordinates[], name = "PinPoint GPS Route"): string {
  const trkpts = points
    .map((p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}" />`)
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="PinPoint GPS" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${name}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

/** Importa pontos (<trkpt> ou <wpt> ou <rtept>) de um arquivo GPX */
export function parseGpx(xmlContent: string): Coordinates[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlContent, "application/xml");
  const nodes = Array.from(doc.querySelectorAll("trkpt, rtept, wpt"));
  const coords: Coordinates[] = [];

  for (const el of nodes) {
    const lat = Number(el.getAttribute("lat"));
    const lng = Number(el.getAttribute("lon"));
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      coords.push({ lat, lng });
    }
  }
  return coords;
}
