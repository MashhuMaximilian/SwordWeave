/** The default command is local, read-only and offline. Every remote step is explicit. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readFileSync } from "node:fs";

const revision = "playtest-2026-12-16";
const bucket = "swordweave-public-art";
const origin = "https://swordweave-public-art.ionmariusc97.workers.dev";
const site = "https://www.swordweave.quest";
const prefix = "documents/swordweave/v0.1-alpha/" + revision + "/";
const plan = "docs/publications/playtest-release.json";
const worker = "infrastructure/public-art/wrangler.jsonc";
const manifest = JSON.parse(readFileSync(plan, "utf8"));
const verification = JSON.parse(readFileSync("output/release/" + revision + "/verification.json", "utf8"));
const allowed = ["players-handbook","game-masters-guide"].flatMap(id =>
  [id,id+"-full",id+"-dark"]
).concat(["srd","srd-dark","quick-core/play","quick-core/create","quick-core/run","quick-core/create-and-publish"]);
const expected = new Set(allowed.map(name => name + ".pdf"));
const [mode = "--dry-run", ...extra] = process.argv.slice(2);
assert(["--dry-run","--deploy-worker","--apply","--verify-existing","--verify-site"].includes(mode) && !extra.length,
  "Choose exactly one release command. With no arguments this script only verifies local files.");

async function digest(stream, limit = Infinity) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.length;
    assert(bytes <= limit, "Received more data than the approved manifest allows");
    hash.update(chunk);
  }
  return { bytes, sha256: hash.digest("hex") };
}
async function match(stream, row) {
  const result = await digest(stream, row.bytes);
  assert.equal(result.bytes, row.bytes, "Incomplete download or file at " + row.href);
  assert.equal(result.sha256, row.sha256, "Hash mismatch at " + row.href);
}
assert.equal(manifest.revision,revision);
assert.equal(manifest.edition,"v0.1 alpha");
assert.deepEqual(manifest.worker,{bucket,prefix});
assert.equal(verification.status,"verified locally");
assert.equal(verification.revision,revision);
for (const path of [plan,worker,"infrastructure/public-art/worker.mjs"]) {
  assert.equal((await digest(createReadStream(path))).sha256,verification.inputs[path],
    "Release inputs changed. Audit the release again before publishing.");
}
assert.equal(manifest.pdfs.length,expected.size);
for (const row of manifest.pdfs) {
  const rel = row.r2Key.slice(prefix.length);
  assert(expected.delete(rel) && row.r2Key === prefix + rel, "Unexpected or repeated key " + row.r2Key);
  assert.equal(row.path,"output/pdf/" + rel);
  assert.equal(row.href,"/books/v0.1-alpha/" + revision + "/" + rel);
  assert.equal(row.stable,rel.startsWith("quick-core/") ? undefined : "/books/v0.1-alpha/" + rel);
  const proof = verification.files[row.id];
  assert(proof && proof.pages === row.pages && proof.file === row.filename && proof.sha256 === row.sha256);
  assert(lstatSync(row.path).isFile(), "Only regular files from this local release are accepted");
  await match(createReadStream(row.path),row);
  console.log("Verified locally",row.r2Key,row.bytes);
}
assert.equal(expected.size,0);

function wrangler(args) {
  const result = spawnSync("pnpm",["dlx","wrangler@4.40.0",...args],{stdio:"inherit"});
  if (result.status !== 0) throw new Error("Cloudflare command failed. Do not switch website destinations.");
}

async function remote(row, url, allowMissing = false) {
  const response = await fetch(url,{ redirect:"error", signal:AbortSignal.timeout(300000) });
  if (allowMissing && response.status === 404) {
    await response.body?.cancel();
    assert.equal(response.headers.get("x-swordweave-missing"), revision,
      "Cannot confirm an empty destination. Check the deployed worker before uploading.");
    return false;
  }
  assert.equal(response.status,200,"Download failed at " + url);
  const expectedType = row.path.endsWith(".zip") ? "application/zip" : "application/pdf";
  assert.equal(response.headers.get("content-type")?.split(";")[0],expectedType, "Unexpected MIME type at " + url);
  await match(response.body,row);
  console.log("Verified remote bytes",row.href);
  return true;
}

if (mode === "--dry-run") {
  console.log("Dry run complete. No worker deployment, writes or network calls.");
} else if (mode === "--deploy-worker") {
  // The new route whitelist is additive. Website redirects change in a separate release.
  wrangler(["deploy","--config",worker]);
} else {
  const missing = [];
  for (const row of manifest.pdfs) {
    const target = origin + "/" + row.r2Key;
    if (mode === "--verify-site") {
      for (const route of [row.href,row.stable].filter(Boolean)) {
        const response = await fetch(site + route,{redirect:"manual",signal:AbortSignal.timeout(30000)});
        await response.body?.cancel();
        assert([301,302,307,308].includes(response.status), "Missing redirect for " + route);
        assert.equal(response.headers.get("location"),target);
      }
    }
    if (!await remote(row,target,mode === "--apply")) missing.push(row);
  }
  // Check every destination before the first put, then recheck each key.
  // Run one publisher at a time. Wrangler puts are not an atomic batch.
  for (const row of missing) {
    const target = origin + "/" + row.r2Key;
    if (await remote(row,target,true)) continue;
    wrangler(["r2","object","put",bucket + "/" + row.r2Key,"--file",row.path,"--content-type","application/pdf","--remote"]);
    await remote(row,target);
  }
  if (mode === "--verify-site") {
    assert.equal(manifest.static.length,13);
    for (const row of manifest.static) {
      assert(/^\/(?:character-sheets|press)\//.test(row.href));
      await remote(row,site + row.href);
    }
  }
}
