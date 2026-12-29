import { haversineKm, livePrice, type PriceClock } from "./price";
import { PROVIDERS } from "./providers";
import type { ProviderId, Station } from "./types";

export type ProviderStats = {
  id: ProviderId;
  label: string;
  stations: number;
  priced: number;
  unknown: number;
  free: number;
  median: number | null;
  average: number | null;
  cheapestShare: number | null;
};

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function bucketKey(lat: number, lng: number): string {
  return `${Math.round(lat * 20)}:${Math.round(lng * 20)}`;
}

export function buildProviderStats(stations: Station[], clock: PriceClock): ProviderStats[] {
  const priced = stations
    .map((station) => ({ station, price: livePrice(station, clock) }))
    .filter((item): item is { station: Station; price: number } => item.price != null && item.price > 0.01);

  const buckets = new Map<string, typeof priced>();
  for (const item of priced) {
    const key = bucketKey(item.station.lat, item.station.lng);
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }

  const wins = new Map<ProviderId, number>();
  const samples = new Map<ProviderId, number>();

  for (const item of priced) {
    const nearby: typeof priced = [];
    const latBucket = Math.round(item.station.lat * 20);
    const lngBucket = Math.round(item.station.lng * 20);
    for (let dLat = -2; dLat <= 2; dLat += 1) {
      for (let dLng = -2; dLng <= 2; dLng += 1) {
        nearby.push(...(buckets.get(`${latBucket + dLat}:${lngBucket + dLng}`) ?? []));
      }
    }
    const local = nearby.filter(
      (other) => haversineKm(item.station.lat, item.station.lng, other.station.lat, other.station.lng) <= 10,
    );
    if (local.length < 2) continue;
    const cheapest = Math.min(...local.map((other) => other.price));
    const winners = new Set(local.filter((other) => other.price <= cheapest + 0.005).map((other) => other.station.provider));
    samples.set(item.station.provider, (samples.get(item.station.provider) ?? 0) + 1);
    if (winners.has(item.station.provider)) {
      wins.set(item.station.provider, (wins.get(item.station.provider) ?? 0) + 1);
    }
  }

  return PROVIDERS.map((provider) => {
    const group = stations.filter((station) => station.provider === provider.id);
    const prices = group
      .map((station) => livePrice(station, clock))
      .filter((price): price is number => price != null);
    const paid = prices.filter((price) => price > 0.01);
    const sampleCount = samples.get(provider.id) ?? 0;
    return {
      id: provider.id,
      label: provider.label,
      stations: group.length,
      priced: prices.length,
      unknown: group.length - prices.length,
      free: prices.filter((price) => price <= 0.01).length,
      median: median(paid),
      average: paid.length ? paid.reduce((sum, price) => sum + price, 0) / paid.length : null,
      cheapestShare: sampleCount ? (wins.get(provider.id) ?? 0) / sampleCount : null,
    };
  }).filter((row) => row.stations > 0);
}
