/** Exercise the built Next app locally with the actual public worker + local R2 files. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import worker from "../infrastructure/public-art/worker.mjs";

const origin = new URL(process.argv[2] || "http://localhost:3347");
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "localhost", "Local checks only");
const release = JSON.parse(readFileSync("docs/publications/playtest-release.json", "utf8"));
const paths = new Map(release.pdfs.map(r => [r.r2Key, r]));
const records = new Map();
const localR2 = {
  async get(key) {
    const row = paths.get(key);
    if (!row) return null;
    return {
      size: statSync(row.path).size, httpEtag: '"' + row.sha256 + '"',
      writeHttpMetadata() {},
      get body() { return Readable.toWeb(createReadStream(row.path)); },
    };
  },
};
async function read(response, expected) {
  assert.equal(response.status, 200, expected.path);
  const mime = expected.path.endsWith(".zip") ? "application/zip" : "application/pdf";
  assert.ok(response.headers.get("content-type")?.startsWith(mime), expected.path);
  const hash = createHash("sha256");
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    hash.update(chunk);
  }
  assert.equal(length, expected.bytes, expected.path);
  assert.equal(hash.digest("hex"), expected.sha256, expected.path);
}
for (const row of release.pdfs) {
  for (const route of [row.href, row.stable].filter(Boolean)) {
    const res = await fetch(new URL(route, origin), { redirect: "manual" });
    assert.equal(res.status, 307, route);
    const target = new URL(res.headers.get("location"));
    assert.equal(target.origin, "https://swordweave-public-art.ionmariusc97.workers.dev");
    assert.equal(target.pathname, "/" + row.r2Key);
    await res.body?.cancel();
    records.set(route, target.pathname);
    if (row.href !== route) continue;
    const get = method => worker.fetch(new Request(target, { method }), { ART: localR2 });
    const check = await get("HEAD");
    assert.equal(check.status, 200);
    assert.equal(Number(check.headers.get("content-length")), row.bytes);
    assert.equal(check.body, null);
    await read(await get("GET"), row);
  }
}
for (const row of release.static) {
  const local = await fetch(new URL(row.href, origin), { redirect: "manual" });
  await read(local, row);
}
console.log("Passed", records.size, "Next redirects,", paths.size, "Worker HEAD/GET pairs and", release.static.length, "static downloads.");
