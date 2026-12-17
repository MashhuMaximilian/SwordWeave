import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
const makeEnv = () => ({ ART: { get: async () => ({ body: 'art', size: 3, httpEtag: '"abc"', writeHttpMetadata: h => h.set('Content-Type', 'application/octet-stream') }) } });
test('only catalog images can be read and no mutations are exposed', async () => {
 for (const path of ['/api/icons/blob/private', '/images/private/a.png', '/images/lineages/', '/images/lineages/%2e%2e/private.png']) {
  let read = false;
  const response = await worker.fetch(new Request('https://art.example'+path), { ART: { get: () => {read=true;} } });
  assert.equal(response.status,404); assert.equal(read,false);
 }
 assert.equal((await worker.fetch(new Request('https://art.example/images/lineages/a.png',{method:'PUT'}),makeEnv())).status,405);
});
test('image bytes, MIME, browser cache, HEAD and ETag behave correctly', async () => {
 const url='https://art.example/images/lineages/a.webp';
 const get=await worker.fetch(new Request(url),makeEnv());
 assert.equal(await get.text(),'art'); assert.equal(get.headers.get('Content-Type'),'image/webp');
 assert.equal(get.headers.get('Cache-Control'),'public, max-age=86400');
 const head=await worker.fetch(new Request(url,{method:'HEAD'}),makeEnv());
 assert.equal(await head.text(),''); assert.equal(head.headers.get('Content-Length'),'3');
 assert.equal((await worker.fetch(new Request(url,{headers:{'If-None-Match':'"abc"'}}),makeEnv())).status,304);
 assert.equal((await worker.fetch(new Request(url),{ART:{get:async()=>null}})).status,404);
});

test('public monster portraits are readable while private and malformed keys remain blocked', async () => {
 const response=await worker.fetch(new Request('https://art.example/images/monsters/sinkhole-maw-graphic-v1.webp'),makeEnv());
 assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/webp');
 for(const path of ['/art/monsters/a.webp','/art/private/a.webp','/images/monsters/private.json','/images/monsters/%2e%2e%2fsecret.webp']) {
  let read=false;const result=await worker.fetch(new Request('https://art.example'+path),{ART:{get:()=>{read=true;}}});
  assert.equal(result.status,404);assert.equal(read,false);
 }
});

test('only the six released core PDFs are exposed with PDF headers', async () => {
 for (const name of ['players-handbook','game-masters-guide','srd']) for (const theme of ['', '-dark']) {
  const url=`https://art.example/documents/swordweave/v0.1-alpha/${name}${theme}.pdf`;
  const response=await worker.fetch(new Request(url),makeEnv());
  assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'application/pdf');
  assert.match(response.headers.get('Content-Disposition'),/^inline; filename="swordweave-/);
  assert.equal((await worker.fetch(new Request(url,{method:'HEAD'}),makeEnv())).headers.get('Content-Length'),'3');
 }
 for(const path of ['/documents/private/a.pdf','/documents/swordweave/v0.1-alpha/notes.pdf','/documents/swordweave/v0.1-alpha/srd.json','/documents/swordweave/v0.1-alpha/%2e%2e/private.pdf']) {
  let read=false;const response=await worker.fetch(new Request('https://art.example'+path),{ART:{get:()=>{read=true;}}});
  assert.equal(response.status,404);assert.equal(read,false);
 }
});

test('released book illustrations are exposed without opening other folders', async () => {
 for (const name of ['bridge','workshop','camp','tools','watcher','grazer','custodian']) {
  for (const suffix of ['.webp','-master.png']) {
   const response=await worker.fetch(new Request(`https://art.example/images/books/v0.1-alpha/${name}${suffix}`),makeEnv());
   assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),suffix.endsWith('.png')?'image/png':'image/webp');
  }
 }
 for (const path of ['/images/books/private/a.webp','/images/books/v0.1-alpha/draft.webp','/images/books/v0.1-alpha/bridge.json','/images/books/v0.1-alpha/%2e%2e%2fbridge.webp']) {
  let read=false;const response=await worker.fetch(new Request('https://art.example'+path),{ART:{get:()=>{read=true;}}});
  assert.equal(response.status,404);assert.equal(read,false);
 }
});

test('reviewed print revision is exposed without opening arbitrary revisions', async () => {
 for(const name of ['players-handbook','game-masters-guide']) for(const suffix of ['', '-dark']) {
  const response=await worker.fetch(new Request(`https://art.example/documents/swordweave/v0.1-alpha/print-r2/${name}${suffix}.pdf`),makeEnv());
  assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'application/pdf');
 }
 for(const name of ['phb-cover','gm-cover','party-cutout','custodian-cutout','skyborn-cutout','surgeon-cutout','guardian-cutout','artificer-cutout'])for(const suffix of ['.webp','-master.png']) {
  assert.equal((await worker.fetch(new Request(`https://art.example/images/books/v0.1-alpha/print-r2/${name}${suffix}`),makeEnv())).status,200);
 }
 for(const path of ['/documents/swordweave/v0.1-alpha/print-r2/srd.pdf','/documents/swordweave/v0.1-alpha/print-r3/players-handbook.pdf','/images/books/v0.1-alpha/print-r2/draft.webp']) {
  assert.equal((await worker.fetch(new Request('https://art.example'+path),makeEnv())).status,404);
 }
});

test('only the two reviewed Interwoven release PDFs are exposed', async () => {
 for (const name of ['players-handbook', 'players-handbook-full']) {
  const response = await worker.fetch(new Request(`https://art.example/documents/swordweave/v0.1-alpha/interwoven-2026-10-19/${name}.pdf`), makeEnv());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/pdf');
 }
 for (const path of ['game-masters-guide.pdf', 'draft.pdf', 'players-handbook-dark.pdf']) {
  assert.equal((await worker.fetch(new Request(`https://art.example/documents/swordweave/v0.1-alpha/interwoven-2026-10-19/${path}`), makeEnv())).status, 404);
 }
});

test('only the two founder-supplied organic GM PDFs are exposed without new write access', async () => {
 const prefix = 'https://art.example/documents/swordweave/v0.1-alpha/organic-2026-10-20/';
 for (const name of ['game-masters-guide.pdf', 'game-masters-guide-full.pdf']) {
  const response = await worker.fetch(new Request(prefix + name), makeEnv());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/pdf');
  assert.equal((await worker.fetch(new Request(prefix + name, { method: 'HEAD' }), makeEnv())).headers.get('Content-Length'), '3');
  assert.equal((await worker.fetch(new Request(prefix + name, { method: 'PUT' }), makeEnv())).status, 405);
 }
 for (const name of ['players-handbook.pdf', 'srd.pdf', 'game-masters-guide-dark.pdf', 'draft.pdf', '../notes.pdf', '%2e%2e%2fprivate.pdf']) {
  let read = false;
  assert.equal((await worker.fetch(new Request(prefix + name), { ART: { get: () => { read = true; } } })).status, 404);
  assert.equal(read, false);
 }
 assert.equal((await worker.fetch(new Request(prefix.replace('2026-10-20', '2026-10-21') + 'game-masters-guide.pdf'), makeEnv())).status, 404);
});

test('the exact founder-supplied SRD reference is readable without exposing siblings or writes', async () => {
 const prefix = 'https://art.example/documents/swordweave/v0.1-alpha/reference-2026-10-21/';
 const response = await worker.fetch(new Request(prefix + 'srd.pdf'), makeEnv());
 assert.equal(response.status, 200);
 assert.equal(response.headers.get('Content-Type'), 'application/pdf');
 assert.equal((await worker.fetch(new Request(prefix + 'srd.pdf', { method: 'HEAD' }), makeEnv())).headers.get('Content-Length'), '3');
 assert.equal((await worker.fetch(new Request(prefix + 'srd.pdf', { method: 'PUT' }), makeEnv())).status, 405);
 for (const name of ['srd-dark.pdf', 'srd-full.pdf', 'players-handbook.pdf', 'draft.pdf', '../notes.pdf', '%2e%2e%2fprivate.pdf']) {
  let read = false;
  assert.equal((await worker.fetch(new Request(prefix + name), { ART: { get: () => { read = true; } } })).status, 404);
  assert.equal(read, false);
 }
 assert.equal((await worker.fetch(new Request(prefix.replace('2026-10-21', '2026-10-22') + 'srd.pdf'), makeEnv())).status, 404);
});

test('only an allowed candidate PDF absent from the bucket is marked safe to populate', async () => {
  const base = 'https://art.example/documents/swordweave/v0.1-alpha/';
  const missing = { ART: { get: async () => null } };
  const response = await worker.fetch(new Request(base + 'playtest-2026-12-16/srd.pdf'), missing);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('X-SwordWeave-Missing'), 'playtest-2026-12-16');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  for (const path of ['srd.pdf', 'playtest-2026-12-16/other.pdf', 'playtest-2026-12-17/srd.pdf']) {
    const blocked = await worker.fetch(new Request(base + path), missing);
    assert.equal(blocked.status, 404);
    assert.equal(blocked.headers.has('X-SwordWeave-Missing'), false);
  }
});

test('playtest release exposes exactly the eight books and four short guides', async () => {
  const base = 'https://art.example/documents/swordweave/v0.1-alpha/playtest-2026-12-16/';
  const books = ['players-handbook', 'game-masters-guide', 'srd'];
  const files = [
    ...books.flatMap(book => [book, book + '-dark']),
    'players-handbook-full', 'game-masters-guide-full',
    ...['play', 'run', 'create', 'create-and-publish'].map(name => 'quick-core/' + name),
  ];
  for (const file of files) {
    const url = base + file + '.pdf';
    const response = await worker.fetch(new Request(url), makeEnv());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'application/pdf');
    assert.equal(await response.text(), 'art');
    assert.equal((await worker.fetch(new Request(url, { method: 'HEAD' }), makeEnv())).headers.get('Content-Length'), '3');
    assert.equal((await worker.fetch(new Request(url, { method: 'PUT' }), makeEnv())).status, 405);
  }
  for (const file of ['srd-full.pdf', 'draft.pdf', 'quick-core/run-dark.pdf', 'private/a.pdf', 'quick-core/a.pdf', 'run.pdf']) {
    const fail = { ART: { get: () => assert.fail('Unexpected object lookup') } };
    assert.equal((await worker.fetch(new Request(base + file), fail)).status, 404);
  }
});
