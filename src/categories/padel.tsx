import { CountryTag, Facts, Links, yesNo } from "../components/ui";
import { borderTag, CANTONS, COUNTRIES, countryText } from "../lib/util";
import { byDistance, countryFilter, defineCategory, loadJson } from "./types";

type Club = {
  id: string; name: string; city: string; canton: string | null; country?: string; region?: string; address: string; lat: number; lng: number;
  setting: "indoor" | "outdoor" | "both"; courts: number; indoorCourts: number; outdoorCourts: number; singlesCourts: number;
  offPeakChf: number | null; peakChf: number | null; offPeakEur?: number | null; peakEur?: number | null; priceUnit: string | null; priceNote: string | null;
  bookingPlatform: string; bookingUrl: string | null; url: string; parking: "free" | "paid" | "available" | null; parkingNote: string | null;
  equipmentRental: boolean | null; lighting: boolean | null; rating: number | null; reviewCount: number | null; mapsUrl: string; lastVerified: string;
};
const C = { indoor: "#4f46e5", outdoor: "#ea580c", both: "#0d9488" };
const L = { indoor: "Indoor", outdoor: "Outdoor", both: "Indoor & outdoor" };
const U: Record<string, string> = { "court-hour": "per court / hour", "court-90min": "per court / 90 min", "person-hour": "per person / hour", "person-90min": "per person / 90 min" };
const P = { free: "Free", paid: "Paid", available: "Available" };
const span = (cur: string, lo: number | null | undefined, hi: number | null | undefined) => (lo == null ? null : hi == null ? `from ${cur} ${lo}` : hi === lo ? `${cur} ${hi}` : `${cur} ${lo}–${hi}`);
const range = (c: Club) => (c.offPeakEur != null ? span("€", c.offPeakEur, c.peakEur) : span("CHF", c.offPeakChf, c.peakChf));
const amount = (chf: number | null, eur: number | null | undefined) => (chf == null ? null : eur != null ? `€ ${eur} (~CHF ${chf})` : `CHF ${chf}`);
const where = (c: Club) => c.canton ?? c.region ?? "";
const courts = (c: Club) => [c.indoorCourts ? `${c.indoorCourts} indoor` : "", c.outdoorCourts ? `${c.outdoorCourts} outdoor` : ""].filter(Boolean).join(" + ") + (c.singlesCourts ? ` (incl. ${c.singlesCourts} singles)` : "");
const hourly = (c: Club) => (c.priceUnit === "court-hour" ? c.offPeakChf : null);

export default defineCategory<Club>({
  id: "padel", label: "Padel", shortLabel: "Padel", icon: "🎾", accent: "#4f46e5", noun: "clubs",
  searchPlaceholder: "Search club, city or country", curated: true, cluster: false,
  load: async () => ({ items: (await loadJson<{ places: Club[] }>("padel.json")).places }),
  filters: [
    countryFilter<Club>(),
    { kind: "choice", quick: true, id: "setting", label: "Courts", default: "all", options: [{ value: "all", label: "All" }, { value: "indoor", label: "Indoor" }, { value: "outdoor", label: "Outdoor" }], test: (c, v) => v === "all" || c.setting === v || c.setting === "both" },
    { kind: "choice", id: "size", label: "Number of courts", default: "0", options: [{ value: "0", label: "Any" }, { value: "4", label: "4+" }, { value: "6", label: "6+" }], test: (c, v) => c.courts >= Number(v) },
    { kind: "choice", id: "max", label: "Off-peak price per court/hour", default: "0", options: [{ value: "0", label: "Any" }, { value: "40", label: "≤ CHF 40" }, { value: "50", label: "≤ CHF 50" }], test: (c, v) => v === "0" || (hourly(c) ?? 999) <= Number(v) },
    { kind: "choice", id: "book", label: "Booking", default: "all", options: [{ value: "all", label: "All" }, { value: "pt", label: "Playtomic" }, { value: "other", label: "Other" }], test: (c, v) => v === "all" || (c.bookingPlatform === "Playtomic") === (v === "pt") },
    { kind: "toggle", id: "park", label: "Free parking", test: (c) => c.parking === "free" },
    { kind: "toggle", id: "rent", label: "Racket rental", test: (c) => !!c.equipmentRental },
    { kind: "toggle", id: "priced", label: "Price published", test: (c) => c.offPeakChf != null },
  ],
  searchText: (c) => `${c.name} ${c.city} ${where(c)} ${CANTONS[c.canton ?? ""] ?? ""} ${countryText(c.country ?? "CH")} ${c.address}`,
  sorts: [
    { id: "courts", label: "Most courts", compare: (a, b) => b.item.courts - a.item.courts || a.item.name.localeCompare(b.item.name) },
    { id: "price", label: "Lowest price/h", compare: (a, b) => (hourly(a.item) ?? 999) - (hourly(b.item) ?? 999) },
    { id: "name", label: "A–Z", compare: (a, b) => a.item.name.localeCompare(b.item.name) },
    byDistance(),
  ],
  marker: (c) => ({ color: C[c.setting], label: String(c.courts) }),
  legend: (Object.keys(C) as (keyof typeof C)[]).map((k) => ({ color: C[k], label: L[k] })),
  row: (c) => ({ subtitle: `${c.city}, ${where(c)} · ${c.courts} courts`, badge: range(c) ?? undefined, tag: borderTag(c.country) }),
  verified: (c) => c.lastVerified,
  detail: (c) => (
    <>
      <p className="eyebrow"><CountryTag code={borderTag(c.country)} />{L[c.setting]} padel</p>
      <h2>{c.name}</h2>
      <p className="muted">{c.address} ({c.canton ?? `${c.region}, ${COUNTRIES[c.country ?? "CH"]?.name}`}){c.rating != null ? ` · ★ ${c.rating}${c.reviewCount != null ? ` (${c.reviewCount})` : ""}` : ""}</p>
      <div className="hero">{range(c) ?? <span className="hero-na">Price shown when booking</span>} {c.priceUnit ? <small>{U[c.priceUnit]}</small> : null}</div>
      {c.priceNote ? <p className="note">{c.priceNote}</p> : null}
      <Facts items={[["Courts", courts(c)], ["Off-peak", amount(c.offPeakChf, c.offPeakEur)], ["Peak", amount(c.peakChf, c.peakEur)], ["Booking", c.bookingPlatform], ["Parking", c.parking && P[c.parking] + (c.parkingNote ? ` · ${c.parkingNote}` : "")], ["Racket rental", yesNo(c.equipmentRental)], ["Lighting", yesNo(c.lighting)]]} />
      <Links links={[["Book a court", c.bookingUrl], c.url !== c.bookingUrl && ["Website", c.url], ["Google Maps", c.mapsUrl]]} />
    </>
  ),
});
