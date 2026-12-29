import { useEffect, useRef } from "react";
import L from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import type { Category, LatLng, Place } from "../categories/types";
import { esc } from "../lib/util";

const CH: L.LatLngTuple[] = [[45.85, 6.0], [47.8, 10.45]];

type Props = { fitKey?: string; cat: Category; items: Place[]; selected: Place | null; origin: LatLng | null; onSelect: (id: string) => void };

function icon(cat: Category, p: Place, sel: boolean) {
  const m = cat.marker(p);
  const w = m.wide ? 42 : 28;
  return L.divIcon({ className: "pin-wrap", html: `<div class="pin${m.wide ? " wide" : ""}${sel ? " sel" : ""}" style="background:${m.color}">${esc(m.label)}</div>`, iconSize: [w, 26], iconAnchor: [w / 2, 13] });
}

export function MapView({ fitKey = "", cat, items, selected, origin, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<any>(null);
  const markers = useRef(new Map<string, { m: L.Marker; p: Place }>());
  const prevSel = useRef<string | null>(null);
  const fitted = useRef("");

  useEffect(() => {
    const m = L.map(el.current!, { zoomControl: false, zoomSnap: 0.25 });
    m.fitBounds(CH);
    L.control.zoom({ position: "topright" }).addTo(m);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap contributors", maxZoom: 19 }).addTo(m);
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current!);
    return () => {
      fitted.current = ""; ro.disconnect();
      // Leaflet 1.x leaves a zoom-transition timer pending; it throws if the map is removed mid-animation.
      (m as any)._animatingZoom = false;
      m.stop(); m.remove(); map.current = null; layer.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current!;
    const g: any = cat.cluster
      ? new (MarkerClusterGroup as any)({ showCoverageOnHover: false, maxClusterRadius: 50, chunkedLoading: true, iconCreateFunction: (c: any) => L.divIcon({ className: "pin-wrap", html: `<div class="cluster" style="background:${cat.accent}">${c.getChildCount()}</div>`, iconSize: [38, 38] }) })
      : L.layerGroup();
    g.addTo(m);
    layer.current = g;
    return () => { g.remove(); layer.current = null; };
  }, [cat]);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    markers.current.clear();
    const list = items.map((p) => {
      const mk = L.marker([p.lat, p.lng], { icon: icon(cat, p, p.id === prevSel.current), title: p.name, zIndexOffset: p.id === prevSel.current ? 1000 : 0 });
      mk.on("click", () => onSelect(p.id));
      markers.current.set(p.id, { m: mk, p });
      return mk;
    });
    if (cat.cluster) g.addLayers(list); else list.forEach((mk) => g.addLayer(mk));
  }, [cat, items, onSelect]);

  useEffect(() => {
    const m = map.current!;
    const outside = items.some((p) => !L.latLngBounds(CH).pad(0.02).contains([p.lat, p.lng]));
    const key = cat.id + (fitKey || outside);
    if (!items.length || fitted.current === key) return;
    const first = !fitted.current;
    fitted.current = key;
    if (origin) { if (first) m.setView([origin.lat, origin.lng], 11); }
    else if (cat.cluster) m.fitBounds(CH);
    else m.fitBounds(L.latLngBounds(items.map((p) => [p.lat, p.lng] as [number, number])), { paddingTopLeft: [30, 50], paddingBottomRight: [30, window.innerWidth < 800 ? (fitKey ? 215 : 170) : 40], maxZoom: 11 });
  }, [cat, items, origin]);

  useEffect(() => {
    if (!origin) return;
    const c = L.circleMarker([origin.lat, origin.lng], { radius: 8, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }).addTo(map.current!);
    map.current!.setView([origin.lat, origin.lng], 11.5);
    return () => { c.remove(); };
  }, [origin]);

  useEffect(() => {
    const old = prevSel.current && markers.current.get(prevSel.current);
    if (old) { old.m.setIcon(icon(cat, old.p, false)); old.m.setZIndexOffset(0); }
    prevSel.current = selected?.id ?? null;
    if (!selected) return;
    const cur = markers.current.get(selected.id);
    if (cur) { cur.m.setIcon(icon(cat, cur.p, true)); cur.m.setZIndexOffset(1000); }
    const m = map.current!;
    const z = Math.max(m.getZoom(), cat.cluster ? 13 : 11);
    const mobile = window.innerWidth < 800;
    const pt = m.project([selected.lat, selected.lng], z).add([0, mobile ? m.getSize().y * 0.25 : 0]);
    m.setView(m.unproject(pt, z), z);
    // eslint-disable-next-line
  }, [selected?.id, cat]);

  return <div ref={el} className="map" />;
}
