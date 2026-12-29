import { Facts, Links, Tags } from "../components/ui";
import { CANTONS } from "../lib/util";
import { byDistance, defineCategory, loadJson } from "./types";

type Bath = {
  id: string; name: string; town: string; region: string; country: string; lat: number; lng: number;
  rating: number | null; reviewCount: number | null; priceChf: number | null; priceLocal: string | null; priceNote: string | null;
  waterTempC: string | null; waterType: string | null; outdoorPool: boolean; mountainView: boolean; naturalThermal: boolean; sauna: boolean;
  vibe: string; architecture: boolean; worthVisiting: string; highlights: string[]; url: string; mapsUrl: string; lastVerified: string;
};
const color = (r: number | null) => (r == null ? "#475569" : r >= 4.6 ? "#15803d" : r >= 4.4 ? "#0f766e" : r >= 4 ? "#2563eb" : "#b45309");
const price = (b: Bath) => (b.priceChf == null ? null : `${b.priceLocal ? "~" : ""}CHF ${b.priceChf}`);
const feat = (id: keyof Bath, label: string) => ({ kind: "toggle" as const, id, label, test: (b: Bath) => !!b[id] });

export default defineCategory<Bath>({
  id: "therme", label: "Thermal Baths", shortLabel: "Baths", icon: "♨️", accent: "#0e7490", noun: "baths",
  searchPlaceholder: "Search bath, town or canton", curated: true, cluster: false,
  load: async () => ({ items: (await loadJson<{ baths: Bath[] }>("therme.json")).baths }),
  filters: [
    { kind: "choice", quick: true, id: "country", label: "Country", default: "CH", options: [{ value: "CH", label: "Switzerland" }, { value: "ALL", label: "+ Border" }, { value: "DE", label: "DE" }, { value: "AT", label: "AT" }, { value: "IT", label: "IT" }], test: (b, v) => v === "ALL" || b.country === v },
    { kind: "choice", id: "rating", label: "Rating", default: "0", options: [{ value: "0", label: "Any" }, { value: "4.4", label: "4.4+" }, { value: "4.6", label: "4.6+" }], test: (b, v) => v === "0" || (b.rating ?? 0) >= Number(v) },
    { kind: "choice", id: "max", label: "Max price", default: "0", options: [{ value: "0", label: "Any" }, ...[30, 45, 60].map((n) => ({ value: String(n), label: `≤ CHF ${n}` }))], test: (b, v) => v === "0" || (b.priceChf != null && b.priceChf <= Number(v)) },
    feat("mountainView", "Mountain view"), feat("outdoorPool", "Outdoor pool"), feat("naturalThermal", "Natural spring"), feat("sauna", "Sauna"),
    { kind: "toggle", id: "quiet", label: "Quiet", test: (b) => b.vibe === "quiet" },
    { kind: "toggle", id: "family", label: "Family / slides", test: (b) => b.vibe === "family" },
    feat("architecture", "Iconic design"),
  ],
  searchText: (b) => `${b.name} ${b.town} ${b.region} ${CANTONS[b.region] ?? ""} ${b.country} ${b.waterType ?? ""}`,
  sorts: [
    { id: "rating", label: "Top rated", compare: (a, b) => (b.item.rating ?? -1) - (a.item.rating ?? -1) || (b.item.reviewCount ?? 0) - (a.item.reviewCount ?? 0) },
    { id: "value", label: "Lowest price", compare: (a, b) => (a.item.priceChf ?? 999) - (b.item.priceChf ?? 999) },
    { id: "reviews", label: "Most reviewed", compare: (a, b) => (b.item.reviewCount ?? -1) - (a.item.reviewCount ?? -1) },
    byDistance(),
  ],
  marker: (b) => ({ color: color(b.rating), label: b.rating?.toFixed(1) ?? "–", wide: true }),
  legend: [["#15803d", "4.6+"], ["#0f766e", "4.4–4.5"], ["#2563eb", "4.0–4.3"], ["#b45309", "<4.0"], ["#475569", "Unrated"]].map(([color, label]) => ({ color, label })),
  row: (b) => ({ subtitle: `${b.town}, ${b.region}`, badge: price(b) ?? undefined }),
  verified: (b) => b.lastVerified,
  detail: (b) => (
    <>
      <p className="eyebrow">{b.waterType}</p>
      <h2>{b.name}</h2>
      <p className="muted">{b.town}, {b.region}{b.rating != null ? ` · ★ ${b.rating.toFixed(1)} (${b.reviewCount?.toLocaleString("en-CH")} Google reviews)` : ""}</p>
      <p className="lead">{b.worthVisiting}</p>
      <Facts items={[["Adult entry", price(b) && `${price(b)}${b.priceLocal ? ` (${b.priceLocal})` : ""}`], ["Water", b.waterTempC], ["Vibe", b.vibe[0].toUpperCase() + b.vibe.slice(1)]]} />
      {b.priceNote ? <p className="note">{b.priceNote}</p> : null}
      <Tags items={b.highlights ?? []} />
      <Links links={[["Official site", b.url], ["Google Maps", b.mapsUrl]]} />
    </>
  ),
});
