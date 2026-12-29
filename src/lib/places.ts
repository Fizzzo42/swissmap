import type { PlaceSuggestion } from "../categories/charging/types";

type SearchResponse = {
  results?: {
    id?: number | string;
    attrs?: {
      label?: string;
      lat?: number;
      lon?: number;
      origin?: string;
    };
  }[];
};

function cleanLabel(value: string): string {
  return value.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

export async function searchPlaces(query: string): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const url = new URL("https://api3.geo.admin.ch/rest/services/api/SearchServer");
  url.searchParams.set("searchText", trimmed);
  url.searchParams.set("type", "locations");
  url.searchParams.set("sr", "4326");
  url.searchParams.set("limit", "6");
  const response = await fetch(url);
  if (!response.ok) throw new Error("Place search failed");
  const payload = (await response.json()) as SearchResponse;
  const seen = new Set<string>();
  const places: PlaceSuggestion[] = [];
  for (const result of payload.results ?? []) {
    const lat = Number(result.attrs?.lat);
    const lng = Number(result.attrs?.lon);
    const label = cleanLabel(result.attrs?.label ?? "");
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const key = `${label}|${lat.toFixed(4)}|${lng.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({
      id: String(result.id ?? key),
      label,
      lat,
      lng,
    });
  }
  return places;
}
