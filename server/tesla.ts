import { currentTeslaPrice } from "./prices.ts";
import type { Station } from "./types.ts";

const SUPERCHARGE_INFO = "https://supercharge.info/service/supercharge/allSites";
const NIEK_PRICES =
  "https://raw.githubusercontent.com/Niek/tesla-superchargers/main/superchargers-with-pricing.json";
const TESLA_BFF = "https://apigateway-charging-bff.tesla.com/api/graphql";

type SuperchargeSite = {
  id: number;
  name: string;
  status: string;
  stallCount?: number;
  powerKilowatt?: number;
  gps?: { latitude?: number; longitude?: number };
  address?: { street?: string; city?: string; zip?: string; country?: string };
};

type TeslaPriceSite = {
  locationGUID?: string;
  name?: string;
  countryCode?: string;
  location?: { latitude?: number; longitude?: number };
  power?: number;
  stalls?: number;
  updatedAt?: string;
  prices?: {
    member?: { rates?: number[]; tou?: { start: string; end: string; rates: number[] }[] };
    user?: { rates?: number[]; tou?: { start: string; end: string; rates: number[] }[] };
  };
};

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "SwissMap/1.0 (+https://swissmap.coolsolutions.ch)" } });
  if (!response.ok) throw new Error(`Request failed (${response.status}) for ${url}`);
  return (await response.json()) as T;
}

async function fetchLiveTeslaPrice(token: string, locationGUID: string): Promise<TeslaPriceSite["prices"] | null> {
  const response = await fetch(
    `${TESLA_BFF}?deviceLanguage=en&deviceCountry=CH&ttpLocale=en_CH&operationName=getSiteById`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "X-Tesla-User-Agent": "TeslaApp/4.60.0",
      },
      body: JSON.stringify({
        operationName: "getSiteById",
        query: `query getSiteById($siteId: SiteIdInput!, $vehicleMakeType: VehicleMakeType!) {
          chargingNetwork {
            site(siteId: $siteId) {
              pricing(vehicleMakeType: $vehicleMakeType) {
                userRates { activePricebook { charging { currencyCode rates uom touRates { enabled activeRatesByTime { startTime endTime rates } } } } }
                memberRates { activePricebook { charging { currencyCode rates uom touRates { enabled activeRatesByTime { startTime endTime rates } } } } }
              }
            }
          }
        }`,
        variables: {
          siteId: { byLocationGUID: { locationGUID, programType: "PTSCH" } },
          vehicleMakeType: "NTSLA",
        },
      }),
    },
  );
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    data?: {
      chargingNetwork?: {
        site?: {
          pricing?: {
            memberRates?: { activePricebook?: { charging?: { rates?: number[]; touRates?: { enabled?: boolean; activeRatesByTime?: { startTime: string; endTime: string; rates: number[] }[] } } } };
            userRates?: { activePricebook?: { charging?: { rates?: number[]; touRates?: { enabled?: boolean; activeRatesByTime?: { startTime: string; endTime: string; rates: number[] }[] } } } };
          };
        };
      };
    };
  };
  const pricing = payload.data?.chargingNetwork?.site?.pricing;
  const toRate = (
    group:
      | { activePricebook?: { charging?: { rates?: number[]; touRates?: { enabled?: boolean; activeRatesByTime?: { startTime: string; endTime: string; rates: number[] }[] } } } }
      | undefined,
  ) => {
    const charging = group?.activePricebook?.charging;
    if (!charging) return undefined;
    const tou = charging.touRates?.enabled
      ? (charging.touRates.activeRatesByTime ?? []).map((slot) => ({
          start: slot.startTime,
          end: slot.endTime,
          rates: slot.rates,
        }))
      : undefined;
    return { rates: charging.rates, tou };
  };
  const member = toRate(pricing?.memberRates) ?? toRate(pricing?.userRates);
  const user = toRate(pricing?.userRates);
  if (!member) return null;
  return { member, user };
}

export async function loadTeslaStations(token?: string): Promise<{
  stations: Station[];
  priceUpdatedAt: string | null;
  priceSource: string;
}> {
  const [sites, priceFile] = await Promise.all([
    fetchJson<SuperchargeSite[]>(SUPERCHARGE_INFO),
    fetchJson<Record<string, TeslaPriceSite>>(NIEK_PRICES),
  ]);

  const priced = Object.values(priceFile).filter((site) => site.countryCode === "CH");
  const openSites = sites.filter(
    (site) => site.status === "OPEN" && site.address?.country === "Switzerland" && site.gps?.latitude && site.gps?.longitude,
  );

  let liveCount = 0;
  const stations: Station[] = [];

  for (const site of openSites) {
    const lat = site.gps!.latitude!;
    const lng = site.gps!.longitude!;
    const match = priced
      .map((item) => ({
        item,
        km: distanceKm(lat, lng, item.location?.latitude ?? 999, item.location?.longitude ?? 999),
      }))
      .sort((a, b) => a.km - b.km)[0];

    let prices = match && match.km < 1.5 ? match.item.prices : undefined;
    let updatedAt = match && match.km < 1.5 ? match.item.updatedAt ?? null : null;
    let source = "community Supercharger prices";

    if (token && match?.item.locationGUID && match.km < 1.5) {
      try {
        const live = await fetchLiveTeslaPrice(token, match.item.locationGUID);
        if (live?.member) {
          prices = live;
          updatedAt = new Date().toISOString();
          source = "Tesla live owner prices";
          liveCount += 1;
        }
      } catch {
        // Keep the community fallback if a live lookup fails.
      }
    }

    const current = currentTeslaPrice(prices?.member);
    const city = site.address?.city ?? site.name.replace(", Switzerland", "");
    const address = [site.address?.street, site.address?.zip, city].filter(Boolean).join(", ");

    stations.push({
      id: `tesla:${site.id}`,
      provider: "tesla",
      providerLabel: "Tesla",
      name: site.name.replace(", Switzerland", ""),
      address,
      city,
      lat,
      lng,
      powerKw: site.powerKilowatt ?? match?.item.power ?? null,
      plugs: ["CCS", "Tesla"],
      available: 0,
      total: site.stallCount ?? match?.item.stalls ?? 0,
      priceKwh: current.priceKwh,
      fees: [],
      tou: current.tou,
      priceUpdatedAt: updatedAt,
      priceSource: source,
      mapsUrl: `https://maps.apple.com/?daddr=${lat},${lng}`,
    });
  }

  const newest = stations
    .map((station) => station.priceUpdatedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1) ?? null;

  return {
    stations,
    priceUpdatedAt: newest,
    priceSource: liveCount > 0 ? `Tesla live owner prices (${liveCount} sites)` : "community Supercharger prices",
  };
}
