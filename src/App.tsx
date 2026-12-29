import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORIES, getCategory } from "./categories";
import type { Category, FilterDef, FilterState, LatLng, Loaded, Place } from "./categories/types";
import { MapView } from "./components/MapView";
import { CountryTag } from "./components/ui";
import { searchPlaces } from "./lib/places";
import { COUNTRIES, fmtKm, fmtVerified, haversineKm, norm, suggestEditUrl, suggestPlaceUrl, travelHint } from "./lib/util";

const cache = new Map<string, Promise<Loaded<Place>>>();
function loadCat(c: Category) {
  let p = cache.get(c.id);
  if (!p) { p = c.load(); cache.set(c.id, p); p.catch(() => cache.delete(c.id)); }
  return p;
}
const defaults = (c: Category): FilterState => Object.fromEntries(c.filters.map((f) => [f.id, f.kind === "toggle" ? !!f.default : f.default]));
const params = () => new URLSearchParams(location.search);
type Origin = LatLng & { label: string };

export default function App() {
  const [catId, setCatId] = useState(() => getCategory(params().get("category")).id);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [locErr, setLocErr] = useState("");
  const cat = getCategory(catId);

  useEffect(() => {
    const on = () => setCatId(getCategory(params().get("category")).id);
    addEventListener("popstate", on);
    return () => removeEventListener("popstate", on);
  }, []);
  useEffect(() => { document.title = `${cat.label} · SwissMap`; }, [cat]);

  const go = (id: string) => { if (id === catId) return; history.pushState(null, "", `?category=${id}`); setCatId(id); };
  const locate = () => {
    setLocErr("");
    if (origin?.label === "you") return setOrigin(null);
    if (!navigator.geolocation) return setLocErr("Location is not available in this browser.");
    navigator.geolocation.getCurrentPosition((p) => setOrigin({ lat: p.coords.latitude, lng: p.coords.longitude, label: "you" }), () => setLocErr("Couldn't get your location. Search for a town instead."), { timeout: 10000 });
  };

  return (
    <div className="app" style={{ ["--accent" as string]: cat.accent }}>
      <header className="top">
        <a className="brand" href="/" aria-label="SwissMap home"><span className="logo">✚</span><span>SwissMap</span></a>
        <nav className="cats" aria-label="Categories">
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" aria-pressed={c.id === catId} className={c.id === catId ? "cat on" : "cat"} style={c.id === catId ? { background: c.accent, borderColor: c.accent } : undefined} onClick={() => go(c.id)}>
              <span aria-hidden>{c.icon}</span><span className="long">{c.label}</span><span className="short">{c.shortLabel}</span>
            </button>
          ))}
        </nav>
        <div className="actions">
          <button type="button" className={origin?.label === "you" ? "btn on" : "btn"} onClick={locate} title="Near me">◎ <span>Near me</span></button>
          <a className="btn" href={suggestPlaceUrl(cat)} target="_blank" rel="noreferrer" title="Suggest a place">+ <span>Suggest a place</span></a>
        </div>
      </header>
      {locErr ? <div className="toast" role="status" onClick={() => setLocErr("")}>{locErr}</div> : null}
      <View key={cat.id} cat={cat} origin={origin} setOrigin={setOrigin} />
    </div>
  );
}

function View({ cat, origin, setOrigin }: { cat: Category; origin: Origin | null; setOrigin: (o: Origin | null) => void }) {
  const [data, setData] = useState<Loaded<Place> | null>(null);
  const [error, setError] = useState("");
  const [state, setState] = useState<FilterState>(() => defaults(cat));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState(cat.sorts[0].id);
  const [selId, setSelId] = useState<string | null>(() => params().get("place"));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sheet, setSheet] = useState<"peek" | "open">(selId ? "open" : "peek");
  const [extra, setExtra] = useState(false);
  const [sugg, setSugg] = useState<{ id: string; label: string; lat: number; lng: number }[]>([]);
  const [suggOpen, setSuggOpen] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  const load = useCallback(() => { setError(""); loadCat(cat).then(setData).catch((e: Error) => setError(e.message)); }, [cat]);
  useEffect(load, [load]);
  useEffect(() => {
    if (origin) setSort(cat.nearSort ?? "distance");
    else setSort((s) => (s === "distance" ? cat.sorts[0].id : s));
  }, [origin, cat]);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setSugg([]); return; }
    let live = true;
    const t = setTimeout(() => searchPlaces(q).then((r) => live && setSugg(r.slice(0, 4))).catch(() => live && setSugg([])), 250);
    return () => { live = false; clearTimeout(t); };
  }, [query]);
  useEffect(() => {
    const u = new URLSearchParams({ category: cat.id });
    if (selId) u.set("place", selId);
    history.replaceState(null, "", `?${u}`);
    body.current?.scrollTo(0, 0);
  }, [selId, cat]);

  const setters = useMemo(() => Object.fromEntries(cat.filters.map((f) => [f.id, (v: any) => setState((s) => ({ ...s, [f.id]: v }))])), [cat]);
  const prepared = useMemo(() => (data ? (cat.prepare ? cat.prepare(data.items, state) : data.items) : []), [data, state, cat]);
  const items = useMemo(() => {
    const q = norm(query.trim());
    const words = q.split(/\s+/).filter(Boolean);
    return prepared.filter((p) => {
      if (cat.include && !cat.include(p, q)) return false;
      for (const f of cat.filters) {
        if (!f.test) continue;
        const v = state[f.id];
        if (f.kind === "toggle" && !f.always && !v) continue;
        if (!f.test(p, v, state)) return false;
      }
      if (!words.length) return true;
      const hay = norm(cat.searchText(p));
      return words.every((w) => hay.includes(w));
    });
  }, [prepared, state, query, cat]);
  const ranked = useMemo(() => {
    const r = items.map((item) => ({ item, km: origin ? haversineKm(origin.lat, origin.lng, item.lat, item.lng) : null }));
    const s = cat.sorts.find((x) => x.id === sort) ?? cat.sorts[0];
    return r.sort(s.compare);
  }, [items, origin, sort, cat]);
  const selected = selId ? prepared.find((p) => p.id === selId) ?? null : null;
  const onSelect = useCallback((id: string) => { setSelId(id); setSheet("open"); setFiltersOpen(false); setExtra(false); }, []);
  const base = defaults(cat);
  const active = cat.filters.filter((f) => (f.kind === "custom" ? !!f.isActive?.(state[f.id]) : JSON.stringify(state[f.id]) !== JSON.stringify(base[f.id]))).length;
  const toggles = cat.filters.filter((f) => f.kind === "toggle");
  const others = cat.filters.filter((f) => f.kind !== "toggle");
  const km = selected && origin ? haversineKm(origin.lat, origin.lng, selected.lat, selected.lng) : null;
  const verified = selected && cat.verified?.(selected);

  return (
    <main className="stage">
      <aside className={`panel ${sheet}${filtersOpen ? " filtering" : ""}`}>
        <button type="button" className="handle" aria-expanded={sheet === "open"} onClick={() => setSheet(sheet === "open" ? "peek" : "open")}>
          <i />{sheet === "open" ? "Show map" : `Show list · ${data ? items.length.toLocaleString("en-CH") : "…"} ${cat.noun}`}
        </button>
        {!selected ? (
          <div className="controls">
            <div className="searchrow">
              <div className="search">
                <input type="search" value={query} placeholder={cat.searchPlaceholder} aria-label="Search" onChange={(e) => { setQuery(e.target.value); setSuggOpen(true); }} onFocus={() => setSuggOpen(true)} onBlur={() => setTimeout(() => setSuggOpen(false), 150)} onKeyDown={(e) => { if (e.key === "Enter") { setSuggOpen(false); setSheet("open"); } }} />
                {suggOpen && sugg.length ? (
                  <div className="sugg">{sugg.map((s) => <button key={s.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setOrigin({ lat: s.lat, lng: s.lng, label: s.label }); setQuery(""); setSuggOpen(false); }}>📍 Near {s.label}</button>)}</div>
                ) : null}
              </div>
              <button type="button" className={filtersOpen ? "btn on" : "btn"} aria-expanded={filtersOpen} onClick={() => { setFiltersOpen(!filtersOpen); if (!filtersOpen) setSheet("open"); }}>Filters{active ? ` · ${active}` : ""}</button>
            </div>
            {origin ? <div className="origin">Distances from <b>{origin.label}</b><button type="button" onClick={() => setOrigin(null)} aria-label="Clear location">×</button></div> : null}
            {filtersOpen ? (
              <div className="filters">
                {others.map((f) => <Filter key={f.id} f={f} v={state[f.id]} set={setters[f.id]} />)}
                {toggles.length ? <div className="chips">{toggles.map((f) => <button key={f.id} type="button" aria-pressed={!!state[f.id]} className={state[f.id] ? "chip on" : "chip"} onClick={() => setters[f.id](!state[f.id])}>{f.label}</button>)}</div> : null}
                {cat.filterNote ? <p className="note">{cat.filterNote}</p> : null}
                <div className="filterfoot">
                  <button type="button" className="link" onClick={() => setState(defaults(cat))}>Reset</button>
                  <button type="button" className="btn primary" onClick={() => setFiltersOpen(false)}>Show {items.length.toLocaleString("en-CH")} {cat.noun}</button>
                </div>
              </div>
            ) : (
              <>
              {cat.filters.map((f) => f.kind === "choice" && f.quickRow ? <div key={f.id} className="chips quick qrow" role="group" aria-label={f.label}>{f.options.map((o) => <button key={o.value} type="button" title={COUNTRIES[o.value]?.name ?? "Switzerland + border region"} aria-pressed={state[f.id] === o.value} className={state[f.id] === o.value ? "chip on" : "chip"} onClick={() => setters[f.id](o.value)}>{o.label}</button>)}</div> : null)}
              <div className="chips quick">{cat.filters.flatMap((f) => f.kind === "choice" && f.quick ? f.options.filter((o) => o.value !== f.default && o.value.length > 2).map((o) => <button key={f.id + o.value} type="button" aria-pressed={state[f.id] === o.value} className={state[f.id] === o.value ? "chip on" : "chip"} onClick={() => setters[f.id](state[f.id] === o.value ? f.default : o.value)}>{o.label}</button>) : [])}{toggles.slice(0, 6).map((f) => <button key={f.id} type="button" aria-pressed={!!state[f.id]} className={state[f.id] ? "chip on" : "chip"} onClick={() => setters[f.id](!state[f.id])}>{f.label}</button>)}</div>
              </>
            )}
          </div>
        ) : null}
        <div className="body" ref={body}>
          {error ? <div className="empty"><p>{error}</p><button className="btn" onClick={load}>Try again</button></div>
          : !data ? <div className="empty">Loading {cat.noun}…</div>
          : selected ? (
            <article className="detail">
              <button type="button" className="link back" onClick={() => setSelId(null)}>← All {cat.noun}</button>
              {cat.detail(selected, state)}
              {km != null ? <p className="travel">{fmtKm(km)} from {origin!.label} · {travelHint(km)} (estimate)</p> : null}
              {cat.curated ? (
                <footer className="meta">
                  {verified ? <span className="verified">✓ Verified {fmtVerified(verified)}</span> : <span />}
                  <a href={suggestEditUrl(cat, selected)} target="_blank" rel="noreferrer">Suggest an edit</a>
                </footer>
              ) : null}
            </article>
          ) : (
            <>
              <div className="listhead">
                <strong>{items.length.toLocaleString("en-CH")} {cat.noun}</strong>
                <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>{cat.sorts.filter((s) => s.id !== "distance" || origin).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
              </div>
              {cat.extraView ? <button type="button" className="btn wide" onClick={() => setExtra(!extra)}>{extra ? "Back to map" : cat.extraView.label}</button> : null}
              {!ranked.length ? <div className="empty"><p>Nothing matches these filters.</p><button className="btn" onClick={() => { setState(defaults(cat)); setQuery(""); }}>Clear filters</button></div> : null}
              <ul className="list">
                {ranked.slice(0, cat.maxList ?? 500).map(({ item, km }) => {
                  const r = cat.row(item);
                  return (
                    <li key={item.id}><button type="button" onClick={() => onSelect(item.id)}>
                      <span className="dot" style={{ background: cat.marker(item).color }} />
                      <span className="rowmain"><strong>{item.name}</strong><small>{r.tag ? <CountryTag code={r.tag} /> : null}{r.subtitle}{km != null ? ` · ${fmtKm(km)}` : ""}</small></span>
                      {r.badge ? <span className="badge">{r.badge}</span> : null}
                    </button></li>
                  );
                })}
              </ul>
              {cat.maxList && ranked.length > cat.maxList ? <p className="muted small center">Showing the top {cat.maxList}. Zoom the map or search to find more.</p> : null}
              <p className="muted small center">{data.status ?? "Data from official websites, public directories and OpenStreetMap. Check with the venue before you go."}</p>
            </>
          )}
        </div>
      </aside>
      <section className="mapwrap">
        <MapView cat={cat} items={items} fitKey={cat.filters.filter((f) => f.kind === "choice" && f.refit).map((f) => state[f.id]).join("|")} selected={selected} origin={origin} onSelect={onSelect} />
        <div className="legend">{cat.legend.map((l) => <span key={l.label}><i className="dot" style={{ background: l.color }} />{l.label}</span>)}</div>
        {extra && cat.extraView ? <div className="overlay"><button className="btn close" onClick={() => setExtra(false)}>Close</button>{cat.extraView.render(prepared, state)}</div> : null}
      </section>
    </main>
  );
}

function Filter({ f, v, set }: { f: FilterDef<any>; v: any; set: (v: any) => void }) {
  return (
    <fieldset>
      <legend>{f.label}</legend>
      {f.kind === "custom" ? f.render(v, set)
      : f.kind === "range" ? <label className="range"><input type="range" aria-label={f.label} min={f.min} max={f.max} step={f.step} value={v} onChange={(e) => set(Number(e.target.value))} /><output>{f.format(v)}</output></label>
      : f.kind === "choice" ? <div className="chips">{f.options.map((o) => <button key={o.value} type="button" aria-pressed={v === o.value} className={v === o.value ? "chip on" : "chip"} onClick={() => set(o.value)}>{o.label}</button>)}</div>
      : f.kind === "multi" ? <div className="chips">{f.options.map((o) => { const on = (v as string[]).includes(o.value); return <button key={o.value} type="button" aria-pressed={on} className={on ? "chip on" : "chip"} onClick={() => set(on ? v.filter((x: string) => x !== o.value) : [...v, o.value])}>{o.label}</button>; })}</div>
      : null}
    </fieldset>
  );
}
