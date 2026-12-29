# SwissMap

One map for Switzerland: **EV charging**, **thermal baths**, **padel** and **coworking & study** places. Pick a category and the markers, filters, legend and detail cards switch with it.

**Live:** [https://swissmap.coolsolutions.ch](https://swissmap.coolsolutions.ch) · Part of the AI projects on [CoolSolutions.ch](https://coolsolutions.ch)

Deep links: `?category=charging|therme|padel|coworking` and `&place=<id>`.

## Run locally

```bash
npm install
npm run build
npm run dev        # Vite on :5173, Worker on :8787
npm run validate   # check the curated datasets
npm run deploy     # validate + build + wrangler deploy
```

To have EV data locally: `npm run sync && npx wrangler kv key put snapshot --path data/snapshot.json --binding STATIONS --local`.

## Bindings & secrets

The public app needs **no secrets**. Never commit real values; use `.dev.vars` locally (see `.env.example`) and `npx wrangler secret put <NAME>` in production.

| Name | Type | Purpose |
|---|---|---|
| `STATIONS` | KV binding (required) | EV snapshot, freshness status and OSM snapshots. Create your own namespace for another account. |
| `ASSETS` | Static Assets binding (required) | Built frontend and `/data/*.json` |
| `REFRESH_SECRET` | Worker secret, optional | Enables `POST /api/refresh` (Bearer token). Closed when unset. |
| `TESLA_ACCESS_TOKEN` | Worker secret, optional | Live Tesla Supercharger owner prices |
| `CLOUDFLARE_API_TOKEN` | Deploy env var | Needed only to deploy or push KV data from the CLI |

## Architecture

- `worker/index.ts` – single Cloudflare Worker: legacy redirects, API, cron.
- `src/categories/` – one self-contained module per category.
- `src/App.tsx`, `src/components/MapView.tsx` – generic shell and Leaflet map.
- `server/` – EV charging loaders (OCPI, Tesla).
- `shared/osm.mjs` – dataset list and OpenStreetMap diff, shared by Worker and CLI.
- `public/data/*.json` – curated datasets.

### Adding a category

1. Put the data in `public/data/<id>.json` (`{ "updatedAt": "YYYY-MM-DD", "places": [...] }`).
2. Create `src/categories/<id>.tsx` with `defineCategory` (copy `padel.tsx`): metadata, loader, filters, sorts, marker, legend, list row and detail card.
3. Register it in `src/categories/index.ts`.
4. Add it to `DATASETS` in `shared/osm.mjs` (and to `OSM_WATCH` if OSM should be monitored). Optionally add rules in `scripts/validate-data.mjs`.

## Data

Unknown values are `null` / `"unknown"` and shown as "Not published". Nothing is estimated except the travel hint in the UI.

- **EV charging:** [ich-tanke-strom.ch OCPI API](https://api.emobility-prod.prometheon.bfe.admin.ch/ocpi/) (Swiss Federal Office of Energy), [supercharge.info](https://supercharge.info/) and [Niek/tesla-superchargers](https://github.com/Niek/tesla-superchargers).
- **Thermal baths:** 72 baths in Switzerland and in the nearby border region (DE, AT, FR, IT).
- **Padel:** 111 clubs (62 in Switzerland, 49 in the border region of DE, AT, FR, IT), discovered via OpenStreetMap, PadelCompass and Playtomic; prices only from official club sites. Sources are listed per club. Border clubs have `country`, `region` and `canton: null`.
- **Border region:** Thermal baths and padel show Switzerland plus the border region by default. EUR prices are converted at `eurToChf` (0.94); the CHF price filters use that conversion.
- **Coworking & study:** official venue sites, OpenStreetMap and public directories. "Open now" uses regular hours in Europe/Zurich and ignores public holidays. Many venues don't publish toilet or outlet details, so those stay unknown.

## Keeping data fresh

| Layer | When | What |
|---|---|---|
| GitHub Actions `.github/workflows/refresh-data.yml` | Daily 03:15 UTC; OSM on Sundays | Rebuilds the EV snapshot and the OSM diff and uploads them to KV. Authenticated with GitHub OIDC, so no secret is stored. Needed because the rebuild exceeds the Workers free plan CPU limit. |
| Worker cron `0 4 * * *` | Daily 04:00 UTC; OSM on Sundays | Fallback: rebuilds the EV snapshot if it is older than 12 h, and runs the Overpass check for Swiss padel courts, libraries and coworking spaces if it is missing or due. |
| `scripts/freshness-check.mjs` | Monthly | Checks every venue and booking link (404s, redirects, closure wording), diffs OSM against `data-baseline/osm-baseline.json`, lists stale entries. |
| Community | Always | "Suggest an edit" and "+ Suggest a place" open pre-filled GitHub issues. |

```bash
node scripts/freshness-check.mjs --out freshness-report.md
# flags: --skip-urls  --skip-osm  --update-baseline  --stale-months 6
```

After reviewing the report, edit `public/data/*.json`, bump `lastVerified` and `updatedAt`, rerun with `--skip-urls --update-baseline`, commit and `npm run deploy`.

GitHub pauses scheduled workflows in public repos after 60 days without commits; re-enable with `gh workflow enable refresh-data.yml`. In a fork, change `GH_WORKFLOW` and the repository check in `worker/index.ts`.

If `/api/freshness` shows a failed EV refresh, push a snapshot from any machine with Cloudflare credentials: `npm run sync:push`.

### API

- `GET /api/health`
- `GET /api/stations` – EV snapshot
- `GET /api/freshness` – last EV refresh, last OSM check, dataset counts
- `/api/ingest/*` – uploads from the refresh workflow on `main` only (GitHub OIDC)
- `POST /api/refresh[?scope=osm]` – manual refresh (needs `REFRESH_SECRET`)

### Legacy domains

`swiss-charge-map.coolsolutions.ch` and `thermemap.coolsolutions.ch` redirect (301) to the matching category.

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).

## Testing & CI

```bash
npm ci && npx playwright install chromium
npm test
```

`npm test` validates the datasets, tests the Worker, data loaders and every category's filters and detail cards with mocked upstream APIs, and walks all categories in headless Chromium.

GitHub Actions (`.github/workflows/ci.yml`) runs these checks on every push to `main` and every pull request. No secrets are needed. Dependabot (`.github/dependabot.yml`) checks for updates monthly, groups minor and patch updates into one PR and keeps major updates separate.
