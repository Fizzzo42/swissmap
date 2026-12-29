// Shared test harness: serves a built app (optionally through its Worker handler) and drives headless Chromium.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { chromium } from "playwright";

export const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".txt": "text/plain", ".xml": "application/xml",
  ".csv": "text/csv", ".pdf": "application/pdf", ".glb": "model/gltf-binary", ".map": "application/json",
};

/** In-memory stand-in for the Workers ASSETS binding, backed by a directory. */
export function assetsBinding(dir, { spa = false, overrides = {} } = {}) {
  const root = path.resolve(dir);
  return {
    async fetch(input, init) {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      let p = decodeURIComponent(url.pathname);
      if (overrides[p]) return new Response(overrides[p].body, { headers: overrides[p].headers || {} });
      const base = path.join(root, p);
      if (base !== root && !base.startsWith(root + path.sep)) return new Response("forbidden", { status: 403 });
      const cands = [base, path.join(base, "index.html"), base + ".html"];
      if (spa) cands.push(path.join(root, "index.html"));
      const file = cands.find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (!file) {
        const nf = path.join(root, "404.html");
        return new Response(fs.existsSync(nf) ? fs.readFileSync(nf) : "not found", { status: 404, headers: { "content-type": "text/html" } });
      }
      const st = fs.statSync(file);
      return new Response(req.method === "HEAD" ? null : fs.readFileSync(file), {
        headers: { "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", etag: '"' + st.size + "-" + Math.floor(st.mtimeMs) + '"' },
      });
    },
  };
}

export function makeCtx() {
  const pending = [];
  return { pending, waitUntil(p) { pending.push(Promise.resolve(p).catch(() => {})); }, passThroughOnException() {}, async drain() { while (pending.length) await pending.shift(); } };
}

/** Serve a fetch handler on a random local port. */
export async function serve(handler) {
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks);
      const r = await handler(new Request("http://" + req.headers.host + req.url, { method: req.method, headers, body, redirect: "manual" }));
      const out = {};
      r.headers.forEach((v, k) => { out[k] = v; });
      const cookies = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
      if (cookies.length) out["set-cookie"] = cookies;
      const buf = Buffer.from(await r.arrayBuffer());
      res.writeHead(r.status, out);
      res.end(buf);
    } catch (e) {
      console.error("handler error", e);
      res.writeHead(500); res.end(String(e));
    }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = "http://127.0.0.1:" + server.address().port;
  return { url, close: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }) };
}

export const gzip = (b) => zlib.gzipSync(b, { level: 1 });
export const brotli = (b) => zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } });

export const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
};

export function launch(args = []) {
  return chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", ...args] });
}

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Open a page that records console errors and uncaught exceptions. External requests never leave the machine. */
export async function openPage(browser, kind = "desktop", opts = {}) {
  const context = await browser.newContext({ ...VIEWPORTS[kind], ...(opts.context || {}) });
  const errors = [], logs = [], external = [];
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (opts.route && (await opts.route(route, u, req))) return;
    if (u.hostname === "127.0.0.1" || u.hostname === "localhost" || !u.protocol.startsWith("http")) return route.continue();
    external.push(req.url());
    const t = req.resourceType();
    const cors = { "access-control-allow-origin": "*" };
    if (t === "image") return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL, headers: cors });
    if (t === "stylesheet") return route.fulfill({ status: 200, contentType: "text/css", body: "", headers: cors });
    if (t === "script") return route.fulfill({ status: 200, contentType: "text/javascript", body: "", headers: cors });
    if (t === "document") return route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>external</body></html>" });
    if (t === "fetch" || t === "xhr") return route.fulfill({ status: 200, contentType: "application/json", body: "{}", headers: cors });
    return route.fulfill({ status: 204, body: "", headers: cors });
  });
  if (opts.init) await context.addInitScript(opts.init);
  const watch = (page) => {
    page.on("console", (m) => {
      logs.push(m.text());
      if (m.type() === "error") {
        const text = m.text() + " @ " + (m.location()?.url || "");
        if (!(opts.allow || []).some((re) => re.test(text))) errors.push("console: " + text);
      }
    });
    page.on("pageerror", (e) => errors.push("pageerror: " + (e.stack || e.message)));
  };
  context.on("page", watch);
  const page = await context.newPage();
  page.setDefaultTimeout(opts.timeout || 15000);
  return {
    context, page, errors, logs, external,
    assertClean() { assert.deepEqual(errors, [], "expected zero console errors / pageerrors"); },
    close: () => context.close(),
  };
}

export async function until(fn, msg, timeout = 15000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail("timed out waiting for " + msg + (last instanceof Error ? ": " + last.message : ""));
}
