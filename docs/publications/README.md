# SwordWeave core publications · v0.1 alpha

**16 December 2026 · Local candidate awaiting release approval.** Start with the [release checklist](playtest-release.md), [file map](playtest-release.json) and [itch.io copy](../marketing/itch-playtest-2026-12-16.md). The last public release and its links stay in place until the new files, delivery worker and site are approved.

## Readers and downloads

| Book | Reader | Illustrated pages | Dark pages | Reference pages in the illustrated PDF |
| --- | --- | ---: | ---: | --- |
| Player’s Handbook | [Player’s Handbook](https://www.swordweave.quest/books/players-handbook) | 280 | 185 | 267–278 |
| Game Master’s Guide | [Game Master’s Guide](https://www.swordweave.quest/books/game-masters-guide) | 280 | 177 | 269–280 |
| System Reference Document | [SRD](https://www.swordweave.quest/books/srd) | 90 | 126 | 79–90 |

The Handbook and GM Guide also have full-resolution illustrated files. They share the reading editions’ searchable text, links and navigation. The four [Quick Core](quick-core/README.md) guides, two fillable session aids, individual Aegis sheets, both print packs and creator kit have separate builds. The [download map](../../src/lib/publications/downloads.ts) and website redirects keep the reader URLs and established book links working.

## Source of each edition

- **Readers and dark PDFs.** The [manuscripts](manuscripts/) and [expanded lessons](expanded/README.md) feed `scripts/build-books.py`, including the field atlases, maps, worksheets, figures and index. Read the [dark manifest](playtest-dark-manifest.json) for page counts, links and section locations.
- **Illustrated PDFs.** The three published illustrated works have their own typography, artwork and page layouts. [The illustrated build](../../scripts/build-illustrated-books.py) verifies the five original master digests, corrects the native type on 52 distinct folios and inserts a twelve-page reference into each book. [Errata](../../scripts/illustrated/errata.py), [lessons](../../scripts/illustrated/lessons.py) and [worked records](../../scripts/illustrated/records.py) are editable sources. Keep them synchronized with the manuscripts and [illustrated manifest](playtest-illustrated-manifest.json).
- **Sheets.** The same native [renderer](../../scripts/character_pdf/renderer.py) produces the website export, examples and [Aegis print pack](aegis-print-pack-release.json). The 17 December folio retains the 12 designs, both orientations, both densities and the color and monochrome options. The website preview, print and download use the selected sections. Each public pack contains four fronts, 13 worksheets in each orientation and the two filled examples. Earlier callers that omit `modules` keep their layout. The [sheet verification](../implementation/playtest-sheet-matrix.md) explains the fixtures and limits.
- **Short formats.** See the [Quick Core manifest](playtest-quick-core-manifest.json), [fillable record checks](playtest-materials-manifest.json), [press sources](../../public/press/README.md) and [gallery page selection](../../src/lib/publications/preview-manifest.json).

The December playtest decisions take precedence over conflicting trial rules and older worked examples. Damage-triggered additional Vitality upkeep still has no agreed threshold, reset or excess procedure. Keep that question separate from terms set at the table. The proposed automated base-budget increase remains outside this revision. The approved PDF folio leaves the web play sheet structure in place.

## Historical records and print limits

Keep the [12 October release verification](release-verification-2026-10-12.md), [October manifest](release-manifest.json), [rulings](creator-rulings-2026-10-10.md), [audit](full-rules-audit-2026-10-10.md) and [sample encounter record](../library/system-encounters-v0.1-alpha.md) with their original dates. The historical PDFs and artwork keep their R2 keys. Archive checks use `python scripts/audit-books.py --october-archive`. The current default audits the December candidate.

All print checks are digital. The release includes no printer-specific PDF/X certification, paper proof, cover-spine calculation or claim of independent first-time playtesting.
