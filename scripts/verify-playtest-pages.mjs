/** Public reader and guide proof. Run against an isolated, credential-free Next
 * build only. A fresh browser reads local assets and cannot contact external
 * hosts. The actual PDF and ZIP payload checks live in audit-publication-routes. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const local = new URL(process.argv[2] || "http://localhost:3347");
assert.equal(local.hostname, "localhost");
assert.equal(local.protocol, "http:");
assert.ok(local.port && local.pathname === "/" && !local.username && !local.password);
const origin = "http://localhost";
const proof = resolve(".local-plans/playtest-browser");
const artwork = resolve(process.env.SW_BOOK_ART || ".local-plans/reader-art");
const release = JSON.parse(readFileSync("docs/publications/playtest-release.json", "utf8"));
const sheets = JSON.parse(readFileSync("docs/publications/aegis-print-pack-release.json", "utf8")).current;
const documents = new Map(release.pdfs.map(row => ["/" + row.r2Key, row.path]));
const bookLinks = [
  "lesson-a-custom-resource-needs-a-real-procedure", "agree-consequences-as-part-of-the-working",
  "push-the-limits", "rewrite-without-losing-the-history-of-play",
];
const routes = {
  start: "/start", character: "/character#build-example", chatgpt: "/chatgpt", contact: "/contact",
  welcome: "/rules#start", damage: "/rules#damage", sheet: "/rules#sheet",
  first: "/rules#first-character", council: "/rules#combat", combat: "/combat",
  sequence: "/combat#attack-sequence", example: "/combat#rooted-ford",
  gallery: "/books", gm: "/books/game-masters-guide#count-the-convoy-once",
  srd: "/books/srd#count-the-convoy-once", press: "/press",
  ...Object.fromEntries(bookLinks.map(key => [key, "/books/players-handbook#" + key])),
};

async function serve(route, problems) {
  const request = route.request();
  const url = new URL(request.url());
  try {
    assert.ok(["GET", "HEAD"].includes(request.method()), "Unexpected write");
    if (url.origin === origin) {
      // Keep redirects manual. Do not follow a destination off the local server.
      const headers = { ...request.headers() };
      for (const k of ["host", "connection", "accept-encoding"]) delete headers[k];
      const result = await fetch("http://127.0.0.1:" + local.port + url.pathname + url.search, {
        method: request.method(), headers, redirect: "manual", signal: AbortSignal.timeout(15_000),
      });
      const reply = Object.fromEntries(result.headers);
      for (const k of ["content-length", "content-encoding", "connection", "transfer-encoding"]) delete reply[k];
      await route.fulfill({ status: result.status, headers: reply, body: Buffer.from(await result.arrayBuffer()) });
      return;
    }
    if (url.origin === "https://swordweave-public-art.ionmariusc97.workers.dev") {
      const file = documents.get(url.pathname);
      if (file) return await route.fulfill({ contentType: "application/pdf", path: resolve(file) });
      const art = /^\/images\/books\/([a-z0-9-]+\.webp)$/i.exec(url.pathname);
      if (art) return await route.fulfill({ contentType: "image/webp", path: join(artwork, art[1]) });
    }
    problems.push("Unmapped asset " + url.pathname);
  } catch (error) {
    problems.push(url.pathname + " " + error.message.slice(0, 100));
  }
  await route.abort();
}

function layout() {
  const selected = location.hash ? document.getElementById(location.hash.slice(1)) : null;
  const header = document.querySelector(".sw-public-nav")?.getBoundingClientRect();
  const kicker = selected?.querySelector(".sw-public-kicker")?.getBoundingClientRect();
  const errors = [];
  if (document.documentElement.scrollWidth > innerWidth) errors.push("Page overflow");
  if (location.hash && (!selected || !selected.getClientRects().length)) errors.push("No visible anchor");
  if (kicker && header && kicker.top < header.bottom - 1) errors.push("Section label behind navigation");
  for (const a of document.querySelectorAll('a[href^="#"]')) {
    if (a.hash && !document.getElementById(a.hash.slice(1))) errors.push("Missing " + a.hash);
  }
  for (const el of document.querySelectorAll("main :is(section,article,p,nav,form,figure,button,h1,h2,h3)")) {
    if (el.clientWidth && el.getBoundingClientRect().right > innerWidth + 5 && getComputedStyle(el).position !== "absolute")
      errors.push("Overflow " + el.tagName + " " + el.className);
  }
  for (const img of document.images) if (img.complete && !img.naturalWidth) errors.push("Image " + img.alt);
  return { errors, top: selected?.getBoundingClientRect().top, heading: document.title };
}

async function checkCharacterShelf(page) {
  const shelf = page.locator("#character-sheets");
  assert.equal(await shelf.count(), 1, "Missing or duplicate sheet shelf");
  const downloads = await shelf.locator("a[download]").evaluateAll(links => links.map(a => a.getAttribute("href")));
  const files = [sheets.pack, sheets.monochromePack, ...sheets.files];
  assert.deepEqual(downloads.sort(), files.map(file => file.href).sort());
  assert.equal(await shelf.locator('a[href$="READ-ME.txt"]').getAttribute("href"), sheets.readme);
  assert.ok((await shelf.locator(".sw-pack-bar").innerText()).includes(sheets.pack.pages + " pages"));
  const cards = shelf.locator("article");
  assert.equal(await cards.count(), sheets.files.length);
  for (const [i, file] of sheets.files.entries()) {
    const tile = cards.nth(i);
    const link = tile.locator("a.sw-publication-preview");
    assert.equal(await link.getAttribute("href"), file.href);
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.equal(await tile.locator("a[download]").getAttribute("href"), file.href);
    const expected = file.pages + (file.pages === 1 ? " page " : " pages ");
    assert.ok((await tile.locator(".sw-publication-meta").innerText()).startsWith(expected), file.id);
    const image = link.locator("img");
    await image.scrollIntoViewIfNeeded();
    await image.evaluate(img => img.decode());
    assert.ok(await tile.evaluate(el => el.scrollWidth <= el.clientWidth + 1), file.id + " overflow");
  }
}

async function inspect(context, width, name, path) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message.slice(0, 120)));
  page.on("response", res => {
    if (res.status() >= 400) errors.push(res.status() + " " + new URL(res.url()).pathname);
  });
  await page.route("**/*", route => serve(route, errors));
  const result = await page.goto(origin + path, { waitUntil: "domcontentloaded" });
  if (result?.status() !== 200) errors.push("Missing page");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  const report = await page.evaluate(layout);
  if (name === "sequence") {
    const body = await page.locator("body").innerText();
    for (const text of ["16d8", "24d8", "1dX", "the same rope", "The saved jackal has no output die listed", "PB +4 with a d6 deals 4d6"])
      if (!body.includes(text)) errors.push("Missing example " + text);
  }
  if (name === "gallery") {
    const loaded = await page.evaluate(async () => {
      for (const family of ["Teko", "Magra"]) for (const weight of [400, 700]) {
        const sample = "Aventură ȘȚ 16d8" + (family === "Teko" ? " नमस्ते" : "");
        const faces = await document.fonts.load(weight + " 24px " + family, sample);
        if (faces.length !== (family === "Teko" ? 3 : 2) || faces.some(font => font.status !== "loaded")) return false;
      }
      return true;
    });
    if (!loaded) errors.push("Missing local font subsets");
  }
  await page.screenshot({ path: join(proof, width + "-" + name + ".png") });
  if (name === "gallery" || name === "press") await checkCharacterShelf(page);
  await page.close();
  return { path, width, ...report, errors: [...errors, ...report.errors] };
}

mkdirSync(proof, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.SW_CHROMIUM || undefined, args: ["--disable-background-networking"] });
const results = [];
try {
  for (const [width, height] of [[1280, 860], [375, 812], [320, 640]]) {
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: width < 800, hasTouch: width < 800,
      serviceWorkers: "block", reducedMotion: "reduce", colorScheme: width < 800 ? "dark" : "light",
    });
    for (const [name, path] of Object.entries(routes)) {
      const report = await inspect(context, width, name, path);
      if (report.errors.length) console.error(width, path, report.errors.slice(0, 4));
      results.push(report);
    }
    console.log("Checked", width, Object.keys(routes).length, "pages");
    await context.close();
  }
} finally {
  await browser.close();
  writeFileSync(join(proof, "report.json"), JSON.stringify(results, null, 2) + "\n");
}
const failures = results.filter(r => r.errors.length);
console.log(results.length - failures.length, "of", results.length, "page checks passed");
if (failures.length) process.exitCode = 1;
