const ZURICH = "Europe/Zurich";

const WEEKDAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
] as const;

export type ZurichClock = {
  weekday: (typeof WEEKDAYS)[number];
  minutes: number;
  hhmm: string;
};

export function zurichClock(date = new Date()): ZurichClock {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZURICH,
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const weekdayName = parts.find((part) => part.type === "weekday")?.value ?? "Monday";
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  const weekday = weekdayName.toUpperCase() as ZurichClock["weekday"];

  return {
    weekday: WEEKDAYS.includes(weekday) ? weekday : "MONDAY",
    minutes: hour * 60 + minute,
    hhmm: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

export function parseHhmm(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours === 24 && minutes === 0) return 24 * 60;
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function inTimeWindow(
  nowMinutes: number,
  start: string | null | undefined,
  end: string | null | undefined,
): boolean {
  const startMin = parseHhmm(start);
  const endMin = parseHhmm(end);
  if (startMin == null && endMin == null) return true;
  const from = startMin ?? 0;
  const to = endMin ?? 24 * 60;
  if (from === to) return true;
  if (from < to) return nowMinutes >= from && nowMinutes < to;
  return nowMinutes >= from || nowMinutes < to;
}

export function formatChf(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "–";
  return value.toFixed(2);
}
