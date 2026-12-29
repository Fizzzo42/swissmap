export const REPO = "https://github.com/Fizzzo42/swissmap";

export const CANTONS: Record<string, string> = {
  AG: "Aargau", AI: "Appenzell Innerrhoden", AR: "Appenzell Ausserrhoden", BE: "Bern", BL: "Basel-Landschaft", BS: "Basel-Stadt",
  FR: "Fribourg Freiburg", GE: "Geneva Genève Genf", GL: "Glarus", GR: "Graubünden Grisons", JU: "Jura", LU: "Lucerne Luzern",
  NE: "Neuchâtel", NW: "Nidwalden", OW: "Obwalden", SG: "St. Gallen", SH: "Schaffhausen", SO: "Solothurn", SZ: "Schwyz",
  TG: "Thurgau", TI: "Ticino Tessin", UR: "Uri", VD: "Vaud Waadt", VS: "Valais Wallis", ZG: "Zug", ZH: "Zürich Zurich",
};

export const COUNTRIES: Record<string, { name: string; search: string }> = {
  CH: { name: "Switzerland", search: "Switzerland Schweiz Suisse" },
  DE: { name: "Germany", search: "Germany Deutschland" },
  AT: { name: "Austria", search: "Austria Österreich" },
  FR: { name: "France", search: "France Frankreich" },
  IT: { name: "Italy", search: "Italy Italien Italia" },
};
export const countryText = (c: string) => `${c} ${COUNTRIES[c]?.search ?? ""}`;
/** Country code shown on places outside Switzerland. */
export const borderTag = (c: string | undefined) => (c && c !== "CH" ? c : undefined);

export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export function travelHint(km: number): string {
  if (km < 1.5) return `~${Math.max(1, Math.round((km * 1.25 * 60) / 4.8))} min walk`;
  const mins = Math.max(3, Math.round(((km * 1.28) / (km < 15 ? 40 : 72)) * 60));
  if (mins < 60) return `~${mins} min drive`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m >= 5 ? `~${h}h ${m}m drive` : `~${h}h drive`;
}

export const fmtKm = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);

export function fmtVerified(v: string) {
  const [y, m] = v.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}

function issue(title: string, body: string) {
  return `${REPO}/issues/new?${new URLSearchParams({ title, body })}`;
}
export const suggestEditUrl = (cat: { id: string; label: string }, p: { id: string; name: string }) =>
  issue(`[${cat.label}] Edit: ${p.name}`, `**Place:** ${p.name}\n**Category:** ${cat.label} (${cat.id})\n**ID:** ${p.id}\n**Link:** https://swissmap.coolsolutions.ch/?category=${cat.id}&place=${encodeURIComponent(p.id)}\n\n### What changed?\n\n\n### Source (link, if any)\n`);
export const suggestPlaceUrl = (cat: { id: string; label: string }) =>
  issue(`[${cat.label}] New place: `, `**Category:** ${cat.label} (${cat.id})\n\n**Name:** \n**Address / town:** \n**Website:** \n\n### Useful details\n`);

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
