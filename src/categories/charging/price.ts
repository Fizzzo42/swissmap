import type { Station } from "./types";

const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] as const;

export type PriceClock = {
  weekday: (typeof WEEKDAYS)[number];
  minutes: number;
};

function parseHhmm(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours === 24 && minutes === 0) return 24 * 60;
  return hours * 60 + minutes;
}

export function zurichClock(date = new Date()): PriceClock {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Zurich",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const weekdayName = (parts.find((part) => part.type === "weekday")?.value ?? "Monday").toUpperCase();
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return {
    weekday: WEEKDAYS.includes(weekdayName as PriceClock["weekday"])
      ? (weekdayName as PriceClock["weekday"])
      : "MONDAY",
    minutes: hour * 60 + minute,
  };
}

export function clockFor(dayOffset: number, minutes: number): PriceClock {
  const date = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
  return { weekday: zurichClock(date).weekday, minutes };
}

function inTimeWindow(nowMinutes: number, start: string, end: string): boolean {
  const from = parseHhmm(start) ?? 0;
  const to = parseHhmm(end) ?? 24 * 60;
  if (from === to) return true;
  if (from < to) return nowMinutes >= from && nowMinutes < to;
  return nowMinutes >= from || nowMinutes < to;
}

export function livePrice(station: Station, clock = zurichClock()): number | null {
  if (!station.tou.length) return station.priceKwh;
  const match = station.tou.find((window) => {
    if (window.days?.length && !window.days.includes(clock.weekday)) return false;
    return inTimeWindow(clock.minutes, window.start, window.end);
  });
  return match?.priceKwh ?? station.priceKwh;
}

export function formatClock(minutes: number): string {
  const wrapped = ((minutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour = Math.floor(wrapped / 60);
  const minute = wrapped % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function priceColor(price: number | null): string {
  if (price == null) return "#8b938c";
  if (price <= 0.05) return "#0f766e";
  if (price <= 0.35) return "#1f9d55";
  if (price <= 0.5) return "#7aa317";
  if (price <= 0.65) return "#d08912";
  return "#c2412d";
}

export function formatPrice(price: number | null): string {
  return price == null ? "–" : price.toFixed(2);
}

export function formatWhen(iso: string | null): string {
  if (!iso) return "unknown";
  return new Intl.DateTimeFormat("en-CH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Zurich",
  }).format(new Date(iso));
}

export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export function isFreePrice(price: number | null): boolean {
  return price != null && price <= 0.01;
}
