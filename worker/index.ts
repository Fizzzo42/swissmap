import { loadOcpiStations } from "../server/ocpi.ts";
import { loadTeslaStations } from "../server/tesla.ts";
import type { Snapshot } from "../server/types.ts";
import { DATASETS, OSM_WATCH, diffOsm, fetchOsm } from "../shared/osm.mjs";

const SNAPSHOT_KEY = "snapshot";
const EV_META_KEY = "freshness:ev";
const OSM_META_KEY = "freshness:osm";
const HOME = "https://swissmap.coolsolutions.ch";
const GH_ISSUER = "https://token.actions.githubusercontent.com";
const GH_AUDIENCE = "swissmap-ingest";
// Only this workflow, running on main, may push data. Set to your own repo in a fork.
const GH_WORKFLOW = "Fizzzo42/swissmap/.github/workflows/refresh-data.yml@refs/heads/main";

const LEGACY_REDIRECTS: Record<string, string> = {
  "swiss-charge-map.coolsolutions.ch": `${HOME}/?category=charging`,
  "thermemap.coolsolutions.ch": `${HOME}/?category=therme`,
};

interface AppEnv extends Env {
  TESLA_ACCESS_TOKEN?: string;
  REFRESH_SECRET?: string;
}

type EvMeta = { lastRefresh: string | null; stations: number | null; lastAttempt: string; ok: boolean; error?: string; source?: string };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const legacy = LEGACY_REDIRECTS[url.hostname];
    if (legacy) return Response.redirect(legacy, 301);
    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller, env) {
    const now = new Date(controller.scheduledTime);
    // Weekly on Sundays (UTC); retried daily until a check has succeeded.
    // Runs before the heavier EV rebuild so that one can't starve the other.
    const lastOsm = await env.STATIONS.get<{ ok: boolean; checkedAt: string }>(OSM_META_KEY, "json");
    const osmAge = lastOsm ? now.getTime() - Date.parse(lastOsm.checkedAt) : Infinity;
    if (!lastOsm?.ok || (now.getUTCDay() === 0 && osmAge > 12 * 3600e3)) await runOsmCheck(env);

    // Record the attempt first so an aborted run (e.g. resource limits) stays visible.
    const prev = await env.STATIONS.get<EvMeta>(EV_META_KEY, "json");
    await env.STATIONS.put(EV_META_KEY, JSON.stringify({
      lastRefresh: prev?.lastRefresh ?? null, stations: prev?.stations ?? null,
      lastAttempt: now.toISOString(), ok: false, error: "Run did not finish",
    } satisfies EvMeta));
    try {
      // The GitHub Actions workflow normally refreshes earlier; skip if the data is already fresh.
      if (prev?.lastRefresh && now.getTime() - Date.parse(prev.lastRefresh) < 12 * 3600e3) {
        await env.STATIONS.put(EV_META_KEY, JSON.stringify(prev));
        return;
      }
      await rebuild(env);
    } catch (error) {
      console.error(JSON.stringify({ message: "cron ev refresh failed", error: String(error) }));
      await env.STATIONS.put(EV_META_KEY, JSON.stringify({
        lastRefresh: prev?.lastRefresh ?? null, stations: prev?.stations ?? null,
        lastAttempt: now.toISOString(), ok: false, error: String(error),
      } satisfies EvMeta));
    }
  },
} satisfies ExportedHandler<AppEnv>;

async function handleApi(request: Request, env: AppEnv, url: URL): Promise<Response> {
  if (url.pathname === "/api/health") {
    return json({ ok: true });
  }

  if (url.pathname === "/api/stations" && request.method === "GET") {
    const cached = await env.STATIONS.get(SNAPSHOT_KEY);
    if (cached) return snapshotResponse(cached);
    try {
      return json(await rebuild(env));
    } catch (error) {
      console.error(JSON.stringify({ message: "station load failed", error: String(error) }));
      return json({ error: error instanceof Error ? error.message : "Could not load stations" }, 502);
    }
  }

  if (url.pathname === "/api/freshness" && request.method === "GET") {
    return json(await freshness(env), 200, { "Cache-Control": "public, max-age=300" });
  }

  if (url.pathname.startsWith("/api/ingest/")) {
    if (!(await githubAuthorized(request))) return json({ error: "Unauthorized" }, 401);
    return ingest(request, env, url);
  }

  if (url.pathname === "/api/refresh" && request.method === "POST") {
    if (!(await refreshAuthorized(request, env.REFRESH_SECRET))) {
      return json({ error: "Unauthorized" }, 401);
    }
    if (url.searchParams.get("scope") === "osm") return json(await runOsmCheck(env));
    try {
      return json(await rebuild(env));
    } catch (error) {
      console.error(JSON.stringify({ message: "refresh failed", error: String(error) }));
      // The previous snapshot stays in KV; report the failure to the caller.
      return json({ error: error instanceof Error ? error.message : "Could not refresh stations" }, 502);
    }
  }

  return json({ error: "Not found" }, 404);
}

async function loadDataset(env: AppEnv, file: string): Promise<Record<string, any>> {
  const res = await env.ASSETS.fetch(new Request(`${HOME}/data/${file}`));
  if (!res.ok) throw new Error(`dataset ${file}: HTTP ${res.status}`);
  return res.json();
}

async function freshness(env: AppEnv) {
  let ev = await env.STATIONS.get<EvMeta>(EV_META_KEY, "json");
  if (!ev || !ev.lastRefresh) {
    const raw = await env.STATIONS.get(SNAPSHOT_KEY);
    const generatedAt = raw ? /"generatedAt":"([^"]+)"/.exec(raw.slice(0, 200))?.[1] ?? null : null;
    ev = { lastRefresh: generatedAt, stations: ev?.stations ?? null, lastAttempt: ev?.lastAttempt ?? "", ok: ev?.ok ?? true, ...(ev?.error ? { error: ev.error } : {}) };
  }
  const osm = await env.STATIONS.get(OSM_META_KEY, "json");
  const datasets = await Promise.all(DATASETS.map(async (d) => {
    const data = await loadDataset(env, d.file);
    return { category: d.category, count: (data[d.key] as unknown[]).length, updatedAt: data.updatedAt ?? null };
  }));
  return {
    schedule: { cron: "0 4 * * *", ev: "daily (GitHub Actions 03:15 UTC, Worker fallback 04:00 UTC)", osm: "weekly on Sundays" },
    ev,
    osm,
    datasets,
  };
}

async function runOsmCheck(env: AppEnv) {
  const checkedAt = new Date().toISOString();
  const categories: unknown[] = [];
  const errors: string[] = [];
  for (const watch of OSM_WATCH) {
    try {
      const [elements, data, previous] = await Promise.all([
        fetchOsm(watch, 60000),
        loadDataset(env, watch.file),
        env.STATIONS.get<Record<string, string>>(`osm:${watch.category}`, "json"),
      ]);
      const { snapshot, summary } = diffOsm(watch, elements, data.places, previous);
      await env.STATIONS.put(`osm:${watch.category}`, JSON.stringify(snapshot));
      categories.push({ ...summary, candidates: summary.candidates.slice(0, 25) });
    } catch (error) {
      errors.push(`${watch.category}: ${String(error)}`);
    }
  }
  const result = { checkedAt, ok: errors.length === 0, errors, categories, source: "worker" };
  await storeOsm(env, result);
  return result;
}

async function rebuild(env: AppEnv): Promise<Snapshot> {
  const token = env.TESLA_ACCESS_TOKEN?.trim() || undefined;
  const [ocpi, tesla] = await Promise.all([loadOcpiStations(), loadTeslaStations(token)]);
  const snapshot: Snapshot = {
    generatedAt: new Date().toISOString(),
    sources: {
      ocpiLocations: ocpi.locationCount,
      ocpiTariffs: ocpi.tariffCount,
      teslaSites: tesla.stations.length,
      teslaPriceUpdatedAt: tesla.priceUpdatedAt,
      teslaPriceSource: tesla.priceSource,
    },
    stations: [...tesla.stations, ...ocpi.stations],
  };
  // Never replace a good snapshot with a partial one.
  const prev = await env.STATIONS.get<EvMeta>(EV_META_KEY, "json");
  if (!ocpi.stations.length || !tesla.stations.length || (prev?.stations && snapshot.stations.length < prev.stations * 0.7)) {
    throw new Error(`Refusing to store partial snapshot (${snapshot.stations.length} stations)`);
  }
  await env.STATIONS.put(SNAPSHOT_KEY, JSON.stringify(snapshot));
  await env.STATIONS.put(EV_META_KEY, JSON.stringify({
    lastRefresh: snapshot.generatedAt, stations: snapshot.stations.length, lastAttempt: snapshot.generatedAt, ok: true, source: "worker",
  } satisfies EvMeta));
  return snapshot;
}

function snapshotResponse(cached: string): Response {
  return new Response(cached, {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

async function refreshAuthorized(request: Request, secret: string | undefined): Promise<boolean> {
  const expected = secret?.trim() ?? "";
  if (!expected) return false;
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  const provided = match?.[1] ?? "";
  return secretsMatch(provided, expected);
}

async function secretsMatch(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(left, right);
}

async function storeOsm(env: AppEnv, result: { checkedAt: string; ok: boolean; errors: string[]; categories: unknown[]; source: string }) {
  if (!result.ok) {
    // Keep the last good result and note the failed attempt.
    const prev = await env.STATIONS.get<{ ok: boolean }>(OSM_META_KEY, "json");
    if (prev?.ok) return env.STATIONS.put(OSM_META_KEY, JSON.stringify({ ...prev, lastFailedAttempt: { at: result.checkedAt, errors: result.errors } }));
  }
  await env.STATIONS.put(OSM_META_KEY, JSON.stringify(result));
}

async function ingest(request: Request, env: AppEnv, url: URL): Promise<Response> {
  const now = new Date().toISOString();
  if (request.method === "GET") {
    const watch = OSM_WATCH.find((x) => url.pathname === `/api/ingest/osm/${x.category}`);
    if (!watch) return json({ error: "Not found" }, 404);
    return snapshotResponse((await env.STATIONS.get(`osm:${watch.category}`)) ?? "null");
  }
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (url.pathname === "/api/ingest/stations") {
    const stations = Number(url.searchParams.get("count"));
    const generatedAt = url.searchParams.get("generatedAt") ?? "";
    const prev = await env.STATIONS.get<EvMeta>(EV_META_KEY, "json");
    if (!Number.isInteger(stations) || stations < 1000 || (prev?.stations && stations < prev.stations * 0.7) || Number.isNaN(Date.parse(generatedAt))) {
      return json({ error: "Rejected snapshot" }, 422);
    }
    // Stored as-is: parsing megabytes of JSON exceeds the free plan's CPU budget.
    await env.STATIONS.put(SNAPSHOT_KEY, await request.arrayBuffer());
    await env.STATIONS.put(EV_META_KEY, JSON.stringify({ lastRefresh: generatedAt, stations, lastAttempt: now, ok: true, source: "github-actions" } satisfies EvMeta));
    return json({ ok: true, stations });
  }
  if (url.pathname === "/api/ingest/osm") {
    const body = (await request.json()) as { checkedAt: string; ok: boolean; errors: string[]; categories: unknown[]; snapshots: Record<string, unknown> };
    for (const watch of OSM_WATCH) {
      if (body.snapshots?.[watch.category]) await env.STATIONS.put(`osm:${watch.category}`, JSON.stringify(body.snapshots[watch.category]));
    }
    await storeOsm(env, { checkedAt: body.checkedAt, ok: body.ok, errors: body.errors, categories: body.categories, source: "github-actions" });
    return json({ ok: true });
  }
  return json({ error: "Not found" }, 404);
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const decodePart = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

/** Verifies a GitHub Actions OIDC token, so no shared secret has to be stored. */
async function githubAuthorized(request: Request): Promise<boolean> {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
    if (!token) return false;
    const [h, p, sig] = token.split(".");
    const header = decodePart(h), claims = decodePart(p);
    if (header.alg !== "RS256" || claims.iss !== GH_ISSUER || claims.aud !== GH_AUDIENCE) return false;
    if (claims.job_workflow_ref !== GH_WORKFLOW || claims.repository !== "Fizzzo42/swissmap" || claims.ref !== "refs/heads/main") return false;
    if (!(claims.exp * 1000 > Date.now())) return false;
    const { keys } = (await (await fetch(`${GH_ISSUER}/.well-known/jwks`)).json()) as { keys: (JsonWebKey & { kid: string })[] };
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return false;
  }
}
