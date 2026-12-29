import assert from "node:assert/strict";
import worker from "../worker/index.ts";
import { serve, launch, openPage, until } from "./harness.mjs";
import { makeEnv, snapshot, dataset } from "./fixture.mjs";

const env = makeEnv("dist");
await env.STATIONS.put("snapshot", JSON.stringify(snapshot()));
const srv = await serve((r) => worker.fetch(r, env, {}));
const browser = await launch();
const baths = dataset("therme").baths, clubs = dataset("padel").places, spots = dataset("coworking").places;
const route = async (r, u) => {
  if (u.hostname !== "api3.geo.admin.ch") return false;
  await r.fulfill({ json: { results: [{ id: 1, attrs: { label: "<b>Bern</b>", lat: 46.95, lon: 7.44 } }] }, headers: { "access-control-allow-origin": "*" } });
  return true;
};

try {
  for (const kind of ["desktop", "mobile"]) {
    const t = await openPage(browser, kind, { route, context: { geolocation: { latitude: 47.37, longitude: 8.54 }, permissions: ["geolocation"] } });
    const { page } = t;
    const count = (n, noun) => until(async () => (await page.locator(".listhead strong").textContent()) === n + " " + noun, n + " " + noun);
    const tab = async (i, id) => { await page.locator(".cats .cat").nth(i).click(); await page.waitForURL((u) => u.searchParams.get("category") === id); };
    const list = async () => { if (kind === "mobile" && (await page.locator(".handle").getAttribute("aria-expanded")) === "false") await page.click(".handle"); };
    const chip = (name) => page.locator(".chips.quick .chip", { hasText: new RegExp("^" + name + "$") });
    const search = page.getByLabel("Search");

    await page.goto(srv.url + "/");
    await count(4, "stations");
    await page.locator(".leaflet-marker-icon").first().waitFor();
    assert.ok(await page.locator(".legend span").count());
    await list();
    await chip("Free").click(); await count(1, "stations"); await chip("Free").click();
    await chip("Show unknown price").click(); await count(5, "stations");
    await page.getByRole("button", { name: /^Filters/ }).click();
    await page.getByRole("button", { name: "Tomorrow" }).click();
    await page.locator(".filters").getByRole("button", { name: "150+ kW" }).click();
    await page.locator(".filterfoot .link").click();
    await page.locator(".filterfoot .primary").click();
    await count(4, "stations");
    await page.getByLabel("Sort").selectOption("power");
    await until(async () => (await page.locator(".list strong").first().textContent()) === "Gamma Charger", "sort by power");
    await page.getByRole("button", { name: "Compare networks" }).click();
    await page.locator(".stats").waitFor();
    await page.getByRole("button", { name: "Back to map" }).click();
    await search.fill("zzzzqq");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await count(4, "stations");
    await page.waitForTimeout(300); // let the delayed blur handler settle
    await search.fill("Bern");
    await page.locator(".sugg button").first().click();
    await page.locator(".origin").waitFor();
    await page.locator(".list button").first().click();
    await page.locator(".detail .travel").waitFor();
    assert.ok(new URL(page.url()).searchParams.get("place"));
    await page.click(".back");
    await page.getByLabel("Clear location").click();

    await tab(1, "therme"); await count(baths.length, "baths"); await list();
    await chip("DE").click(); await count(baths.filter((b) => b.country === "DE").length, "baths");
    assert.equal(await page.locator(".list .ctag").first().textContent(), "DE");
    await chip("All").click(); await count(baths.length, "baths");
    await page.locator('button[title="Near me"]').click();
    await page.locator(".origin").waitFor();
    assert.equal(await page.getByLabel("Sort").inputValue(), "distance");
    await page.getByLabel("Clear location").click();

    await tab(2, "padel"); await count(clubs.length, "clubs"); await list();
    await chip("Indoor").click();
    await until(async () => (await page.locator(".list li").count()) < clubs.length, "indoor filter");
    await chip("Indoor").click();
    await search.fill(clubs[0].name); await search.press("Enter");
    await page.locator(".list button", { hasText: clubs[0].name }).first().click();
    await page.locator(".verified").waitFor();
    assert.match(await page.getByRole("link", { name: "Suggest an edit" }).getAttribute("href"), /issues\/new/);
    await page.goBack(); await count(baths.length, "baths");

    await tab(3, "coworking"); await count(spots.length, "places"); await list();
    await chip("Free only").click();
    await count(spots.filter((s) => s.isFree && s.type !== "cafe-work").length, "places");

    await page.goto(srv.url + "/?category=coworking&place=" + encodeURIComponent(spots[0].id));
    await page.locator(".detail", { hasText: spots[0].name }).waitFor();
    if (kind === "desktop") {
      await page.goto(srv.url + "/?category=therme");
      await page.locator(".pin").first().dispatchEvent("click");
      await page.locator(".detail").waitFor();
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal overflow");
    t.assertClean(); await t.close();
    console.log("PASS e2e", kind);
  }

  const t = await openPage(browser, "desktop", { allow: [/503.*\/api\/stations/] });
  await t.page.route("**/api/stations", (r) => r.fulfill({ status: 503, json: { error: "Temporarily down" } }), { times: 1 });
  await t.page.goto(srv.url + "/");
  await t.page.getByRole("button", { name: "Try again" }).click();
  await t.page.locator(".list li").first().waitFor();
  t.assertClean(); await t.close();
  console.log("PASS retry");
} finally { await browser.close(); await srv.close(); }
