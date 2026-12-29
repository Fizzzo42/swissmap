import { inTimeWindow, zurichClock, type ZurichClock } from "./time.ts";

type PriceComponent = {
  type?: string;
  price?: number;
  vat?: number;
  step_size?: number;
};

type Restrictions = {
  start_time?: string | null;
  end_time?: string | null;
  day_of_week?: string[] | null;
  min_duration?: number | null;
  max_duration?: number | null;
};

type TariffElement = {
  price_components?: PriceComponent[];
  restrictions?: Restrictions | null;
};

export type OcpiTariff = {
  country_code?: string;
  party_id?: string;
  id?: string;
  currency?: string;
  tax_included?: string | null;
  elements?: TariffElement[];
};

export type EvaluatedPrice = {
  priceKwh: number | null;
  fees: string[];
  tou: { start: string; end: string; priceKwh: number; days?: string[] }[];
};

function vatMultiplier(tariff: OcpiTariff, component: PriceComponent): number {
  const included = (tariff.tax_included ?? "").toUpperCase();
  if (included === "YES") return 1;
  const vat = typeof component.vat === "number" ? component.vat : 8.1;
  if (included === "NO" || included === "" || included === "N/A") {
    return included === "N/A" && component.vat == null ? 1 : 1 + vat / 100;
  }
  return 1 + vat / 100;
}

function money(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function matchesRestrictions(
  restrictions: Restrictions | null | undefined,
  clock: ZurichClock,
  durationSeconds: number,
): boolean {
  if (!restrictions) return true;
  if (restrictions.day_of_week?.length && !restrictions.day_of_week.includes(clock.weekday)) {
    return false;
  }
  if (!inTimeWindow(clock.minutes, restrictions.start_time, restrictions.end_time)) {
    return false;
  }
  if (restrictions.min_duration != null && durationSeconds < restrictions.min_duration) {
    return false;
  }
  if (restrictions.max_duration != null && durationSeconds >= restrictions.max_duration) {
    return false;
  }
  return true;
}

function firstComponent(
  tariff: OcpiTariff,
  type: string,
  clock: ZurichClock,
  durationSeconds: number,
): { component: PriceComponent; restrictions?: Restrictions | null } | null {
  for (const element of tariff.elements ?? []) {
    if (!matchesRestrictions(element.restrictions, clock, durationSeconds)) continue;
    const component = element.price_components?.find((item) => item.type === type);
    if (component && typeof component.price === "number") {
      return { component, restrictions: element.restrictions };
    }
  }
  return null;
}

function hourlyPrice(component: PriceComponent): number {
  return component.price ?? 0;
}

export function evaluateTariff(tariff: OcpiTariff | undefined, clock = zurichClock()): EvaluatedPrice {
  if (!tariff) return { priceKwh: null, fees: [], tou: [] };

  const energy = firstComponent(tariff, "ENERGY", clock, 0);
  const timeNow = firstComponent(tariff, "TIME", clock, 0);
  const timeLater = firstComponent(tariff, "TIME", clock, 4 * 3600);
  const parking = firstComponent(tariff, "PARKING_TIME", clock, 4 * 3600);
  const flat = firstComponent(tariff, "FLAT", clock, 0);

  const priceKwh = energy
    ? money((energy.component.price ?? 0) * vatMultiplier(tariff, energy.component))
    : null;

  const fees: string[] = [];
  if (flat && (flat.component.price ?? 0) > 0) {
    fees.push(`Start fee CHF ${money((flat.component.price ?? 0) * vatMultiplier(tariff, flat.component)).toFixed(2)}`);
  }

  const laterTime = timeLater ?? timeNow;
  if (laterTime && (laterTime.component.price ?? 0) > 0) {
    const hourly = money(hourlyPrice(laterTime.component) * vatMultiplier(tariff, laterTime.component));
    const after = laterTime.restrictions?.min_duration;
    fees.push(
      after
        ? `CHF ${hourly.toFixed(2)}/h after ${Math.round(after / 60)} min`
        : `CHF ${hourly.toFixed(2)}/h time fee`,
    );
  }

  if (parking && (parking.component.price ?? 0) > 0) {
    const hourly = money((parking.component.price ?? 0) * vatMultiplier(tariff, parking.component));
    fees.push(`CHF ${hourly.toFixed(2)}/h parking`);
  }

  const tou: EvaluatedPrice["tou"] = [];
  for (const element of tariff.elements ?? []) {
    const component = element.price_components?.find((item) => item.type === "ENERGY");
    if (!component || typeof component.price !== "number") continue;
    const start = element.restrictions?.start_time;
    const end = element.restrictions?.end_time;
    if (!start || !end) continue;
    tou.push({
      start: start.slice(0, 5),
      end: end.slice(0, 5),
      priceKwh: money(component.price * vatMultiplier(tariff, component)),
      days: element.restrictions?.day_of_week?.length ? element.restrictions.day_of_week : undefined,
    });
  }

  return { priceKwh, fees, tou: uniqueTou(tou) };
}

function uniqueTou(windows: EvaluatedPrice["tou"]): EvaluatedPrice["tou"] {
  const seen = new Set<string>();
  const result: EvaluatedPrice["tou"] = [];
  for (const window of windows) {
    const key = `${window.start}-${window.end}-${window.priceKwh}-${(window.days ?? []).join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(window);
  }
  return result.slice(0, 24);
}

export function currentTeslaPrice(
  rates: { rates?: number[]; tou?: { start: string; end: string; rates: number[] }[] } | undefined,
  clock = zurichClock(),
): { priceKwh: number | null; tou: EvaluatedPrice["tou"] } {
  if (!rates) return { priceKwh: null, tou: [] };
  const tou = (rates.tou ?? [])
    .filter((slot) => slot.rates?.[0] != null)
    .map((slot) => ({
      start: slot.start.slice(0, 5),
      end: slot.end.slice(0, 5),
      priceKwh: money(slot.rates[0]),
    }));

  const active = (rates.tou ?? []).find((slot) => inTimeWindow(clock.minutes, slot.start, slot.end));
  const price = active?.rates?.[0] ?? rates.rates?.[0] ?? null;
  return { priceKwh: price == null ? null : money(price), tou };
}
