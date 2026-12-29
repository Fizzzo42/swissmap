import type { ReactNode } from "react";

export type LatLng = { lat: number; lng: number };
export type Place = { id: string; name: string; lat: number; lng: number };
export type FilterState = Record<string, any>;
export type Option = { value: string; label: string };

type Base<T> = { id: string; label: string; test?: (item: T, value: any, state: FilterState) => boolean };
export type FilterDef<T> =
  | (Base<T> & { kind: "toggle"; default?: boolean; always?: boolean })
  | (Base<T> & { kind: "choice"; options: Option[]; default: string; quick?: boolean; /** Show every option, default included, in its own quick-filter row. */ quickRow?: boolean; refit?: boolean })
  | (Base<T> & { kind: "multi"; options: Option[]; default: string[] })
  | (Base<T> & { kind: "range"; min: number; max: number; step: number; default: number; format: (v: number) => string })
  | (Base<T> & { kind: "custom"; default: any; isActive?: (v: any) => boolean; render: (value: any, set: (v: any) => void) => ReactNode });

export type Ranked<T> = { item: T; km: number | null };
export type SortDef<T> = { id: string; label: string; compare: (a: Ranked<T>, b: Ranked<T>) => number };
export type MarkerSpec = { color: string; label: string; wide?: boolean };
export type Loaded<T> = { items: T[]; status?: string };

export interface Category<T extends Place = any> {
  id: string;
  label: string;
  shortLabel: string;
  icon: string;
  accent: string;
  noun: string;
  searchPlaceholder: string;
  curated: boolean;
  cluster: boolean;
  load: () => Promise<Loaded<T>>;
  /** Recompute derived values (e.g. time-of-day prices) before filtering. */
  prepare?: (items: T[], state: FilterState) => T[];
  filters: FilterDef<T>[];
  /** Extra always-on predicate. */
  include?: (item: T, query: string) => boolean;
  searchText: (item: T) => string;
  sorts: SortDef<T>[];
  /** Sort to use once the user has set an origin. */
  nearSort?: string;
  filterNote?: string;
  maxList?: number;
  marker: (item: T) => MarkerSpec;
  legend: { color: string; label: string }[];
  row: (item: T) => { subtitle: string; badge?: string; tag?: string };
  detail: (item: T, state: FilterState) => ReactNode;
  verified?: (item: T) => string | null;
  extraView?: { label: string; render: (items: T[], state: FilterState) => ReactNode };
  defaultBounds?: [[number, number], [number, number]];
}

export function defineCategory<T extends Place>(c: Category<T>): Category<T> {
  return c;
}

export async function loadJson<T>(file: string): Promise<T> {
  const res = await fetch(`/data/${file}`);
  if (!res.ok) throw new Error(`Could not load ${file} (${res.status})`);
  return res.json();
}

/** Country filter for categories that include places near the Swiss border. */
export const countryFilter = <T extends { country?: string }>(): FilterDef<T> => ({
  kind: "choice", quickRow: true, refit: true, id: "country", label: "Country", default: "ALL",
  options: [{ value: "ALL", label: "All" }, ...["CH", "DE", "AT", "FR", "IT"].map((c) => ({ value: c, label: c }))],
  test: (p, v) => v === "ALL" || (p.country ?? "CH") === v,
});

export const byDistance = <T,>(): SortDef<T> => ({ id: "distance", label: "Closest", compare: (a, b) => (a.km ?? 0) - (b.km ?? 0) });
