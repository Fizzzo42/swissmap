import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CATEGORIES, getCategory } from "../src/categories/index.ts";
import { livePrice, priceColor, formatClock, isFreePrice } from "../src/categories/charging/price.ts";
import { buildProviderStats } from "../src/categories/charging/stats.ts";
import { openState } from "../src/lib/hours.ts";
import { searchPlaces } from "../src/lib/places.ts";
import * as U from "../src/lib/util.ts";
import { snapshot, station } from "./fixture.mjs";

globalThis.React = React;
globalThis.fetch = async (u) => (u === "/api/stations" ? Response.json(snapshot()) : new Response(fs.readFileSync("public" + u)));
const defaults = (c) => Object.fromEntries(c.filters.map((f) => [f.id, f.kind === "toggle" ? !!f.default : f.default]));
const filt = (id, fid) => getCategory(id).filters.find((f) => f.id === fid);

test("category registry", () => {
  assert.deepEqual(CATEGORIES.slice(0, 4).map((c) => c.id), ["charging", "therme", "padel", "coworking"]);
  assert.equal(getCategory("bogus").id, "charging");
});

for (const c of CATEGORIES) test(c.id + ": every item renders and every filter/sort works", async () => {
  const st = defaults(c);
  let { items } = await c.load();
  if (c.prepare) items = c.prepare(items, st);
  assert.ok(items.length > 0);
  for (const it of items) {
    assert.ok(c.marker(it).color, it.id);
    assert.equal(typeof c.row(it).subtitle, "string");
    assert.ok(c.searchText(it));
    const html = renderToStaticMarkup(c.detail(it, st));
    assert.ok(html.length > 50, it.id);
    assert.equal(html.match(/.{0,60}(undefined|NaN).{0,30}/)?.[0], undefined, it.id);
    if (c.curated) assert.ok(c.verified(it), it.id);
  }
  for (const f of c.filters) {
    if (f.kind === "custom") { renderToStaticMarkup(f.render(f.default, () => {})); continue; }
    const vals = f.kind === "toggle" ? [true] : f.kind === "choice" ? f.options.map((o) => o.value) : f.kind === "multi" ? f.options.map((o) => [o.value]) : [f.min, f.max];
    for (const v of vals) for (const it of items) assert.equal(typeof f.test(it, v, st), "boolean", f.id + " " + it.id);
  }
  for (const s of c.sorts) {
    const r = items.map((item, i) => ({ item, km: i }));
    for (let i = 1; i < r.length; i++) assert.ok(!Number.isNaN(s.compare(r[i - 1], r[i])), s.id);
  }
  if (c.extraView) assert.match(renderToStaticMarkup(c.extraView.render(items, st)), /Tesla/);
});

test("filter semantics", () => {
  for (const id of ["therme", "padel"]) {
    const f = filt(id, "country");
    assert.equal(f.default, "ALL");
    assert.ok(f.test({ country: "DE" }, "ALL") && f.test({}, "CH") && !f.test({ country: "DE" }, "CH"));
  }
  assert.ok(filt("padel", "size").test({ courts: 4 }, "4") && !filt("padel", "size").test({ courts: 3 }, "4"));
  assert.ok(!filt("coworking", "free").test({ isFree: true, type: "cafe-work" }));
  assert.ok(filt("coworking", "free").test({ isFree: true, type: "library" }));
  assert.ok(!filt("coworking", "wc").test({ toilets: null }));
  assert.ok(!filt("charging", "unknown").test({ priceKwh: null }, false));
  assert.ok(!getCategory("charging").include({ name: "Teststation" }, ""));
});

test("charging prices and stats", () => {
  const s = station({ tou: [{ start: "22:00", end: "06:00", priceKwh: 0.2, days: ["MONDAY"] }] });
  assert.equal(livePrice(s, { weekday: "MONDAY", minutes: 60 }), 0.2);
  assert.equal(livePrice(s, { weekday: "TUESDAY", minutes: 60 }), 0.4);
  assert.equal(formatClock(1500), "01:00"); assert.ok(isFreePrice(0)); assert.notEqual(priceColor(0.3), priceColor(0.9));
  const rows = buildProviderStats(snapshot().stations.slice(0, 5), { weekday: "MONDAY", minutes: 0 });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.tesla.cheapestShare, 1); assert.equal(by.joya.cheapestShare, 0);
  assert.equal(by.lidl.free, 1); assert.equal(by.shell.unknown, 1);
});

test("opening hours", () => {
  const h = { week: { mon: [["09:00", "17:00"]], sun: [["00:00", "24:00"]] }, sundayMonths: "11-2" };
  assert.equal(openState({ week: null }), null);
  assert.equal(openState(h, new Date("2026-12-28T10:00:00Z")).label, "Open until 17:00");
  assert.equal(openState(h, new Date("2026-12-28T06:00:00Z")).label, "Closed · opens 09:00");
  assert.equal(openState(h, new Date("2026-12-27T10:00:00Z")).label, "Open 24h");
  assert.equal(openState(h, new Date("2026-07-05T10:00:00Z")).open, false);
});

test("utils and place search", async (t) => {
  assert.equal(U.norm("Zürich"), "zurich");
  assert.ok(Math.abs(U.haversineKm(47.37, 8.54, 46.95, 7.44) - 95) < 5);
  assert.equal(U.fmtKm(0.5), "500 m"); assert.match(U.travelHint(1), /walk/); assert.match(U.travelHint(200), /h.*drive/);
  assert.equal(U.fmtVerified("2026-12"), "Dec 2026");
  assert.equal(U.borderTag("CH"), undefined); assert.equal(U.borderTag("AT"), "AT");
  assert.match(decodeURIComponent(U.suggestEditUrl({ id: "padel", label: "Padel" }, { id: "x1", name: "X" })), /x1/);
  assert.equal(U.esc("<"), "&#60;");
  const r = { id: 1, attrs: { label: "<b>Bern</b> (BE)", lat: 46.9, lon: 7.4 } };
  t.mock.method(globalThis, "fetch", async () => Response.json({ results: [r, r, { attrs: {} }] }));
  assert.deepEqual(await searchPlaces("be"), [{ id: "1", label: "Bern (BE)", lat: 46.9, lng: 7.4 }]);
  assert.deepEqual(await searchPlaces("b"), []);
});
