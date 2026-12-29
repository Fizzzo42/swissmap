import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadOcpiStations } from "../server/ocpi.ts";
import { loadTeslaStations } from "../server/tesla.ts";
import type { Snapshot } from "../server/types.ts";

const token = process.env.TESLA_ACCESS_TOKEN?.trim() || undefined;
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

if (!ocpi.stations.length || !tesla.stations.length) throw new Error("Partial snapshot, not writing");
const outDir = path.resolve("data");
await mkdir(outDir, { recursive: true });
const outFile = path.join(outDir, "snapshot.json");
await writeFile(outFile, JSON.stringify(snapshot));
console.log(`Wrote ${snapshot.stations.length} stations to ${outFile}`);
await writeFile(path.join(outDir, "freshness-ev.json"), JSON.stringify({ lastRefresh: snapshot.generatedAt, stations: snapshot.stations.length, lastAttempt: snapshot.generatedAt, ok: true }));
