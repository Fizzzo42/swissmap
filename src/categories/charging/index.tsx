import { useEffect } from "react";
import { Facts, Links } from "../../components/ui";
import { defineCategory, type Ranked } from "../types";
import { loadStations } from "./api";
import { clockFor, formatClock, formatPrice, formatWhen, isFreePrice, livePrice, priceColor, zurichClock } from "./price";
import { PROVIDERS } from "./providers";
import { buildProviderStats } from "./stats";
import { StatsView } from "./StatsView";
import type { Station } from "./types";

type Time = { follow: boolean; day: number; minutes: number };
const clockOf = (t: Time) => (t.follow ? zurichClock() : clockFor(t.day, t.minutes));
const whenOf = (t: Time) => `${t.follow || t.day === 0 ? "today" : "tomorrow"} ${formatClock(clockOf(t).minutes)}`;

function TimeFilter({ value, set }: { value: Time; set: (v: Time) => void }) {
  useEffect(() => {
    if (!value.follow) return;
    const id = window.setInterval(() => set({ follow: true, day: 0, minutes: zurichClock().minutes }), 60_000);
    return () => window.clearInterval(id);
  }, [value.follow, set]);
  const m = clockOf(value).minutes;
  const pick = (day: number) => set({ follow: false, day, minutes: m });
  return (
    <div>
      <div className="chips">
        <button type="button" className={value.follow ? "chip on" : "chip"} onClick={() => set({ follow: true, day: 0, minutes: zurichClock().minutes })}>Now</button>
        <button type="button" className={!value.follow && value.day === 0 ? "chip on" : "chip"} onClick={() => pick(0)}>Today</button>
        <button type="button" className={!value.follow && value.day === 1 ? "chip on" : "chip"} onClick={() => pick(1)}>Tomorrow</button>
      </div>
      <label className="range">
        <input type="range" aria-label="Time of day" min={0} max={1425} step={15} value={m - (m % 15)} onChange={(e) => set({ follow: false, day: value.day, minutes: Number(e.target.value) })} />
        <output>{formatClock(m)}</output>
      </label>
    </div>
  );
}

const rank = (s: Station) => (s.priceKwh && s.priceKwh > 0.05 ? s.priceKwh : 99);
const cheapest = (a: Ranked<Station>, b: Ranked<Station>) => {
  if (a.km != null && b.km != null) {
    if (a.km <= 25 && b.km <= 25) return rank(a.item) - rank(b.item) || a.km - b.km;
    return a.km - b.km;
  }
  return rank(a.item) - rank(b.item);
};

export default defineCategory<Station>({
  id: "charging", label: "EV Charging", shortLabel: "Charging", icon: "⚡", accent: "#15803d", noun: "stations",
  searchPlaceholder: "Search a place, city or station", curated: false, cluster: true, maxList: 60,
  async load() {
    const s = await loadStations();
    return { items: s.stations, status: `Updated ${formatWhen(s.generatedAt)} · Tesla prices: ${s.sources.teslaPriceSource}${s.sources.teslaPriceUpdatedAt ? ` (${formatWhen(s.sources.teslaPriceUpdatedAt)})` : ""}` };
  },
  prepare(items, st) { const c = clockOf(st.time); return items.map((s) => ({ ...s, priceKwh: livePrice(s, c) })); },
  include: (s, q) => !!q || !/teststation/i.test(s.name),
  filters: [
    { kind: "custom", id: "time", isActive: (v: Time) => !v.follow, label: "Time of day", default: { follow: true, day: 0, minutes: 0 }, render: (v, set) => <TimeFilter value={v} set={set} /> },
    { kind: "range", id: "maxPrice", label: "Max CHF/kWh", min: 0.2, max: 1.2, step: 0.01, default: 1.2, format: (v) => v.toFixed(2), test: (s, v) => s.priceKwh == null || s.priceKwh <= v },
    { kind: "choice", id: "kw", label: "Charging power", default: "0", options: [{ value: "0", label: "Any" }, { value: "43", label: "Fast DC" }, { value: "100", label: "100+ kW" }, { value: "150", label: "150+ kW" }], test: (s, v) => v === "0" || (s.powerKw ?? 0) >= Number(v) },
    { kind: "toggle", id: "free", label: "Free", test: (s) => isFreePrice(s.priceKwh) },
    { kind: "toggle", id: "unknown", always: true, label: "Show unknown price", test: (s, v) => v || s.priceKwh != null },
    { kind: "multi", id: "providers", label: "Networks", options: PROVIDERS.map((p) => ({ value: p.id, label: p.label })), default: PROVIDERS.filter((p) => p.defaultOn).map((p) => p.id), test: (s, v: string[]) => v.includes(s.provider) },
  ],
  searchText: (s) => `${s.name} ${s.city} ${s.address} ${s.providerLabel}`,
  sorts: [{ id: "cheap", label: "Cheapest", compare: cheapest }, { id: "distance", label: "Closest", compare: (a, b) => (a.km ?? 0) - (b.km ?? 0) }, { id: "power", label: "Fastest", compare: (a, b) => (b.item.powerKw ?? 0) - (a.item.powerKw ?? 0) }],
  nearSort: "cheap",
  marker: (s) => ({ color: priceColor(s.priceKwh), label: formatPrice(s.priceKwh), wide: true }),
  legend: [["#0f766e", "Free"], ["#1f9d55", "≤0.35"], ["#7aa317", "≤0.50"], ["#d08912", "≤0.65"], ["#c2412d", ">0.65"]].map(([color, label]) => ({ color, label })),
  row: (s) => ({ subtitle: [s.providerLabel, s.city, s.powerKw ? `${Math.round(s.powerKw)} kW` : ""].filter(Boolean).join(" · "), badge: formatPrice(s.priceKwh) }),
  detail: (s, st) => (
    <>
      <p className="eyebrow">{s.providerLabel}</p>
      <h2>{s.name}</h2>
      <p className="muted">{s.address || s.city}</p>
      <div className="hero" style={{ color: priceColor(s.priceKwh) }}>{formatPrice(s.priceKwh)} <small>CHF/kWh at {formatClock(clockOf(st.time).minutes)}</small></div>
      <Facts items={[["Power", s.powerKw ? `${Math.round(s.powerKw)} kW` : null], ["Plugs", s.plugs.join(" · ") || null], [s.provider === "tesla" ? "Stalls" : "Free at last update", s.provider === "tesla" ? String(s.total) : `${s.available}/${s.total}`]]} />
      {s.fees.length ? <p className="note">{s.fees.join(" · ")}</p> : null}
      {s.tou.length ? <div className="tou">{s.tou.map((w, i) => <div key={i}><span>{w.start}–{w.end}{w.days?.length ? ` · ${w.days.map((d) => d.slice(0, 3)).join(" ")}` : ""}</span><strong>{w.priceKwh.toFixed(2)}</strong></div>)}</div> : null}
      <p className="muted small">Price source: {s.priceSource}{s.priceUpdatedAt ? ` · ${formatWhen(s.priceUpdatedAt)}` : ""}</p>
      <Links links={[["Navigate", s.mapsUrl]]} />
    </>
  ),
  extraView: { label: "Compare networks", render: (items, st) => <StatsView rows={buildProviderStats(items, clockOf(st.time))} whenLabel={whenOf(st.time)} /> },
});
