import { Facts, Links } from "../components/ui";
import { DAYS, openState, type Hours } from "../lib/hours";
import { CANTONS } from "../lib/util";
import { byDistance, defineCategory, loadJson } from "./types";

type Spot = {
  id: string; name: string; type: "library" | "university" | "coworking" | "cafe-work"; city: string; canton: string; address: string; lat: number; lng: number;
  isFree: boolean; hasPaidOptions: boolean; priceSummary: string | null; dayPassChf: number | null; toilets: boolean | null; toiletsNote: string | null;
  powerOutlets: "many" | "some" | "limited" | "unknown"; wifi: string; openingHours: Hours; vibe: string | null; url: string; mapsUrl: string; lastVerified: string;
};
const T = { library: ["Library", "L"], university: ["University", "U"], coworking: ["Coworking", "C"], "cafe-work": ["Café / work", "☕"] } as const;
const WIFI: Record<string, string> = { "free-open": "Free, open", "free-registration": "Free with registration", free: "Free", included: "Included", eduroam: "eduroam", paid: "Paid" };
const POW: Record<string, string> = { many: "Many", some: "Available", limited: "Limited" };
const color = (s: Spot) => (s.type === "cafe-work" ? "#b45309" : s.isFree ? "#059669" : "#c026d3");

export default defineCategory<Spot>({
  id: "coworking", label: "Coworking & Study", shortLabel: "Work", icon: "💻", accent: "#a21caf", noun: "places",
  searchPlaceholder: "Search place, city or canton", curated: true, cluster: false,
  load: async () => ({ items: (await loadJson<{ places: Spot[] }>("coworking.json")).places }),
  filterNote: "Amenity filters only show places where this is confirmed by a public source. Many venues don't publish it.",
  filters: [
    { kind: "multi", id: "type", label: "Type", options: Object.entries(T).map(([value, [label]]) => ({ value, label })), default: Object.keys(T), test: (s, v: string[]) => v.includes(s.type) },
    { kind: "toggle", id: "free", label: "Free only", test: (s) => s.isFree && s.type !== "cafe-work" },
    { kind: "toggle", id: "paid", label: "Paid options", test: (s) => s.hasPaidOptions },
    { kind: "toggle", id: "open", label: "Open now", test: (s) => !!openState(s.openingHours)?.open },
    { kind: "toggle", id: "wc", label: "Toilets confirmed", test: (s) => s.toilets === true },
    { kind: "toggle", id: "power", label: "Outlets confirmed", test: (s) => s.powerOutlets === "many" || s.powerOutlets === "some" },
    { kind: "toggle", id: "wifi", label: "Wi-Fi", test: (s) => s.wifi !== "unknown" && s.wifi !== "paid" },
  ],
  searchText: (s) => `${s.name} ${s.city} ${s.canton} ${CANTONS[s.canton] ?? ""} ${s.address} ${T[s.type][0]}`,
  sorts: [
    { id: "name", label: "A–Z", compare: (a, b) => a.item.name.localeCompare(b.item.name) },
    { id: "city", label: "By city", compare: (a, b) => a.item.city.localeCompare(b.item.city) || a.item.name.localeCompare(b.item.name) },
    { id: "price", label: "Lowest day pass", compare: (a, b) => (a.item.isFree ? 0 : a.item.dayPassChf ?? 999) - (b.item.isFree ? 0 : b.item.dayPassChf ?? 999) },
    byDistance(),
  ],
  marker: (s) => ({ color: color(s), label: T[s.type][1] }),
  legend: [{ color: "#059669", label: "Free" }, { color: "#c026d3", label: "Paid" }, { color: "#b45309", label: "Café (purchase)" }],
  row: (s) => ({ subtitle: `${T[s.type][0]} · ${s.city}${openState(s.openingHours)?.open ? " · Open" : ""}`, badge: s.type === "cafe-work" ? "Café" : s.isFree ? "Free" : s.dayPassChf ? `CHF ${s.dayPassChf}/d` : "Paid" }),
  verified: (s) => s.lastVerified,
  detail: (s) => {
    const st = openState(s.openingHours);
    return (
      <>
        <p className="eyebrow">{T[s.type][0]}</p>
        <h2>{s.name}</h2>
        <p className="muted">{s.address} ({s.canton})</p>
        {st ? <p className={st.open ? "status open" : "status closed"}>{st.label}</p> : null}
        {s.vibe ? <p className="lead">{s.vibe}</p> : null}
        <Facts items={[
          ["Access", s.type === "cafe-work" ? "No entry fee" : s.isFree ? "Free" : "Paid"],
          ["Price", s.priceSummary ?? (s.isFree ? "Free" : null)],
          ["Toilets", s.toilets == null ? null : s.toiletsNote ?? (s.toilets ? "Yes" : "No")],
          ["Power outlets", POW[s.powerOutlets]],
          ["Wi-Fi", WIFI[s.wifi]],
          ["Paid options", s.hasPaidOptions ? "Yes" : "None listed"],
        ]} />
        <h3>Opening hours</h3>
        {s.openingHours.week ? (
          <div className="hours">{DAYS.map((d) => <div key={d}><span>{d[0].toUpperCase() + d.slice(1)}</span><span>{(s.openingHours.week![d] ?? []).map((x) => x.join("–")).join(", ") || "Closed"}{d === "sun" && s.openingHours.sundayMonths ? " (seasonal)" : ""}{""}</span></div>)}</div>
        ) : <p className="muted">Not published. Check the website.</p>}
        {s.openingHours.note ? <p className="note">{s.openingHours.note}</p> : null}
        {s.openingHours.week ? <p className="muted small">Regular hours; public holidays are not reflected.</p> : null}
        <Links links={[["Website", s.url], ["Google Maps", s.mapsUrl]]} />
      </>
    );
  },
});
