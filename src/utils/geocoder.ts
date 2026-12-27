import type { Coordinates, LocaleCode, ResolvedAddress, SearchSuggestion } from "../types";
import { distanceMeters, parseCoordinateInput } from "./geo";

interface PhotonFeature {
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    osm_id?: number | string;
    osm_type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    suburb?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
    country?: string;
  };
}

interface NominatimItem {
  place_id: number | string;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function pushDeduplicated(list: SearchSuggestion[], candidate: SearchSuggestion): void {
  const normTitle = normalizeText(candidate.title);
  const isDuplicate = list.some((existing) => {
    if (normalizeText(existing.title) !== normTitle) return false;
    return distanceMeters(existing.coords, candidate.coords) < 3500;
  });

  if (!isDuplicate) {
    list.push(candidate);
  }
}

export async function searchPlaces(
  query: string,
  biasCoords: Coordinates,
  locale: LocaleCode,
  directCoordsLabel: string,
  signal?: AbortSignal
): Promise<SearchSuggestion[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const parsed = parseCoordinateInput(trimmed);
  if (parsed) {
    return [
      {
        id: `coords:${parsed.lat},${parsed.lng}`,
        title: `${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)}`,
        subtitle: directCoordsLabel,
        coords: parsed,
        isCoordinate: true,
      },
    ];
  }

  if (trimmed.length < 2) return [];

  try {
    const params = new URLSearchParams({
      q: trimmed,
      limit: "10",
      lat: biasCoords.lat.toFixed(4),
      lon: biasCoords.lng.toFixed(4),
    });
    if (locale === "en") {
      params.set("lang", "en");
    }

    const resp = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      signal,
    });

    if (resp.ok) {
      const data = (await resp.json()) as { features?: PhotonFeature[] };
      const features = data.features ?? [];
      const suggestions: SearchSuggestion[] = [];

      for (const feat of features) {
        const rawCoords = feat.geometry?.coordinates;
        if (!rawCoords || rawCoords.length < 2) continue;
        const lng = Number(rawCoords[0].toFixed(6));
        const lat = Number(rawCoords[1].toFixed(6));
        const p = feat.properties ?? {};

        const streetLine = [p.street, p.housenumber].filter(Boolean).join(", ");
        const title = p.name || streetLine || p.city || p.town || `${lat}, ${lng}`;

        const locality = p.city || p.town || p.village;
        const subParts = [
          p.name && streetLine && streetLine !== p.name ? streetLine : undefined,
          p.district || p.suburb,
          locality !== title ? locality : undefined,
          p.state,
          p.country,
        ].filter(Boolean);

        const subtitle = subParts.join(" · ");

        pushDeduplicated(suggestions, {
          id: `photon:${p.osm_type ?? "N"}${p.osm_id ?? suggestions.length}:${lat},${lng}`,
          title,
          subtitle,
          coords: { lat, lng },
        });

        if (suggestions.length >= 6) break;
      }

      if (suggestions.length > 0) {
        return suggestions;
      }
    }
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
  }

  const nomParams = new URLSearchParams({
    format: "jsonv2",
    limit: "8",
    q: trimmed,
    "accept-language": locale,
  });
  const nomResp = await fetch(
    `https://nominatim.openstreetmap.org/search?${nomParams.toString()}`,
    { signal }
  );
  if (!nomResp.ok) return [];

  const nomData = (await nomResp.json()) as NominatimItem[];
  const results: SearchSuggestion[] = [];
  for (const item of nomData) {
    const parts = item.display_name.split(",").map((s) => s.trim());
    const title = item.name || parts[0] || trimmed;
    const subtitle = parts.slice(1, 5).join(" · ");
    pushDeduplicated(results, {
      id: `nom:${item.place_id}`,
      title,
      subtitle,
      coords: {
        lat: Number(Number(item.lat).toFixed(6)),
        lng: Number(Number(item.lon).toFixed(6)),
      },
    });
    if (results.length >= 6) break;
  }
  return results;
}

/** Geocodificação Reversa sem API Key (Photon Reverse -> fallback Nominatim Reverse) */
export async function reverseGeocode(
  coords: Coordinates,
  locale: LocaleCode,
  signal?: AbortSignal
): Promise<ResolvedAddress | null> {
  // 1. Photon Reverse
  try {
    const params = new URLSearchParams({
      lat: coords.lat.toFixed(6),
      lon: coords.lng.toFixed(6),
    });
    if (locale === "en") {
      params.set("lang", "en");
    }

    const resp = await fetch(`https://photon.komoot.io/reverse?${params.toString()}`, {
      signal,
    });
    if (resp.ok) {
      const data = (await resp.json()) as { features?: PhotonFeature[] };
      const p = data.features?.[0]?.properties;
      if (p) {
        const streetLine = [p.street, p.housenumber].filter(Boolean).join(", ");
        const title = p.name || streetLine || p.district || p.city || p.town || "";
        const locality = p.city || p.town || p.village;
        const subtitle = [
          p.name && streetLine && streetLine !== p.name ? streetLine : undefined,
          p.district || p.suburb,
          locality !== title ? locality : undefined,
          p.state,
        ]
          .filter(Boolean)
          .join(" · ");

        if (title) {
          return { title, subtitle };
        }
      }
    }
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
  }

  // 2. Fallback: Nominatim Reverse
  try {
    const nomParams = new URLSearchParams({
      format: "jsonv2",
      lat: coords.lat.toFixed(6),
      lon: coords.lng.toFixed(6),
      "accept-language": locale,
    });
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?${nomParams.toString()}`,
      { signal }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { name?: string; display_name?: string };
    if (!data.display_name) return null;
    const parts = data.display_name.split(",").map((s) => s.trim());
    const title = data.name || parts[0] || "";
    const subtitle = parts.slice(1, 4).join(" · ");
    return title ? { title, subtitle } : null;
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    return null;
  }
}
