import type { Snapshot } from "./types";

async function parse<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload;
}

export async function loadStations(): Promise<Snapshot> {
  return parse<Snapshot>(await fetch("/api/stations"));
}
