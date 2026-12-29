#!/usr/bin/env node
// Monthly freshness check for SwissMap. No dependencies, Node 20+.
// Usage: node scripts/freshness-check.mjs [--out report.md] [--skip-urls] [--skip-osm] [--update-baseline] [--stale-months 6]
import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { DATASETS, OSM_WATCH, diffOsm, fetchOsm } from "../shared/osm.mjs";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
if (flag("--help")) {
  console.log("Usage: node scripts/freshness-check.mjs [--out report.md] [--skip-urls] [--skip-osm] [--update-baseline] [--stale-months N]");
  process.exit(0);
}
const root = (p) => new URL("../" + p, import.meta.url);
const BASELINE = root("data-baseline/osm-baseline.json");
const LIVE = process.env.SWISSMAP_URL || "https://swissmap.coolsolutions.ch";
const staleMonths = Number(opt("--stale-months", 6));
const now = new Date();
const data = Object.fromEntries(DATASETS.map((d) => [d.category, JSON.parse(readFileSync(root("public/data/" + d.file), "utf8"))[d.key]]));
const out = ["# SwissMap freshness report – " + now.toISOString().slice(0, 10), ""];
const cell = (s) => String(s ?? "").replace(/\|/g, "/").replace(/\s+/g, " ");

// 1. Live worker status
out.push("## Live status", "");
try {
  const f = await (await fetch(LIVE + "/api/freshness", { signal: AbortSignal.timeout(20000) })).json();
  const age = f.ev?.lastRefresh ? (now - new Date(f.ev.lastRefresh)) / 864e5 : null;
  out.push("- EV snapshot: " + (f.ev?.lastRefresh ?? "unknown") + (f.ev?.stations ? ", " + f.ev.stations + " stations" : "") + (age != null && age > 3 ? " ⚠️ older than 3 days" : ""));
  if (f.ev && !f.ev.ok) out.push("- ⚠️ Last EV cron attempt (" + f.ev.lastAttempt + ") failed: " + f.ev.error);
  out.push("- Last Worker OSM check: " + (f.osm?.checkedAt ?? "never") + (f.osm && !f.osm.ok ? " ⚠️ " + f.osm.errors.join("; ") : ""));
} catch (e) { out.push("- ⚠️ Could not read " + LIVE + "/api/freshness: " + e.message); }
for (const d of DATASETS) out.push("- " + d.category + ": " + data[d.category].length + " entries");
out.push("");

// 2. URL checks
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const CLOSED = /(dauerhaft|endgültig|definitiv|permanent) geschlossen|für immer geschlossen|permanently closed|closed permanently|définitivement fermé|fermé définitivement|fermeture définitive|chiuso definitivamente|chiusura definitiva|domain (is )?for sale|diese domain (steht zum verkauf|kaufen)/i;
const host = (u) => new URL(u).hostname.replace(/^www\./, "");
const pathOf = (u) => new URL(u).pathname.replace(/\/+$/, "").replace(/^\/(de|en|fr|it)(?=\/|$)/, "");

async function probe(url) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": UA, Accept: "text/html,*/*", "Accept-Language": "de-CH,de;q=0.9,en;q=0.8" }, signal: AbortSignal.timeout(25000) });
      const body = res.ok ? (await res.text()).slice(0, 400000) : "";
      if (!res.ok) await res.body?.cancel();
      last = { status: res.status, final: res.url || url, body };
      if (res.status < 500) return last;
    } catch (e) { last = { status: 0, error: e.cause?.code || e.message }; }
    if (last.status === 0) { const c = await curlProbe(url); if (c) return c; }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return last;
}
// Some servers reject Node's TLS handshake but accept curl.
function curlProbe(url) {
  return new Promise((resolve) => execFile("curl", ["-sL", "--compressed", "-m", "25", "--max-filesize", "8000000", "-A", UA, "-w", "\n__META__%{http_code} %{url_effective}", url], { maxBuffer: 1e7 }, (err, stdout) => {
    const i = stdout ? stdout.lastIndexOf("\n__META__") : -1;
    if (err || i < 0) return resolve(null);
    const [status, final] = stdout.slice(i + 9).split(" ");
    resolve(Number(status) ? { status: Number(status), final, body: stdout.slice(0, Math.min(i, 400000)) } : null);
  }));
}
function classify(url, r) {
  if (r.status === 404 || r.status === 410) return ["broken", "HTTP " + r.status];
  if ([401, 403, 405, 429, 999].includes(r.status)) return ["blocked", "HTTP " + r.status + " (likely bot protection)"];
  if (r.status === 0) return ["error", r.error];
  if (r.status >= 400) return ["error", "HTTP " + r.status];
  const text = r.body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
  const m = CLOSED.exec(text);
  if (m) return ["closure", "Mentions: …" + text.slice(Math.max(0, m.index - 60), m.index + 80).trim() + "…"];
  if (host(url) !== host(r.final)) return ["redirect", "New domain → " + r.final];
  if (pathOf(url) && !pathOf(r.final)) return ["redirect", "Redirects to homepage → " + r.final];
  return null;
}

if (!flag("--skip-urls")) {
  const jobs = [];
  for (const d of DATASETS) for (const p of data[d.category]) {
    for (const [kind, url] of [["site", p.url], ["booking", p.bookingUrl !== p.url ? p.bookingUrl : null]]) if (url) jobs.push({ cat: d.category, p, kind, url });
  }
  const cache = new Map();
  const found = { broken: [], closure: [], redirect: [], error: [], blocked: [] };
  let i = 0;
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (i < jobs.length) {
      const j = jobs[i++];
      if (!cache.has(j.url)) cache.set(j.url, probe(j.url));
      const c = classify(j.url, await cache.get(j.url));
      if (c) found[c[0]].push(j.cat + " | " + cell(j.p.name) + " | " + j.kind + " | " + j.url + " | " + cell(c[1]));
    }
  }));
  out.push("## Website checks", "", jobs.length + " links checked.", "");
  const titles = { broken: "Broken links (404/410)", closure: "Possible closures", redirect: "Redirects", error: "Errors / timeouts", blocked: "Blocked automated checks" };
  for (const [k, rows] of Object.entries(found)) {
    out.push("### " + titles[k] + " (" + rows.length + ")", "");
    if (rows.length) out.push("| Category | Place | Link | URL | Finding |", "|---|---|---|---|---|", ...rows.sort().map((r) => "| " + r + " |"), "");
  }
}

// 3. OSM diff
if (!flag("--skip-osm")) {
  const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : { categories: {} };
  const next = { takenAt: now.toISOString(), categories: { ...base.categories } };
  out.push("## OpenStreetMap changes", "", "Compared with baseline from " + (base.takenAt?.slice(0, 10) ?? "none (first run)") + ".", "");
  for (const w of OSM_WATCH) {
    out.push("### " + w.category, "");
    try {
      const { snapshot, summary: s } = diffOsm(w, await fetchOsm(w), data[w.category], base.categories[w.category] ?? null);
      next.categories[w.category] = snapshot;
      out.push(s.osmObjects + " OSM objects · " + s.added + " added · " + s.removed + " removed · " + s.candidateCount + " candidate venues not on SwissMap", "");
      const list = [...s.candidates].sort((a, b) => (a.kind === "library") - (b.kind === "library") || !!b.website - !!a.website);
      for (const c of list.slice(0, 40)) out.push("- " + (c.name ?? "(unnamed)") + (c.city ? ", " + c.city : "") + " [" + c.kind + "] https://www.openstreetmap.org/" + c.osmId + (c.website ? " · " + c.website : ""));
      if (list.length > 40) out.push("- … and " + (list.length - 40) + " more");
      for (const h of s.hoursChanged) out.push("- Hours changed for **" + h.place + "**: " + (h.before ?? "none") + " → " + (h.after ?? "none"));
      for (const m of s.missingCurated) out.push("- No longer in OSM: **" + m.place + "** (" + m.osmId + ")");
    } catch (e) { out.push("⚠️ " + e.message); }
    out.push("");
  }
  if (flag("--update-baseline") && Object.keys(next.categories).length) { writeFileSync(BASELINE, JSON.stringify(next)); out.push("Baseline updated in data-baseline/osm-baseline.json.", ""); }
}

// 4. Stale entries
const months = (v) => { const [y, m] = v.split("-").map(Number); return (now.getUTCFullYear() - y) * 12 + now.getUTCMonth() + 1 - m; };
const stale = DATASETS.flatMap((d) => data[d.category].filter((p) => months(p.lastVerified) >= staleMonths).map((p) => "- [" + d.category + "] " + p.name + " (" + p.lastVerified + ") " + (p.url ?? "")));
out.push("## Entries not verified for " + staleMonths + "+ months (" + stale.length + ")", "", ...stale, "");

const report = out.join("\n");
if (opt("--out")) writeFileSync(opt("--out"), report);
console.log(report);
