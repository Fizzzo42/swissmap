#!/usr/bin/env node
// Uploads fresh data to the Worker from GitHub Actions, authenticated with an OIDC token.
// Usage: node scripts/push-data.mjs stations|osm
import { readFileSync } from "node:fs";
import { OSM_WATCH, diffOsm, fetchOsm } from "../shared/osm.mjs";

const LIVE = process.env.SWISSMAP_URL || "https://swissmap.coolsolutions.ch";
const root = (p) => new URL("../" + p, import.meta.url);

async function oidc() {
  const res = await fetch(process.env.ACTIONS_ID_TOKEN_REQUEST_URL + "&audience=swissmap-ingest", { headers: { Authorization: "Bearer " + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } });
  if (!res.ok) throw new Error("OIDC token request failed: " + res.status);
  return (await res.json()).value;
}
async function call(path, body) {
  const res = await fetch(LIVE + "/api/ingest/" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + (await oidc()), "Content-Type": "application/json" }, body });
  if (!res.ok) throw new Error(path + ": HTTP " + res.status + " " + (await res.text()).slice(0, 300));
  return res.json();
}

if (process.argv[2] === "stations") {
  const raw = readFileSync(root("data/snapshot.json"), "utf8");
  const s = JSON.parse(raw);
  console.log(await call("stations?count=" + s.stations.length + "&generatedAt=" + encodeURIComponent(s.generatedAt), raw));
} else if (process.argv[2] === "osm") {
  const result = { checkedAt: new Date().toISOString(), ok: true, errors: [], categories: [], snapshots: {} };
  for (const w of OSM_WATCH) {
    try {
      const prev = await call("osm/" + w.category);
      let elements;
      for (let i = 0; ; i++) {
        try { elements = await fetchOsm(w); break; } catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, 30000)); }
      }
      const { snapshot, summary } = diffOsm(w, elements, JSON.parse(readFileSync(root("public/data/" + w.file), "utf8")).places, prev);
      result.snapshots[w.category] = snapshot;
      result.categories.push({ ...summary, candidates: summary.candidates.slice(0, 25) });
    } catch (e) { result.ok = false; result.errors.push(w.category + ": " + e.message); }
  }
  console.log(await call("osm", JSON.stringify(result)));
  if (!result.ok) { console.error(result.errors.join("\n")); process.exit(1); }
} else { console.error("Usage: push-data.mjs stations|osm"); process.exit(2); }
