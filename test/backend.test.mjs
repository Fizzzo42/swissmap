import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import worker from "../worker/index.ts";
import { evaluateTariff, currentTeslaPrice } from "../server/prices.ts";
import { zurichClock, parseHhmm, inTimeWindow, formatChf } from "../server/time.ts";
import { loadOcpiStations } from "../server/ocpi.ts";
import { loadTeslaStations } from "../server/tesla.ts";
import { OSM_WATCH, diffOsm, fetchOsm, overpassQuery, OVERPASS_ENDPOINTS } from "../shared/osm.mjs";
import { makeEnv, snapshot, upstream } from "./fixture.mjs";
import { serve } from "./harness.mjs";

const req = (env, p, init) => worker.fetch(new Request(p.startsWith("http") ? p : "https://swissmap.coolsolutions.ch" + p, init), env, {});
const auth = { method: "POST", headers: { authorization: "Bearer test-only" } };
const noon = { weekday: "MONDAY", minutes: 720, hhmm: "12:00" };
const quiet = (t) => t.mock.method(console, "error", () => {});

test("time helpers", () => {
  assert.deepEqual(zurichClock(new Date("2026-12-28T11:30:00Z")), { weekday: "MONDAY", minutes: 750, hhmm: "12:30" });
  assert.equal(parseHhmm("24:00"), 1440); assert.equal(parseHhmm("25:00"), null);
  assert.ok(inTimeWindow(60, "22:00", "06:00")); assert.ok(!inTimeWindow(720, "22:00", "06:00"));
  assert.equal(formatChf(null), "–");
});

test("tariff evaluation", () => {
  const c = (type, price, vat) => ({ type, price, vat });
  const r = evaluateTariff({ tax_included: "NO", elements: [
    { restrictions: { start_time: "20:00", end_time: "06:00" }, price_components: [c("ENERGY", 0.2, 10)] },
    { price_components: [c("ENERGY", 0.5, 10), c("FLAT", 1, 0), c("PARKING_TIME", 3, 0)] },
    { restrictions: { min_duration: 3600 }, price_components: [c("TIME", 2, 0)] },
  ] }, noon);
  assert.equal(r.priceKwh, 0.55);
  assert.deepEqual(r.fees, ["Start fee CHF 1.00", "CHF 2.00/h after 60 min", "CHF 3.00/h parking"]);
  assert.equal(r.tou[0].priceKwh, 0.22);
  assert.equal(evaluateTariff(undefined).priceKwh, null);
  assert.equal(currentTeslaPrice({ rates: [0.5], tou: [{ start: "10:00", end: "14:00", rates: [0.3] }] }, noon).priceKwh, 0.3);
});

test("OCPI and Tesla loaders", async (t) => {
  t.mock.method(globalThis, "fetch", upstream());
  const { stations, locationCount } = await loadOcpiStations();
  assert.equal(locationCount, 4); assert.equal(stations.length, 3);
  assert.deepEqual([stations[0].name, stations[0].provider, stations[0].powerKw, stations[0].available, stations[0].total, stations[0].priceKwh], ["Fast One", "ionity", 350, 1, 2, 0.7]);
  assert.deepEqual(stations[0].plugs, ["CCS"]);
  assert.equal(stations[1].name, "JOYA Bern");
  assert.equal(stations[2].providerLabel, "Local");
  const a = await loadTeslaStations();
  assert.equal(a.stations.length, 1); assert.equal(a.stations[0].priceKwh, 0.45); assert.equal(a.stations[0].name, "Dietikon");
  const b = await loadTeslaStations("tok");
  assert.equal(b.stations[0].priceKwh, 0.33); assert.match(b.priceSource, /live/);
});

test("OSM fetch fallback and diff", async (t) => {
  const w = OSM_WATCH[0];
  assert.match(overpassQuery(w), /padel/);
  let n = 0;
  t.mock.method(globalThis, "fetch", async (u) => { n++; return u === OVERPASS_ENDPOINTS[0] ? new Response("", { status: 504 }) : Response.json({ elements: [{ type: "way", id: 2, center: { lat: 47, lon: 8 }, tags: { name: "X", amenity: "library" } }, { type: "node", id: 3 }] }); });
  const els = await fetchOsm(w);
  assert.equal(n, 2); assert.equal(els.length, 1); assert.equal(els[0].kind, "library");
  const curated = [{ name: "Known", osmId: "node/1", lat: 46.5, lng: 7 }, { name: "Gone", osmId: "node/9", lat: 46, lng: 6 }];
  const E = [{ id: "node/1", lat: 46.5, lng: 7, hours: "new" }, { id: "node/2", lat: 47, lng: 8 }, { id: "node/3", lat: 47.0001, lng: 8 }];
  const first = diffOsm(w, E, curated, null);
  assert.ok(first.summary.baseline); assert.equal(first.summary.candidateCount, 1);
  const d = diffOsm(w, E, curated, { "node/1": "old", "node/5": "" }).summary;
  assert.deepEqual([d.added, d.removed, d.hoursChanged.length, d.missingCurated[0].place], [2, 1, 1, "Gone"]);
});

test("routing and legacy redirects", async () => {
  const env = makeEnv();
  assert.equal((await req(env, "https://thermemap.coolsolutions.ch/")).headers.get("location"), "https://swissmap.coolsolutions.ch/?category=therme");
  assert.equal((await req(env, "https://swiss-charge-map.coolsolutions.ch/")).status, 301);
  assert.deepEqual(await (await req(env, "/api/health")).json(), { ok: true });
  assert.equal((await req(env, "/api/nope")).status, 404);
  assert.equal((await req(env, "/data/padel.json")).status, 200);
});

test("stations, refresh and freshness", async (t) => {
  quiet(t);
  const env = makeEnv();
  const f = t.mock.method(globalThis, "fetch", upstream({ down: true }));
  assert.equal((await req(env, "/api/stations")).status, 502);
  f.mock.mockImplementation(upstream());
  assert.equal((await (await req(env, "/api/stations")).json()).stations.length, 4);
  assert.equal((await req(env, "/api/refresh", { method: "POST" })).status, 401);
  assert.equal((await req(env, "/api/refresh", auth)).status, 200);
  assert.equal((await (await req(env, "/api/refresh?scope=osm", auth)).json()).ok, true);
  const fr = await (await req(env, "/api/freshness")).json();
  assert.equal(fr.ev.stations, 4); assert.equal(fr.datasets.length, 3); assert.ok(fr.osm.ok);
  f.mock.mockImplementation(upstream({ down: true }));
  assert.equal((await req(env, "/api/refresh", auth)).status, 502);
  assert.equal((await req(env, "/api/stations")).status, 200);
  await req(env, "/api/refresh?scope=osm", auth);
  const osm = await env.STATIONS.get("freshness:osm", "json");
  assert.ok(osm.ok && osm.lastFailedAttempt);
});

test("cron fallback", async (t) => {
  quiet(t);
  const env = makeEnv();
  const f = t.mock.method(globalThis, "fetch", upstream());
  await worker.scheduled({ scheduledTime: Date.now() }, env);
  const meta = await env.STATIONS.get("freshness:ev", "json");
  assert.ok(meta.ok);
  const calls = f.mock.callCount();
  await worker.scheduled({ scheduledTime: Date.now() + 3600e3 }, env);
  assert.equal(f.mock.callCount(), calls);
  f.mock.mockImplementation(upstream({ down: true }));
  await worker.scheduled({ scheduledTime: Date.now() + 24 * 3600e3 }, env);
  const after = await env.STATIONS.get("freshness:ev", "json");
  assert.equal(after.ok, false); assert.equal(after.lastRefresh, meta.lastRefresh);
});

test("OIDC-protected ingest", async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  t.mock.method(globalThis, "fetch", upstream({ jwk: { ...publicKey.export({ format: "jwk" }), kid: "k" } }));
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jwt = (o = {}) => {
    const m = b({ alg: "RS256", kid: "k" }) + "." + b({ iss: "https://token.actions.githubusercontent.com", aud: "swissmap-ingest", job_workflow_ref: "Fizzzo42/swissmap/.github/workflows/refresh-data.yml@refs/heads/main", repository: "Fizzzo42/swissmap", ref: "refs/heads/main", exp: Date.now() / 1000 + 600, ...o });
    return { authorization: "Bearer " + m + "." + sign("sha256", Buffer.from(m), privateKey).toString("base64url") };
  };
  const env = makeEnv();
  const ing = (p, body, headers = jwt()) => req(env, "/api/ingest/" + p, { headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
  for (const h of [{}, jwt({ ref: "refs/heads/x" }), jwt({ exp: 1 }), jwt({ aud: "other" })]) assert.equal((await ing("osm/padel", null, h)).status, 401);
  const q = (n) => "stations?count=" + n + "&generatedAt=" + new Date().toISOString();
  assert.equal((await ing(q(10), snapshot())).status, 422);
  assert.equal((await ing(q(5000), snapshot())).status, 200);
  assert.equal((await ing(q(2000), snapshot())).status, 422);
  assert.equal((await env.STATIONS.get("freshness:ev", "json")).source, "github-actions");
  assert.equal(await (await ing("osm/padel")).json(), null);
  assert.equal((await ing("osm", { checkedAt: "x", ok: true, errors: [], categories: [], snapshots: { padel: { a: "" } } })).status, 200);
  assert.deepEqual(await (await ing("osm/padel")).json(), { a: "" });
  assert.equal((await ing("osm/none")).status, 404);
});

test("freshness report script", async () => {
  const env = makeEnv();
  await env.STATIONS.put("snapshot", JSON.stringify(snapshot()));
  const srv = await serve((r) => worker.fetch(r, env, {}));
  try {
    const { stdout } = await promisify(execFile)(process.execPath, ["scripts/freshness-check.mjs", "--skip-urls", "--skip-osm", "--stale-months", "0"], { env: { ...process.env, SWISSMAP_URL: srv.url } });
    assert.match(stdout, /EV snapshot: 20/);
    assert.match(stdout, /- \[padel\]/);
  } finally { await srv.close(); }
});
