#!/usr/bin/env node
// Sanity checks for the curated datasets. Runs before every deploy.
import { readFileSync } from "node:fs";
import { DATASETS } from "../shared/osm.mjs";

const CANTONS = "AG AI AR BE BL BS FR GE GL GR JU LU NE NW OW SG SH SO SZ TG TI UR VD VS ZG ZH".split(" ");
const COUNTRIES = ["CH", "DE", "AT", "FR", "IT"];
const errors = [];
const check = (ok, msg) => { if (!ok) errors.push(msg); };
const oneOf = (v, list) => list.includes(v);
const time = /^([01]\d|2[0-4]):[0-5]\d$/;

const rules = {
  therme: (p, id) => check(oneOf(p.country, COUNTRIES), id + ": bad country"),
  padel: (p, id) => {
    check(oneOf(p.country, COUNTRIES), id + ": bad country");
    if (p.country !== "CH") {
      check(p.region, id + ": border club needs region");
      if (p.offPeakChf != null) check(p.offPeakEur != null, id + ": border price needs offPeakEur");
    }
    check(oneOf(p.setting, ["indoor", "outdoor", "both"]), id + ": bad setting");
    check(Number.isInteger(p.courts) && p.courts > 0, id + ": bad courts");
    check(oneOf(p.parking, ["free", "paid", "available", null]), id + ": bad parking");
    if (p.offPeakChf != null || p.peakChf != null) check(oneOf(p.priceUnit, ["court-hour", "court-90min", "person-hour", "person-90min"]), id + ": price needs priceUnit");
  },
  coworking: (p, id) => {
    check(oneOf(p.type, ["library", "university", "coworking", "cafe-work"]), id + ": bad type");
    check(typeof p.isFree === "boolean" && typeof p.hasPaidOptions === "boolean", id + ": isFree/hasPaidOptions must be boolean");
    check(oneOf(p.toilets, [true, false, null]), id + ": bad toilets");
    check(oneOf(p.powerOutlets, ["many", "some", "limited", "unknown"]), id + ": bad powerOutlets");
    check(oneOf(p.wifi, ["free", "free-open", "free-registration", "eduroam", "included", "paid", "unknown"]), id + ": bad wifi");
    check(p.openingHours, id + ": missing openingHours");
    for (const [d, spans] of Object.entries(p.openingHours?.week ?? {})) {
      check(oneOf(d, ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]), id + ": bad day " + d);
      for (const [a, b] of spans) check(time.test(a) && time.test(b) && a < b, id + ": bad hours " + a + "-" + b);
    }
  },
};

for (const ds of DATASETS) {
  const list = JSON.parse(readFileSync(new URL("../public/data/" + ds.file, import.meta.url), "utf8"))[ds.key];
  const ids = new Set();
  for (const p of list) {
    const id = ds.category + "/" + p.id;
    check(p.id && !ids.has(p.id), id + ": missing or duplicate id");
    ids.add(p.id);
    check(p.name, id + ": missing name");
    check(p.lat > 45 && p.lat < 49 && p.lng > 5 && p.lng < 12, id + ": coordinates outside region");
    check(/^\d{4}-\d{2}$/.test(p.lastVerified ?? ""), id + ": lastVerified must be YYYY-MM");
    if (ds.category !== "therme") {
      if (ds.category !== "padel" || (p.country ?? "CH") === "CH") check(CANTONS.includes(p.canton), id + ": bad canton");
      check(p.city && p.address, id + ": missing city/address");
      check(/^https?:\/\//.test(p.url ?? ""), id + ": missing url");
    }
    rules[ds.category]?.(p, id);
  }
  console.log(ds.category + ": " + list.length + " entries");
}
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("All datasets valid.");
