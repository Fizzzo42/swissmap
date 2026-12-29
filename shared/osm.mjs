// Shared OpenStreetMap discovery + diff logic, used by the Worker cron and scripts/freshness-check.mjs.

export const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

// Add an entry here when a new curated category should be watched in OSM.
export const OSM_WATCH = [
  { category: "padel", file: "padel.json", selectors: ['nwr["sport"~"padel"]'], radiusKm: 0.4 },
  {
    category: "coworking",
    file: "coworking.json",
    selectors: ['nwr["amenity"="library"]', 'nwr["amenity"="coworking_space"]', 'nwr["office"="coworking"]'],
    radiusKm: 0.15,
  },
];

export const DATASETS = [
  { category: "therme", file: "therme.json", key: "baths" },
  { category: "padel", file: "padel.json", key: "places" },
  { category: "coworking", file: "coworking.json", key: "places" },
];

export function overpassQuery(watch) {
  const body = watch.selectors.map((s) => s + "(area.ch);").join("");
  return '[out:json][timeout:90];area["ISO3166-1"="CH"]["admin_level"=2]->.ch;(' + body + ");out center tags;";
}

export async function fetchOsm(watch, timeoutMs = 100000) {
  let lastError = "no endpoint";
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "SwissMap/1.0 (+https://swissmap.coolsolutions.ch)" },
        body: "data=" + encodeURIComponent(overpassQuery(watch)),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(endpoint + " HTTP " + res.status);
      const json = await res.json();
      if (!Array.isArray(json.elements) || !json.elements.length) throw new Error(endpoint + " returned no elements");
      if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(json.remark);
      return json.elements.map(compact).filter(Boolean);
    } catch (e) {
      lastError = (lastError === "no endpoint" ? "" : lastError + "; ") + String(e && e.message ? e.message : e);
    }
  }
  throw new Error("Overpass failed: " + lastError);
}

function compact(e) {
  const lat = e.lat ?? e.center?.lat;
  const lng = e.lon ?? e.center?.lon;
  if (lat == null || lng == null) return null;
  const t = e.tags || {};
  return {
    id: e.type + "/" + e.id,
    name: t.name || t.operator || null,
    lat: Math.round(lat * 1e5) / 1e5,
    lng: Math.round(lng * 1e5) / 1e5,
    kind: t.amenity === "library" ? "library" : t.sport ? "padel" : "coworking",
    hours: t.opening_hours || null,
    website: t.website || t["contact:website"] || null,
    city: t["addr:city"] || null,
  };
}

export function distKm(a, b) {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

/**
 * previous: compact snapshot { [osmId]: hoursString } from the last run, or null.
 */
export function diffOsm(watch, elements, curated, previous) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const isCovered = (e) => curated.some((c) => c.osmId === e.id || distKm(c, e) < watch.radiusKm);
  const uncovered = elements.filter((e) => !isCovered(e));
  const added = previous ? elements.filter((e) => !(e.id in previous)) : [];
  const removed = previous ? Object.keys(previous).filter((id) => !byId.has(id)) : [];
  const hoursChanged = [];
  if (previous) {
    for (const c of curated) {
      const e = c.osmId && byId.get(c.osmId);
      if (e && c.osmId in previous && (previous[c.osmId] || "") !== (e.hours || "")) {
        hoursChanged.push({ place: c.name, osmId: c.osmId, before: previous[c.osmId] || null, after: e.hours });
      }
    }
  }
  const missing = curated.filter((c) => c.osmId && !byId.has(c.osmId)).map((c) => ({ place: c.name, osmId: c.osmId }));
  // Collapse individual courts of the same new venue.
  const candidates = [];
  for (const e of (previous ? added.filter((x) => !isCovered(x)) : uncovered)) {
    if (watch.category !== "padel" && !e.name) continue;
    if (candidates.some((c) => distKm(c, e) < 0.3)) continue;
    candidates.push({ osmId: e.id, name: e.name, kind: e.kind, city: e.city, lat: e.lat, lng: e.lng, website: e.website });
  }
  const snapshot = {};
  for (const e of elements) snapshot[e.id] = e.hours || "";
  return {
    snapshot,
    summary: {
      category: watch.category,
      osmObjects: elements.length,
      curated: curated.length,
      uncoveredObjects: uncovered.length,
      baseline: !previous,
      added: added.length,
      removed: removed.length,
      hoursChanged,
      missingCurated: missing,
      candidateCount: candidates.length,
      candidates,
    },
  };
}
