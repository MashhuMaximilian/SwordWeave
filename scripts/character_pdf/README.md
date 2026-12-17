# Character PDF runtime

`scripts/render-character-pdf.py` reads one JSON request from stdin and writes
one native PDF to `--output`. Its stdout is a single small JSON object containing
the output path/hash, page count, normalized options and selected density.
Failures go to stderr and exit nonzero; no snapshot is logged.

```json
{
  "character": {"name": "A character", "primitiveLinks": []},
  "options": {
    "style": "aegis",
    "density": "auto",
    "orientation": "portrait",
    "workbench": true,
    "color": false
  }
}
```

## Website print sections

The website sends an ordered selection in `options.modules`. Its source is
`src/lib/character-pdf/modules.ts`. Complete character is the initial preset.
At the table excludes the history, calculation sheets and worksheets. Full folio
adds advancement, action building, recovery, travel and cut-out cards. Custom
selections can print a single section such as inventory. The guide requires the
front. Include `workbench` in the selection to print it. The module list takes
precedence over the older boolean.

For a complete export set `options.modules` to the following array.

```json
["front", "guide", "primitives", "compositions", "inventory", "identity", "totals", "companions", "vehicles"]
```

With modules, `folio.py` assembles the selected sections using the existing
native engine and styles. `reference_pages.py` prepares rules from the
snapshot. `column_fit.py` and `adaptive_columns.py` measure actual text before
choosing card sizes, columns and continuation pages. `folio_leaves.py` builds
the guide and optional worksheets. Page links use physical page numbers,
including in folded landscape. Each companion or vehicle starts a fresh sheet.
Empty sections are skipped. A selection with no matching records produces
an explanatory page.

Omitting `modules` preserves the previous layout for existing scripts and the
Companion API. Publication scripts must opt into the new sections explicitly
and verify the resulting page counts and internal links before release.
In Python, import `MODULES` from `character_pdf.renderer`. Use
`list(MODULES[:9])` for Complete and `list(MODULES)` for the Full folio.
The public pack builder checks the two approved public snapshots before
rendering. The blank pack uses the same physical front and a matched set of
13 write-in worksheets in each orientation.

[Permission identifiers](permissions.py) use each pinned occurrence. A title,
category or price alone cannot establish a grant. The website resolves
`ordinaryDie` and condition labels through the shared game rules. A modifier
does not light up a die. The guide marks verb tiers only when an eligible
personal record backs the mark. Its four prompts summarize the Handbook’s
“Three access families”. They never expand the purchase. Printed P numbers
retain their links to the detailed records. When no condition is recorded,
leave it unknown. Only an explicit statement can say “Unrestricted”.

The modular pages use the bundled [Tinos](https://github.com/google/fonts/tree/main/ofl/tinos)
regular and italic faces for embedded serif text. Keep the original
[licence](../../assets/character-pdf/fonts/Tinos-OFL.txt) with the assets,
PDF attachments and archives. The archive builder uses the folio date and fixed read permissions for each member so a file copy does not change the ZIP checksum. Regenerate the color and monochrome packs
and both galleries when the renderer changes. See the [release sequence](../../docs/publications/playtest-release.md).

The browser stores presentation preferences per account locally and keeps
a generated PDF in memory while its dialog is open. The style gallery uses
only the approved public example. Generate both editions with
`scripts/prepare-character-pdf-previews.py --snapshot PATH` and again with
`--color`. The character preview, download and print all reuse the same
authorized PDF until the selection or saved character changes.

## Snapshot and layout

The character shape matches the existing public character snapshots, extended
with `pdfDerived` from the canonical game resolver. That block contains numeric
`attributes`, `saves`, `pb`, `dc`, `restCap`, `slotCapacity`, `carryCapacity`,
`movement` (`walk/climb/swim/fly/burrow`), practices with explicit training and optional per-attribute `attackBonuses`.
Archived snapshots without attack totals leave them off the front.
Item links can supply canonical `load` and `equippedSlotCost`. The renderer does
not infer rules from a character's name, level, or example build.

Primitive occurrences retain separate P references, effective mirrored rule
text is consumed exactly once, and supporting rules preserve item ownership.
Capability/effect references distinguish source ID, pinned version, mirrored
state and effective authored content. Repeated acquisitions keep their own P
references; a composition points only to matching pins and mirrored state.
When membership is ambiguous, all actual matching references remain visible
rather than choosing whichever occurrence was encountered last. Item primitive
fallbacks read the workspace graph's `parent` / `child` edges.
`dmNotes` are excluded; player notes and full authored rules are retained. A
single long rule splits at line boundaries and carries its reference onto the
next region. Front excerpts may be shortened. Include the full rules sections for complete text.
The front prints maximum Vitality/rest cap and leaves changing values writable.

The twelve approved v11 styles supply the connected frame and native interior
grammar. `design.py` compiles only definitions from the preserved v6-v11 source
files, avoiding their historical top-level temporary-font and example-character
work. Those source files are therefore explicit runtime dependencies. No
historical constructor or sample build is called. Fonts and selected original
rasters live in `assets/character-pdf`; PDFs embed grayscale images and the app
fonts. Body bold keeps Aubrey's metrics; Oxanium headings and Syne labels provide
hierarchy without a larger-looking inline face.

Optional `color: true` applies the established gold, teal, silver and pale-ivory
palette to the entire design. Frame recoloring preserves native dimensions and
alpha, using simulated metal relief rather than new artwork. Native cards,
rules, tables and display text use the same palette; source portraits and custom
artwork retain RGB. Default/explicit false output stays byte-identical monochrome.
`theme.py` is a runtime dependency, not a separate asset-generation step.

Portrait uses the full page. Native A4 landscape uses two panels with
16 pt between the engraved outer borders. Core values, owned access and
declared scale share the left half, with primitives on the right. When
a single rule exceeds a panel the renderer can split it at line boundaries.

`--manifest` records actual text/writing boxes, rule fragments, source records,
font and raster hashes, native image crop/transform intent, page roles, density
measurement and fold gutter. The final PDF still requires actual rendering and
PDF-operation verification before a publication claim. Landscape is a new local
review design; physical print-and-pencil review is pending.

Regression checks:

```sh
python -m unittest discover -s scripts/character_pdf -p 'test_*.py'
```

Hosted protection uses exact `@vercel/oidc` 3.8.5 to obtain the platform-issued
workload token for the matching environment and immutable deployment hostname.
HMAC still authorizes the native function. Configured automation credentials
and an exact-origin preview `_vercel_jwt` allowlist are fallbacks; no caller
OIDC header, Clerk cookie or authored content enters diagnostics. Deployment
protection stays enabled. The public route supplies its existing request URL
and cookie header only for this bounded preview fallback.
