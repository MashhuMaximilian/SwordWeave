# SwordWeave compact core / 16 December 2026 candidate

Four free PDFs prepared for local review. Players use Play and Create. DMs
also use Run. Create & Publish explains reuse and distribution. The original
21 October PDFs and their release manifest stay intact. This revision needs
approval before upload or activation of its new download paths.

| Editable source | PDF pages | Purpose |
| --- | ---: | --- |
| `play.md` | 5 | Resolution, shared timing, six action permissions, scaling, consequences, optional resources and recovery. |
| `run.md` | 5 | Rulings, creature and vehicle operation, independent companions, External BU and advancement. |
| `create.md` | 5 | Characters, all 29 primitive families, reach and output, retraining and acquisition accounting. |
| `create-and-publish.md` | 4 | Compatible products, rights, attribution, selling, asset scope and approved creator note. |

The first three guides support paper play. The longer books provide more
examples and reference detail. The rule for additional Vitality upkeep after
incoming damage is still open. No independent newcomer test is claimed.

## Editing and reproduction

Edit the Markdown directly. Page and column comments preserve editorial
groups. The renderer flows the copy in reading order, holds headings with
following text, and keeps the existing A4 format, font sizes and complete
tables. The first three PDFs fail the build if they exceed five pages.

Use Python 3 with ReportLab, pypdf, pdfplumber, Pillow and Poppler's
`pdftoppm`. The book build supplies `Body.ttf`, `Bold.ttf` and `Display.ttf`
in `tmp/pdfs/books/`. The edition also uses the approved print workspace
fonts `output/publications/full-phb-v6/fonts/{semibold,oblique}.ttf` and
`output/publications/equation-lettering/fonts/syne-600-lining.ttf`. In an
isolated checkout, copy these three derivative fonts to
`tmp/pdfs/quick-core/fonts/` under their existing filenames. The build
records each font's digest in its local log.

```sh
python3 scripts/build-swordweave-quick-core.py --release
python3 scripts/render-swordweave-quick-core.py --release
python3 scripts/verify-swordweave-quick-core.py --release
```

The commands write the candidate PDFs under `output/pdf/quick-core/`.
Review renders, source hashes, cell geometry and verification live under
`output/publications/quick-core-release/`. The verifier checks the closed
files against the manuscript, worked examples, bookmarks, links and font
notices. On success it writes `docs/publications/playtest-quick-core-manifest.json`.
Keep the byte counts, pages and hrefs in `src/lib/publications/quick-core.ts`
in sync. Its focused tests compare the manifest, original PDF checksums,
guide links, analytics and search-readable exports.

For publication, the four files have reserved keys under
`documents/swordweave/v0.1-alpha/playtest-2026-12-16/quick-core/`.
The matching public paths start at
`/books/v0.1-alpha/playtest-2026-12-16/quick-core/`. The commands above
perform no uploads. After approval, verify the served bytes against the
candidate hashes before announcing availability. Website links appear in
Books, Rules, Creating, character creation, Combat and Press.

## Source and coverage ledger

Paths below are relative to the repository. The 16 December decisions in
`docs/implementation/playtest-update-plan.md` and the revised manuscripts
supersede conflicting earlier guidance. This packet preserves numerical
anchors, examples and scope boundaries in a condensed format.

| Area in the compact packet | Source |
| --- | --- |
| Ordinary damage, attack sequences, action prices and range tiers | Revised SRD manuscript, Resolution, Combat and movement, Scope and targeting. Verified catalogue IDs in the implementation plan. |
| Optional resources and a prepared seal | Expanded Handbook, A custom resource needs a real procedure. |
| Independent, crewed and mixed operation, External BU and copies | Revised GM Guide and expanded SRD, creature and encounter guidance. |
| Intent, Rule of Cool, distinction between rule/default/example | `docs/publications/manuscripts/system-reference-document.md`, Core procedure |
| Attributes, practices, positive owned Verb/Domain foundation | Same source, Character foundation; `docs/publications/expanded/srd-reference.md`, Character construction in full |
| Selected DC attribute eligibility | `src/lib/rules/play-guide.ts`, DC explanation: eligible proficient attribute |
| Checks, attacks, saves, Bias, ordinary rounding | SRD manuscript, Resolution; creator rulings, Stacking/bias |
| Location, range and projected/direct delivery | SRD manuscript, Scope and targeting; Load and delivery paths; creator rulings |
| Main Intent, Clash/Contest, reactions, movement and surprise | SRD manuscript, Combat and movement; creator rulings |
| Contextual Costs, CV, Strain, continuation and pending Vitality policy | SRD manuscript, Costs and persistence; creator rulings |
| Damage, massive damage, rescue, short/long rests | SRD manuscript, Recovery and equipment; expanded SRD, Recovery accounting |
| Body/item size, Load, slots and separate accounting | SRD manuscript, Recovery and equipment; expanded SRD, Item accounting |
| Access tiers, all 29 families, range/output and grant anchors | SRD manuscript, The primitive reference |
| Mira, her owned acquisitions, capability and ordinary hook | SRD manuscript, Worked records and table references |
| Mirror accounting and creation boundaries | Expanded SRD, Mirror accounting; manuscript progression and mirror examples |
| Creature formula, common-budget lookup and Canal Watcher | Expanded SRD, Creature construction; manuscript, Canal Watcher |
| Encounter appraisal, independent state and quantities | Expanded SRD, Encounter preparation; manuscript appraisal example |
| Cumulative levels 1-21 and post-21 spikes | SRD manuscript, Progression and Progress beyond level 21 |
| Existing MIT/CC BY scope and requested attribution wording | Repository `LICENSE` |
| Compatible commercial products, official free mechanics, future store/adventure status | `docs/publications/book-rights-policy.md`; `docs/publications/publishing-and-rights.md` |
| CC obligations and limits | `https://creativecommons.org/licenses/by/4.0/legalcode.en`, checked 21 October 2026 |
| Exact approved AI note | `scripts/phb_ai_disclosure.py`; all three approved paragraphs reproduced in Create & Publish |
| Palette, typography, semantic tables | `docs/publications/print-edition/accepted-book-standard.md`; SwordWeave book skills |

## Font notices

`font-notices/` retains SIL OFL 1.1 notices. Copyright identification is matched
to the actual embedded font metadata: Aubrey 2011, Syne 2019, Unica One 2012.
License text was checked against Google Fonts' official upstream OFL files.
Reading semibold/oblique are renamed SwordWeave derivatives of Aubrey; numeral
Syne is a lining-number derivative. Preserve OFL notices for the derivatives.
Each PDF embeds the three notice files as attachments; font binaries are not
offered as reusable packet assets. Document text and instructional graphics
carry CC BY 4.0; font licensing and branding rights remain separately scoped.
