# Playtest release · 16 December rules and 17 December 2026 character sheets

**Release procedure for v0.1 alpha.** No site deployment, production migration, catalogue write, Cloudflare change, itch.io upload or GPT submission is part of the local run. Keep the current releases available until replacements are verified. No new public database entries or changes to the Companion contract are required.

## Public files verified on 17 December

- All 19 files downloaded through the free [itch.io page](https://mashhul.itch.io/swordweave) matched the manifest. The same filenames, slots and counters were retained.
- Worker `ff93d4aa` replaced `1eaa1d47` for the public book and artwork paths. All 12 PDF streams (761,242,470 bytes) matched the manifest. Conditional reads returned 304. Directory requests, transfer parts and unlisted PDFs were denied. The public Worker accepts only GET and HEAD.
- The full GM Guide is 315,330,117 bytes. For a fresh upload over the [dashboard limit](https://developers.cloudflare.com/r2/objects/upload-objects/), use an authorized multipart transfer or a fixed-length copy via the R2 binding. This release used two temporary parts and a single conditional put in an unpublished preview. Require the manifest SHA-256 and `If-None-Match: *` on the final put. Verify the complete download before removing temporary copies. Never deploy a write handler on the public Worker.

These checks cover the hosted files. Verify the website separately after Hetzner activates the new revision.

## What to inspect

| Destination | Files in this checkout | How to check |
| --- | --- | --- |
| Book readers, rules, builders, sheets and Companion | Application and generated reader data under `src/` | Application tests, local production build and browser checks |
| R2 via the read-only artwork worker | `output/pdf/` has eight long editions and four guides under `quick-core/` | [12 object keys and digests](playtest-release.json) |
| Printable sheets | `public/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/` | Four blank fronts, two 13-page worksheet sets, Tarn (7 pages), Orren (9 pages) and two 46-page ZIPs with instructions and credits |
| Session aids and creator kit | `public/press/materials/playtest-2026-12-16/` and the dated kit under `public/press/` | 2 fillable PDFs and the kit ZIP, plus Markdown and preview sources |
| Gallery and print selector | `public/publications/previews/2026-12-16/` and `public/character-sheet-styles/folio-2026-12-17/` | 42 page previews and all 96 sheet choices |
| [itch.io](https://mashhul.itch.io/swordweave) | `output/release/playtest-2026-12-16/itch-upload/` | 19 ordered downloads and [replacement listing copy](../marketing/itch-playtest-2026-12-16.md) |

For local inspection open `output/release/playtest-2026-12-16/index.html` from the linked worktree. It links the books, interface proofs, website assets and the [implementation report](../implementation/playtest-update-report.md). The review page and input inventory stay local. The adjacent `release-source-files.txt` records the intended source set at review time. Reconcile it with Git status before staging.

Keep the worktree until handoff is complete. Its ignored `output/` includes the actual R2 and itch.io files. The [tracked release map](playtest-release.json) records every PDF and ZIP, its byte count, SHA-256 and exact destination. `output/release/playtest-2026-12-16/` also holds `destinations.md`, `destinations.json`, `SHA256SUMS`, `verification.json` and the illustrated comparison. A source checkout alone cannot supply the masters or the release files.

### Character sheet edition

Keep the existing unpublished r4 download URLs and slots 10 and 19 on itch.io. The sheet manifests record the 17 December folio separately from the playtest edition. The four blank fronts use the same print geometry as the website export. Worksheet 6 covers a companion or vehicle, 7 covers resources, 8 separates External BU, and 11 records play. In both filled examples, page 2 links to the full entries. Check the [sheet matrix](../implementation/playtest-sheet-matrix.md) for what the tests cover.

Use only the two approved public snapshots. The generator verifies their file hashes, view permissions and reference pins. Never package review PDFs, private records, screenshots or the ignored work folders. The earlier untracked picker under `public/character-sheet-styles/playtest-2026-12-16/` is a local comparison set. Leave it out of the commit and build context. Keep the 96 current preview images and **both** folio manifests. Keep historical, already published edition paths intact.

## Reproduce locally

Use the repository's Node and pnpm versions with the frozen lockfile. Run commands from the worktree root. Use a Python 3.11+ virtual environment with the pinned packages in `scripts/character_pdf/requirements.txt`, plus PyMuPDF, pdfplumber, fontTools with WOFF support and Brotli. Install Poppler’s `pdftoppm` for preview checks. The production renderer dependencies have not changed. For the existing local candidate activate `.local-plans/venv`. This build used Python 3.12.2, PyMuPDF 2.2, pdfplumber 0.11.10, fontTools 4.69.1 and Brotli 1.2.1. The illustrated corrections check the input digests, normalized page operators, raster equality and copy order. Recheck the proofs when changing PDF engines.

1. Retain the five original illustrated masters under `.local-plans/masters/` using the filenames `players-handbook.pdf`, `players-handbook-full.pdf`, `game-masters-guide.pdf`, `game-masters-guide-full.pdf` and `srd.pdf`. Check their [pinned digests](../../scripts/illustrated/errata.py). They are the October Interwoven, Organic and Reference releases. Do not feed a revised PDF back as a master.
2. Keep the original artwork under `output/book-art/` and [approved Quick Core fonts](quick-core/README.md) under `tmp/pdfs/quick-core/fonts/`. If opaque field-atlas plates are missing, `python scripts/recover-dark-book-art.py "$OCTOBER_DARK_PDFS"` restores them locally from the verified October files. Keep the original transparent masters. Never enlarge a web thumbnail for print.
3. Set `SNAPSHOTS` to the directory of the two approved public inputs, `tarn-public-snapshot.json` and `orren-public-snapshot.json`. The local candidate has verified copies in `.local-plans/public-print` from `tmp/aegis-static-oct27` in the development checkout. Use `export SNAPSHOTS="$PWD/.local-plans/public-print"` in this tree. The pack generator verifies their teaching references. Keep private, owner and test-account exports out of this pipeline.

### Books and session aids

```sh
set -e
python scripts/build-books.py --dark-only
python scripts/build-illustrated-books.py --masters .local-plans/masters
python scripts/verify-illustrated-folios.py --masters .local-plans/masters
python scripts/build-swordweave-quick-core.py --release
python scripts/render-swordweave-quick-core.py --release
python scripts/verify-swordweave-quick-core.py --release
python scripts/build-companion-materials.py
python scripts/render-companion-previews.py
python scripts/verify-companion-materials.py
python scripts/build-press-kit.py
```

The packaging step writes the page counts, links and sizes of the twelve books and guides to `src/lib/publications/download-metadata.json`. After packaging, check the website and kit labels in `src/lib/marketing/press-kit.ts` against the generated file map. The illustrated build verifies that corrected lines copy in the original reading order and that restoring that order leaves each corrected image identical at 144 dpi. The final bytes can change across PDF engines, fonts and dates. Never reuse an earlier checksum to bypass a mismatch. Review the [rendered originals and reader paths](README.md) and check all three Handbook popover links.

### Character sheets and packages

The website and these public examples opt into native sections. The two examples use Complete, with the nine modules through vehicles. The Full folio adds worksheets. Omitting `modules` preserves the earlier layout used by Companion GPT. A renderer change invalidates the packs and both preview manifests. Regenerate all three before auditing.

```sh
set -e
python scripts/build-aegis-print-pack.py --snapshots "$SNAPSHOTS" --output output/pdf/print-pack/color --review .local-plans/pack/color --color
python scripts/build-aegis-print-pack.py --snapshots "$SNAPSHOTS" --output output/pdf/print-pack/mono --review .local-plans/pack/mono --zip-filename swordweave-aegis-character-sheets-v0.1-alpha-monochrome.zip
python scripts/prepare-character-pdf-previews.py --snapshot "$SNAPSHOTS/orren-public-snapshot.json"
python scripts/prepare-character-pdf-previews.py --snapshot "$SNAPSHOTS/orren-public-snapshot.json" --color
python scripts/verify-character-pdf-runtime.py .local-plans/pack/color/aegis*.json .local-plans/pack/mono/aegis*.json --output .local-plans/pack/preflight.json
python -m unittest discover -s scripts/character_pdf -p 'test_*.py'
python scripts/verify-playtest-sheets.py --preflight --full --proof-dir .local-plans/resources/full-proofs
python scripts/verify-playtest-sheets.py --folio --preflight --proof-dir .local-plans/pack-integration/proofs
python scripts/prepare-playtest-release.py
python scripts/audit-books.py
python scripts/verify-itch-downloads.py output/release/playtest-2026-12-16/itch
python scripts/verify-itch-downloads.py --upload-names output/release/playtest-2026-12-16/itch-upload
node --test infrastructure/public-art/worker.test.mjs
node scripts/publish-books.mjs --dry-run
```

The last command checks the verified local inventory without making network calls. Reaudit after changing an input. Run the application test suite against a separately authorized disposable target. Run `pnpm exec tsc --noEmit`, `pnpm build` and `pnpm perf:css`. With the built application serving the candidate files at localhost, run `node scripts/audit-publication-routes.mjs http://localhost:3347`. It checks actual local website redirects and downloads with the delivery worker reading local files. It does not contact the public delivery service.

### Browser check before approval

Use a local production build in an isolated environment with development fixtures. Keep real Clerk and database credentials out of this check. Copy the 15 approved book WebPs to `.local-plans/reader-art/` or set `SW_BOOK_ART` to their folder. Use the installed Playwright Chromium browser, or set `SW_CHROMIUM` to the local executable. Run the following from the worktree root with the local app already serving its static files.

```sh
node scripts/verify-playtest-pages.mjs http://localhost:3347
```

The check uses fresh browser contexts and serves requests from localhost or the local art and release files. It compares all ten sheet download links and eight preview targets on Books and Press with the reviewed manifest. It also checks the page counts, decoded images, print instructions and tile widths. It fails on unexpected external assets, missing anchors, clipped guide labels, missing font subsets or overflow. Inspect the 60 captures and `report.json` in `.local-plans/playtest-browser/`. This test covers anonymous pages. Check signed-in sheets separately with isolated fixtures.

## Authorized release sequence

Get the creator’s approval for the specific operations before performing them. A push to main can deploy automatically. Keep upload, website activation, catalogue edits and external publication distinct.

1. Fetch current main and review changes since the candidate base. Reconcile any overlapping work in isolation. Inspect proposed files including binary assets and untracked sources. Re-run checks after integration. Keep unapproved material, working notes, credentials, test databases, generated proof data and large R2 files out of the commit. Retain the last working site revision, worker and downloads for recovery.
2. With Cloudflare worker deployment and bucket upload authorized, run **one publisher at a time**. Run `node scripts/publish-books.mjs --deploy-worker` for the additive read allowlist. Then run `node scripts/publish-books.mjs --apply`. It checks all twelve destinations before the first upload. It accepts a missing object only from a worker that confirms this edition. Matching objects are reused. Stop on any conflict or partial failure and investigate. Keep the old site on the old paths.
3. Run `node scripts/publish-books.mjs --verify-existing`. This downloads the R2 files through the worker and checks status, type, size and digest. Only switch the website after all twelve pass. Keep earlier keys intact.
4. Commit, push and deploy the reviewed website changes only with approval. Run `node scripts/publish-books.mjs --verify-site` to check the 20 redirects, 12 worker files and 13 direct website downloads. Reopen the readers, guides, press kit and 96-choice selector. Repeat an authorized private sheet download, an anonymous denial, the companion play link and the [Companion cases](../implementation/playtest-gpt-compatibility.md) on the intended account. No GPT package, tool, scope or OAuth change is planned.
5. The [Extreme range catalogue correction](../implementation/playtest-catalogue-audit.md) requires its own data decision, backup, rehearsal and review. Skip that operation unless approved. Do not rerun market seeds or insert action permissions.
6. Only with separate itch.io approval, save the existing upload list, files and description. Update the same 19 numbered slots from `itch-upload/`, keeping the order and download terms. The files in `itch/` have review names. Only `itch-upload/` matches all 19 existing filenames. [Itch.io replaces a matching file and keeps its download count](https://itch.io/docs/itch/integrating/updates.html). Check the original names against the saved files before uploading. Use the complete display names in `destinations.md` and [guide](../marketing/itch-playtest-2026-12-16.md). Check the public page as a visitor. Save all downloads in a fresh directory, preserving the uploaded filenames. Run `python scripts/verify-itch-downloads.py --upload-names "$DOWNLOADED_FILES"`. Inspect the visible labels, saved form fields and a sample from each archive. Record the time, URL and results separately from local verification.
7. For a failed website cutover, restore the earlier site revision and leave the additive worker paths available. If itch.io checks fail, restore the saved files and description for the affected slots. Keep every previously published key and character pin. A data correction has its own recovery procedure.

Digital proofs do not establish physical print quality, third-party approval or a successful public release.
