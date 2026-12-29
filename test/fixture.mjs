import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import { assetsBinding } from "./harness.mjs";

// Workers-only SubtleCrypto extension.
crypto.subtle.timingSafeEqual ??= (a, b) => timingSafeEqual(new Uint8Array(a), new Uint8Array(b));

export const dataset = (f) => JSON.parse(fs.readFileSync("public/data/" + f + ".json", "utf8"));

export function kv() {
  const m = new Map();
  return {
    m,
    async get(k, type) { const v = m.get(k); if (v == null) return null; return type === "json" ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, typeof v === "string" ? v : new TextDecoder().decode(v)); },
  };
}
export const makeEnv = (dir = "public") => ({ STATIONS: kv(), ASSETS: assetsBinding(dir, { spa: true }), REFRESH_SECRET: "test-only" });

export const station = (o = {}) => ({
  id: "s1", provider: "tesla", providerLabel: "Tesla", name: "Alpha Charger", address: "Main 1, Zürich", city: "Zürich",
  lat: 47.37, lng: 8.54, powerKw: 250, plugs: ["CCS"], available: 2, total: 4, priceKwh: 0.4, fees: [], tou: [],
  priceUpdatedAt: null, priceSource: "test", mapsUrl: "https://maps.apple.com/", ...o,
});
export const snapshot = (stations) => ({
  generatedAt: new Date().toISOString(),
  sources: { ocpiLocations: (stations || []).length, ocpiTariffs: 1, teslaSites: 1, teslaPriceUpdatedAt: null, teslaPriceSource: "test" },
  stations: stations || [
    station(),
    station({ id: "s2", provider: "joya", providerLabel: "JOYA", name: "Beta Charger", powerKw: 22, priceKwh: 0.6, lat: 47.38, lng: 8.55 }),
    station({ id: "s3", provider: "ionity", providerLabel: "Ionity", name: "Gamma Charger", city: "Bern", address: "Bern", powerKw: 350, priceKwh: 0.7, lat: 46.95, lng: 7.44 }),
    station({ id: "s4", provider: "lidl", providerLabel: "Lidl", name: "Delta Charger", powerKw: 11, priceKwh: 0, lat: 47.0, lng: 8.3 }),
    station({ id: "s5", provider: "shell", providerLabel: "Shell", name: "Epsilon Charger", priceKwh: null, lat: 46.5, lng: 6.6 }),
    station({ id: "s6", name: "Teststation", lat: 46.6, lng: 6.7 }),
  ],
});

export const osmElements = [{ type: "node", id: 1, lat: 46.0, lon: 9.9, tags: { name: "Fixture Venue", sport: "padel", opening_hours: "24/7" } }];

/** Fake upstream APIs. */
export function upstream(o = {}) {
  const loc = { country_code: "CH", party_id: "IOY", id: "L1", name: "  Fast  One ", address: "A 1", city: "Bern", postal_code: "3000", country: "CHE", coordinates: { latitude: "46.9", longitude: "7.4" },
    evses: [{ status: "AVAILABLE", connectors: [{ standard: "IEC_62196_T2_COMBO", max_electric_power: 350000, tariff_ids: ["T1"] }] }, { status: "CHARGING", connectors: [] }] };
  const locations = [loc, { ...loc, party_id: "EWZ", id: "L2", name: "" }, { ...loc, party_id: "XXX", id: "L3", operator: { name: "Local" } }, { ...loc, id: "L4", country: "DEU", coordinates: { latitude: "52", longitude: "13" } }];
  const tariffs = [{ country_code: "CH", party_id: "IOY", id: "T1", tax_included: "YES", elements: [{ price_components: [{ type: "ENERGY", price: 0.7 }] }] }];
  const sites = [{ id: 7, name: "Dietikon, Switzerland", status: "OPEN", stallCount: 12, powerKilowatt: 250, gps: { latitude: 47.4, longitude: 8.4 }, address: { city: "Dietikon", country: "Switzerland" } },
    { id: 8, name: "Planned", status: "PLAN", gps: { latitude: 47, longitude: 8 }, address: { country: "Switzerland" } }];
  const prices = { a: { locationGUID: "g1", countryCode: "CH", location: { latitude: 47.4, longitude: 8.4 }, updatedAt: "2026-12-01T00:00:00Z", prices: { member: { rates: [0.45] } } } };
  return async (input) => {
    const u = String(input instanceof Request ? input.url : input);
    if (o.down) return new Response("down", { status: 503 });
    if (u.includes("/ocpi/locations")) return Response.json({ data: locations });
    if (u.includes("/ocpi/tariffs")) return Response.json({ data: tariffs });
    if (u.includes("supercharge.info")) return Response.json(sites);
    if (u.includes("superchargers-with-pricing")) return Response.json(prices);
    if (u.includes("tesla.com")) return Response.json({ data: { chargingNetwork: { site: { pricing: { memberRates: { activePricebook: { charging: { rates: [0.33] } } } } } } } });
    if (u.includes("/api/interpreter")) return Response.json({ elements: osmElements });
    if (u.includes("jwks")) return Response.json({ keys: [o.jwk] });
    throw new Error("unexpected fetch " + u);
  };
}
