export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Hours = { summary: string | null; week: Record<string, [string, string][]> | null; note: string | null; sundayMonths: string | null };

const toMin = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };

export function zurichNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", weekday: "short", month: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).map((p) => [p.type, p.value]));
  return { day: parts.weekday.toLowerCase().slice(0, 3), month: Number(parts.month), minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

function inMonths(range: string, m: number) {
  const [a, b] = range.split("-").map(Number);
  return a <= b ? m >= a && m <= b : m >= a || m <= b;
}

/** null when hours are unknown. */
export function openState(h: Hours, date = new Date()): { open: boolean; label: string } | null {
  if (!h.week) return null;
  const now = zurichNow(date);
  let today = h.week[now.day] ?? [];
  if (now.day === "sun" && h.sundayMonths && !inMonths(h.sundayMonths, now.month)) today = [];
  const cur = today.find(([a, b]) => now.minutes >= toMin(a) && now.minutes < toMin(b));
  if (cur) return { open: true, label: cur[0] === "00:00" && cur[1] === "24:00" ? "Open 24h" : `Open until ${cur[1]}` };
  const next = today.find(([a]) => toMin(a) > now.minutes);
  return { open: false, label: next ? `Closed · opens ${next[0]}` : "Closed now" };
}
