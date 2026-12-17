# Generated character sheet verification

16–17 December 2026 · Local digital proofs

## Modular folio, 17 December

All 120 modular exports passed. The sample covers all 96 combinations of 12 styles, two orientations, two densities and two color modes. It varies level, content length and section choices. It is a balanced sample, rather than a full cross product of those additional factors.

- Reopened 1,680 pages. Matched 6,630 rule segments and checked 4,530 links. The six extended checks inspected 134,117 glyphs. The fixtures include a companion, a crewed vehicle, source-specific attack dice and a conditional modifier.
- Verified all 16 PDFs in the two editions of the public pack. The 92 pages contained 125,306 glyphs. All embedded raster artwork met at least 300 ppi. The correct P references in the guide led to the corresponding detailed rules. The isolated production-shaped renderer reproduced the 7-page portrait and 9-page landscape examples with matching page rasters. Their first pages also matched the approved Study 07 images before the reminders were added.
- The permission tests cover explicit, missing and unknown conditions, combined triggers, copied and mirrored permissions, mismatched bindings, modifiers and a title without a grant. Only an eligible recorded purchase can highlight a verb tier. The web snapshot uses the shared condition and output resolvers. Repeated purchases share a wider guide badge. Two separate P numbers keep two destinations, and longer lists retain at least one full P number before a count. Extra portrait and landscape checks at both densities covered a long domain, repeated tiers and conditional grants.
- The PDF dialog retained one authorized result for preview, download and print in isolated desktop and mobile browsers. Changing an option or the saved revision invalidated the result. Live sign-in and physical printing remain separate checks.
- All 63 native tests passed. A final run **without** `modules` rechecked 120 of the original 960 cases across all 96 formats, including 990 pages, 7,695 segments and 240 links. That sample overlaps the original run.

## Original layout, 16 December

**All 960 combinations passed after both layout fixes.** The verifier reopened 7,920 pages and matched 61,560 rule fragments and 1,920 link annotations. The six extended checks inspected 124,997 glyphs and verified embedded artwork, clipping, page geometry and font files. Minimum measured resolution of the native artwork was 366.24 ppi.

### Coverage

The first 120-case sample passed across all 96 formats. The final run took 55 minutes 34 seconds and checked every combination of 12 styles, 5 levels (3, 5, 10, 20 and 30), short or long content, portrait or landscape, normal or compact, color or monochrome.

[The verifier](../../scripts/verify-playtest-sheets.py) calls the same Python renderer as the website. It uses two original synthetic subjects, Nell Rivet and the courier Mossbell. Their figures are fixed layout inputs. The app supplies PB and resolved attack permissions before rendering. These tests check what the PDF prints. Engine calculations, access control and the [Companion walkthrough](playtest-gpt-compatibility.md) have separate tests.

| Area | Checked on each export |
| --- | --- |
| Combat and access | Player PB +2, +3, +4, +6 or +9 according to the test level. Companion PB +3. Personal d6, equipped item d12, conditional d10 modifier and explicit 1d4+1 recovery kept separate. |
| Play at the table | Six scaling axes with all 37 choices, separate writable attack count and damage dice, optional CV, owned Close, nearer reach guidance and an independent companion page. |
| Rule recovery | All numbered acquisitions, capability and effect references, item reference I01.P01, printed prose, clickable Markdown target and the final words of both long rules. The long fixture includes 39 personal primitives, 86 prose checkpoints and 45 companion checkpoints. |
| Private labels | Capped and uncapped counters, names of linked entries, consequence recovery and the absence of the hidden GM note. Only synthetic owner snapshots enter this run. |
| Rendering | Page count, size, requested density and color, embedded fonts and notices, actual page text for each painted fragment, continuation identities and bounds. Landscape words and form areas must keep the central 16-point fold clear. |

## Findings

- The first sweep passed all 120 automated cases. Visual review then found two clearance problems in small labels.
- A separate check read each half of a folded sheet independently. All 240 populated panels across 12 high-volume landscape exports retained the correct character or companion name.
- The Aegis junction crossed the practice legend on the regular portrait front. The legend moved 32 points right. The revised raster clears the junction and the verifier now checks the available space. Dots identify acquired range entries. Supporting text explains why a longer reach can also cover nearer targets.
- On the Tidal portrait companion, the fourth Mental practice met the decorative wave. Adding five points to the attribute card preserved the position of the notes below. In all 12 style proofs the last value now has 8.52 points of clearance.
- [The existing print check](../../scripts/verify-character-pdf-runtime.py) initially reported an intact multipage rule as missing. It had searched for one uninterrupted string across page headers. It now checks every fragment against its own PDF page before assembling the matching reference within one section. All four [regression cases](../../scripts/character_pdf/test_runtime_preflight.py) passed. Deleting the single marker `reach054` on page 5 of a separate temporary Serein PDF triggered the expected missing P01 fragment failure.
- All 49 character PDF tests passed, including 144 metric layouts at signed totals of +1, -12 and +123. The color test emitted one existing Pillow deprecation warning about `getdata`.
- Selected PNGs were reviewed visually. No physical printing, paper folding, network calls or live character data were involved.

## Reproduce

Use the local Python PDF environment with the pinned [renderer requirements](../../scripts/character_pdf/requirements.txt), PyMuPDF and pdfplumber. Poppler's `pdftoppm` is needed only for optional PNG proofs.

```sh
python -m unittest discover -s scripts/character_pdf -p 'test_*.py'
python scripts/verify-playtest-sheets.py --full --preflight --proof-dir tmp/pdfs/playtest-proofs
python scripts/verify-playtest-sheets.py --folio --preflight --proof-dir tmp/pdfs/modular-proofs
```

The verifier processes one temporary PDF at a time and removes it after the check. Omit `--full` for the 120-case balanced run. Add `--style aegis` to that shorter run for the 10-case style check. The optional `--preflight` runs the existing closed-file check on six representative exports. Omit `--proof-dir` to retain no raster proofs.
