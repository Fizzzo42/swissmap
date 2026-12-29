import { evaluateTariff, type OcpiTariff } from "./prices.ts";
import type { ProviderId, Station } from "./types.ts";

const OCPI_BASE = "https://api.emobility-prod.prometheon.bfe.admin.ch/ocpi";
const JOYA_PARTIES = new Set(["SUI", "360", "GFS", "IWB", "EWZ"]);

type OcpiConnector = {
  standard?: string;
  max_electric_power?: number;
  tariff_ids?: string[];
};

type OcpiEvse = {
  status?: string;
  connectors?: OcpiConnector[];
};

type OcpiLocation = {
  country_code?: string;
  party_id?: string;
  id?: string;
  name?: string;
  address?: string;
  city?: string;
  postal_code?: string;
  country?: string;
  coordinates?: { latitude?: string; longitude?: string };
  operator?: { name?: string };
  evses?: OcpiEvse[];
};

const PLUG_LABELS: Record<string, string> = {
  IEC_62196_T2: "Type 2",
  IEC_62196_T2_COMBO: "CCS",
  CHADEMO: "CHAdeMO",
  TESLA_S: "Tesla",
  TESLA_R: "Tesla",
  DOMESTIC_F: "Schuko",
};

async function fetchJson(url: string): Promise<{ data: unknown; total: number }> {
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "SwissMap/1.0 (+https://swissmap.coolsolutions.ch)" } });
  if (!response.ok) {
    throw new Error(`OCPI request failed (${response.status}) for ${url}`);
  }
  const payload = (await response.json()) as { data?: unknown };
  return {
    data: payload.data,
    total: Number(response.headers.get("X-Total-Count") ?? 0),
  };
}

async function fetchAll<T>(kind: "locations" | "tariffs"): Promise<T[]> {
  const limit = 1000;
  const first = await fetchJson(`${OCPI_BASE}/${kind}?limit=${limit}&offset=0`);
  const items = [...((first.data as T[]) ?? [])];
  const total = first.total || items.length;
  const offsets: number[] = [];
  for (let offset = items.length; offset < total; offset += limit) offsets.push(offset);

  for (let i = 0; i < offsets.length; i += 3) {
    const chunk = offsets.slice(i, i + 3);
    const pages = await Promise.all(
      chunk.map((offset) => fetchJson(`${OCPI_BASE}/${kind}?limit=${limit}&offset=${offset}`)),
    );
    for (const page of pages) items.push(...((page.data as T[]) ?? []));
  }
  return items;
}

function inSwitzerland(location: OcpiLocation): boolean {
  const country = (location.country ?? "").toUpperCase();
  if (country === "CHE" || country === "CH" || country === "SWITZERLAND") return true;
  const lat = Number(location.coordinates?.latitude);
  const lng = Number(location.coordinates?.longitude);
  return lat >= 45.7 && lat <= 47.9 && lng >= 5.8 && lng <= 10.6;
}

const PARTY_PROVIDERS: Record<string, { provider: ProviderId; label: string }> = {
  ECU: { provider: "ecarup", label: "eCarUp" },
  SHE: { provider: "shell", label: "Shell" },
  MIG: { provider: "migrol", label: "Migrol" },
  AVI: { provider: "avia", label: "AVIA" },
  IOY: { provider: "ionity", label: "Ionity" },
  FAS: { provider: "fastned", label: "Fastned" },
  ELC: { provider: "electra", label: "Electra" },
  POW: { provider: "powerup", label: "PowerUp" },
  "073": { provider: "ekz", label: "EKZ" },
  EPO: { provider: "eponet", label: "Eponet" },
  SIN: { provider: "sintio", label: "Sintio" },
  LDL: { provider: "lidl", label: "Lidl" },
  EVL: { provider: "evlink", label: "Evlink" },
  "911": { provider: "porsche", label: "Porsche" },
};

function classify(location: OcpiLocation): { provider: ProviderId; label: string } {
  const party = location.party_id ?? "";
  const operator = `${location.operator?.name ?? ""} ${location.name ?? ""}`.toLowerCase();
  if (party === "ECU" || operator.includes("ecarup")) {
    return { provider: "ecarup", label: "eCarUp" };
  }
  if (JOYA_PARTIES.has(party) || operator.includes("joya") || operator.includes("swisscharge")) {
    return { provider: "joya", label: "JOYA" };
  }
  if (PARTY_PROVIDERS[party]) return PARTY_PROVIDERS[party];
  if (operator.includes("shell")) return { provider: "shell", label: "Shell" };
  if (operator.includes("migrol")) return { provider: "migrol", label: "Migrol" };
  if (operator.includes("avia")) return { provider: "avia", label: "AVIA" };
  if (operator.includes("ionity")) return { provider: "ionity", label: "Ionity" };
  if (operator.includes("fastned")) return { provider: "fastned", label: "Fastned" };
  if (operator.includes("electra")) return { provider: "electra", label: "Electra" };
  if (operator.includes("powerup") || operator.includes("power up")) {
    return { provider: "powerup", label: "PowerUp" };
  }
  if (operator.includes("eponet")) return { provider: "eponet", label: "Eponet" };
  if (operator.includes("sintio")) return { provider: "sintio", label: "Sintio" };
  if (operator.includes("lidl")) return { provider: "lidl", label: "Lidl" };
  if (operator.includes("evlink")) return { provider: "evlink", label: "Evlink" };
  if (operator.includes("porsche")) return { provider: "porsche", label: "Porsche" };
  return { provider: "other", label: location.operator?.name?.trim() || "Other" };
}

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function stationName(location: OcpiLocation, providerLabel: string): string {
  const name = clean(location.name);
  if (name) return name;
  const city = clean(location.city);
  return city ? `${providerLabel} ${city}` : `${providerLabel} charger`;
}

export async function loadOcpiStations(): Promise<{
  stations: Station[];
  locationCount: number;
  tariffCount: number;
}> {
  const [locations, tariffs] = await Promise.all([
    fetchAll<OcpiLocation>("locations"),
    fetchAll<OcpiTariff>("tariffs"),
  ]);

  const tariffMap = new Map<string, OcpiTariff>();
  for (const tariff of tariffs) {
    tariffMap.set(`${tariff.country_code}:${tariff.party_id}:${tariff.id}`, tariff);
  }

  const stations: Station[] = [];
  for (const location of locations) {
    if (!inSwitzerland(location)) continue;
    const lat = Number(location.coordinates?.latitude);
    const lng = Number(location.coordinates?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const { provider, label } = classify(location);
    const plugs = new Set<string>();
    let powerKw = 0;
    let available = 0;
    let total = 0;
    const tariffIds = new Set<string>();

    for (const evse of location.evses ?? []) {
      total += 1;
      if ((evse.status ?? "").toUpperCase() === "AVAILABLE") available += 1;
      for (const connector of evse.connectors ?? []) {
        if (connector.standard) plugs.add(PLUG_LABELS[connector.standard] ?? connector.standard);
        if (connector.max_electric_power) {
          powerKw = Math.max(powerKw, connector.max_electric_power / 1000);
        }
        for (const tariffId of connector.tariff_ids ?? []) tariffIds.add(tariffId);
      }
    }

    const evaluated = [...tariffIds]
      .map((tariffId) => tariffMap.get(`${location.country_code}:${location.party_id}:${tariffId}`))
      .map((tariff) => evaluateTariff(tariff))
      .filter((item) => item.priceKwh != null)
      .sort((a, b) => (a.priceKwh ?? 99) - (b.priceKwh ?? 99))[0] ?? evaluateTariff(undefined);

    const address = [clean(location.address), clean(location.postal_code), clean(location.city)]
      .filter(Boolean)
      .join(", ");

    stations.push({
      id: `${location.country_code}:${location.party_id}:${location.id}`,
      provider,
      providerLabel: label,
      name: stationName(location, label),
      address,
      city: clean(location.city),
      lat,
      lng,
      powerKw: powerKw || null,
      plugs: [...plugs],
      available,
      total,
      priceKwh: evaluated.priceKwh,
      fees: evaluated.fees,
      tou: evaluated.tou,
      priceUpdatedAt: null,
      priceSource: "ich-tanke-strom.ch",
      mapsUrl: `https://maps.apple.com/?daddr=${lat},${lng}`,
    });
  }

  return { stations, locationCount: locations.length, tariffCount: tariffs.length };
}
