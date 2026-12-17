"""Folio-preserving corrections to the released, illustrated art masters.

Folio numbers are one-based. Line indices are zero-based in the pinned source
and exclude images. A digest check in build-illustrated-books.py is mandatory.
Keep the table values in sync with the manuscripts and published catalogue.
"""
from pathlib import Path
import pymupdf as pdf

from .reading_order import restore_order

ROOT = Path(__file__).resolve().parents[2]
FONTS = ROOT / "assets/character-pdf/fonts"
INK = (23/255, 51/255, 49/255)
TEAL = (30/255, 112/255, 106/255)
GOLD = (135/255, 99/255, 35/255)
PAPER = (248/255, 243/255, 231/255)
SAGE = (173/255, 188/255, 176/255)
BODY = pdf.Font(fontfile=str(FONTS / "Aubrey.ttf"))

PHB = "players-handbook"
GM = "game-masters-guide"
SRD = "srd"
MASTERS = {
    PHB: "974a278a88f34ceb18670ec1688fa709ab5b7cdcee22d4c1cd0bb82276b700d9",
    PHB + "-full": "6215d7461b8fe5748898b586d6b89fde52a17a208d555eaea941345422fc39ae",
    GM: "2e039d0193d87235cebdc693acc3dbc8adf685fb44bd34977a54f8581b1651c7",
    GM + "-full": "80ccaed3aa3fc40f4fd317ec54271fff88940bbb58468411ff317cdce6940f44",
    SRD: "f356c7bd603812781954a6fabe5cedff792f3f6ca97c446c81cc54425bca39a1",
}

# Each change is an actual replacement of native type. No opaque text
# overlays or flattened spreads. Adjacent columns, linked text, counters,
# illustrations, edition credits and all unaffected folios stay intact.
REPLACE = {
    PHB: {
        37: {26: "range and d4 output are free baselines. Further reach"},
        38: {20: "d8 gives Mira the die type. For an ordinary hit,",
             21: "her PB +2 gives two dice. Agree the terms before",
             22: "she rolls."},
        43: {52: "training, +7, against the target's DC. A hit deals 2d8 Physical"},
        44: {29: "and deal 2d8 Magical Water damage on a hit. A projected"},
        46: {62: "comparison. Count equipment in External BU (p. 275)."},
        49: {14: "Permit d6 for suitable damage or healing. An ordinary damaging hit",
             15: "at PB +2 deals 2d6."},
        50: {8: "target's DC, then 2d6 Physical Stone damage on a hit. The"},
        71: {19: "Die type. PB dice per hit.", 20: "A compulsory attack, extra attacks or more targets"},
        78: {19: "Within access, propose dice above ordinary PB damage, more area, more targets or a longer duration. You do"},
        92: {22: "Set a ruler for reach, movement and areas together.",
             23: "Extreme continues past 120 ft. More reach never"},
        93: {2: "Output permission gives the die type for eligible",
             3: "damage or healing. On an ordinary damaging hit,",
             4: "roll current PB dice of that type. No extra Strain.",
             5: "It grants no attack, delivery method or target.",
             6: "When a range or output category is absent, use",
             7: "Touch or d4 respectively. See pages 267–270.",
             37: "source and domain where relevant. Raising dice"},
        94: {2: "count above the baseline does not itself add an"},
        99: {50: "grant an attack, add extra targets, automatically"},
        100: {4: "At PB +2, Water Impact deals 2d8 per ordinary hit. Proposing 3d8 against several people changes the",
              5: "scale. Check access and delivery. Agree the price of the attempt before rolling. You need not purchase",
              6: "the d8 permission again. Even a familiar action can carry a different Cost with people on both sides",
              7: "of the watercourse.",
              8: "Two sample hits at PB +2 use different eligible dice. Two d8s show 2 and 4 for 6. Two d4s show 1 and 4",
              9: "for 5. Use these totals only if the action deals damage and the attack actually hits. They are not"},
        106: {13: "A prepared seal can be the entire agreed Cost of",
              14: "closing one door. A whole hall changes the stakes.",
              15: "Discuss that scale before spending the seal.",
              16: "Keep permission, materials and current uses apart.",
              17: "Record the name and current value on the play",
              18: "sheet if useful. Do not use these counters as",
              19: "spell slots. Find the shared procedure and an",
              20: "optional record on pages 276–277."},
        123: {11: "Close, Near, Far, Very Far and Extreme set"},
        139: {7: "Close, Near, Far, Very Far and Extreme set practical reach. Extra distance alone grants no new sense"},
        147: {30: "13, a hit. At PB +2, 2d8 show 2 and 3. Torren has no"},
        166: {4: "creates. At PB +4, 4d10 is ordinary hit damage with",
              5: "d10 access. Reaching a distant crowd is a separate",
              6: "question. Describe the chosen output, recipients,",
              14: "Going beyond PB or changing area, targets or time",
              15: "need not require a separate purchase for every dial."},
        246: {17: "Permit d8 output for suitable damage or healing. Each ordinary",
              18: "damaging hit uses the attacker's current PB in dice."},
        247: {40: "Ordinary hit at PB +2, 2d8 Magical Water damage,"},
    },
    GM: {
        125: {6: "expression 3d8 Magical Water. Cover applies to the"},
        126: {47: "attack +7, 4d10 Magical Metal on a hit. A line affecting"},
        146: {7: "projected attack +3 against DC, dealing 2d8 Magical"},
        150: {6: "hits. Its 2d8 show 2 and 3. Torren has no applicable Water"},
        167: {15: "pinned versions and quantities. Record base and",
              16: "External BU separately on each side (p. 277). Linked",
              26: "Add each primary participant's chosen base once.",
              27: "Add External BU for items, companions, vehicles",
              28: "and other agreed contributions. Count each copy",
              29: "and its gear once. Mirror credit never adds base.",
              30: "Count independent actors separately."},
        169: {18: "Record Party BU and External BU separately, with",
              26: "version, External BU and quantity. A pinned definition",
              39: "creature BU and no extras. If party gear alone adds 8"},
        174: {26: "timing and Cost. A d10 permission alone grants no",
              27: "second intent. Each ordinary damaging hit uses the",
              28: "attacker's current PB in dice. A monster uses its own",
              29: "PB, derived from base BU plus applicable changes.",
              31: "target, attack +7, 4d10 Magical Metal on a hit. Structure II"},
        225: {32: "attack +7, 4d10 Magical Metal on a hit. A larger declared"},
        242: {16: "Base + External BU by source, unique actors, shared assets",
              18: "Base + External BU, unique actors, copies, versions and roles"},
        246: {19: "Permit d8 output for suitable damage or healing. Each ordinary",
              20: "damaging hit uses the attacker's current PB in dice."},
        249: {24: "Ordinary hit at PB +2, 2d8 Magical Water damage,"},
        260: {9: "Party base / External BU by source / actors / references",
              11: "Base / External BU / actors / quantity / version / tactics"},
    },
    SRD: {
        8: {32: "satisfy this requirement. Missing range and output categories receive the zero-BU Touch and d4 baselines."},
        11: {51: "readable. Missing range or output uses Touch or d4 respectively."},
        16: {29: "Agree units for reach, movement and areas together. Extreme can extend by table agreement. Range never"},
        17: {4: "Output permission gives the die type. An ordinary damaging hit uses the attacker's current PB in dice at no",
             5: "extra Strain. Neither targets nor a delivery method are implied. Keep authored exceptions and healing separate.",
             6: "Use Touch for a missing range category and d4 for a missing output category. See pages 79–82.",
             28: "relevant. Count above routine PB damage can add pressure. It does not buy an unrelated behavior or"},
        28: {4: "For an encounter, record name, objective, notes, each side's base and External BU, independent actors,",
             39: "d8 output for eligible damage or healing. Each ordinary damaging hit",
             40: "uses the attacker's current PB in dice."},
        37: {10: "determine reach and die types. Extra dice above ordinary PB damage, area, targets, duration and other",
             22: "Close reaches about 10 ft, Near 30 ft, Far 60 ft and Very Far 120 ft. Extreme allows continuous reach up"},
        39: {11: "Check reach. Close is about 10 ft, Near 30, Far 60 and Very Far 120. Extreme continues beyond 120 to",
             12: "about three miles. Use your setting's ruler for distance, movement and areas. Agree any extension. No extra"},
        55: {28: "For an encounter record the objective, each side's primary base and External BU, actors and copies.",
             29: "Count each participating copy once, including any shared vehicle. Include each copy's equipment once.",
             30: "Compare totals, counts and concentration of budget where those facts are available. Mirror credit is"},
        58: {47: "ft. At PB +3, roll the Physical-trained attack +6 against DC. Each hit deals 3d6 Physical Metal damage. It grants"},
        60: {6: "Prepare objectives, actors and independent state. Compare primary base and External BU on both sides.",
             10: "2. Enter Party BU and External BU by source, or calculate from accessible characters.",
             13: "5. Resolve opposition base and External BU. Keep equipment as the Item BU subtotal. Track spent BU",
             14: "separately.",
             23: "External BU = Item BU + Companion BU + Vehicle BU + other agreed contributions. Count each participating",
             24: "copy and each item once per side. Combined total = primary base BU + External BU. Count independent",
             25: "actors separately. With equipment alone, External BU equals the original Item BU. See page 87.",
             27: "combined party total. Do not divide by zero or an unknown value. Count independent actors by identity.",
             28: "Largest-creature share is the largest individual chosen base creature budget divided by"},
        61: {36: "Three default level 1 characters bring 75 Party BU. Their only external contribution is gear. If the total for"},
        65: {23: "Permit d8 for suitable damage or healing. Each ordinary damaging",
             24: "hit uses the attacker's current PB in dice."},
    },
}

REPLACE[PHB][3] = {4: "Interwoven edition • 16 December 2026",
                    21: "THE WOVEN ATLAS / INTERWOVEN EDITION / 16 DECEMBER 2026"}
REPLACE[SRD][1] = {9: "Standalone reference / 16 December 2026"}
REPLACE[SRD][67] = {18: "ft. Ordinary hit at PB +2, 2d8 Magical Water damage, projected through the actual path. At this table it"}
REPLACE[SRD][74] = {9: "SwordWeave by Marius Ion. Rules edition v0.1 alpha, revision of 16 December 2026. Writing, design and"}
for corrections in REPLACE.values():
    corrections[2] = {4: "revision of 16 December 2026. Writing, design and technical"}

LADDER = [
    ("Touch", "Self, contact or ordinary melee as applicable", 0),
    ("Close", "About 10 ft", 2),
    ("Near", "Up to 30 ft", 4),
    ("Far", "Up to 60 ft", 8),
    ("Very Far", "Up to 120 ft", 12),
    ("Extreme", "Beyond 120 ft continuously to about 3 miles", 24),
]


def lines(page):
    return [line for block in page.get_text("dict", flags=0)["blocks"] for line in block["lines"]]


def words(line):
    return "".join(span["text"] for span in line["spans"]).strip()


def put(page, x, y, copy, size=11.6, color=INK, face="Aubrey", width=470):
    font = BODY if face == "Aubrey" else pdf.Font(fontfile=str(FONTS / (face + ".ttf")))
    length = font.text_length(copy, fontsize=size)
    if length > width:
        ratio = width / length
        if ratio < 0.94:
            raise ValueError(f"{page.number + 1} {copy} needs {length:.1f} pts, has {width:.1f}")
        size *= ratio
    if not all(font.has_glyph(ord(char)) for char in copy):
        raise ValueError(f"Unknown glyph in {face}: {copy}")
    page.insert_text((x, y), copy, fontname="sw" + face, fontfile=str(FONTS / (face + ".ttf")),
                     fontsize=size, color=color)
    return pdf.Rect(x, y - size, x + font.text_length(copy, fontsize=size), y + size * .26)


def replace_ladder(page, slug):
    reference = slug == SRD
    left, top, bottom = (54, 207.4, 382.4) if reference else (39.6, 145, 300.04)
    cols = (61, 200.82, 429.52) if reference else (47.6, 154.41, 446.98)
    height = (bottom - top) / len(LADDER)
    # The original table's header and gold hairline remain. Re-space the
    # horizontal rules to fit six entries inside the original table bounds.
    page.draw_rect((left-.5, top+.36, 504.6, bottom-.36), fill=PAPER, color=None)
    for i, (name, reach, value) in enumerate(LADDER):
        y = top + height * (i + .5)
        if i:
            page.draw_line((left, y - height*.5), (504, y - height*.5), color=SAGE, width=.42)
        for x, label in zip(cols[:2], (name, reach)):
            put(page, x, y + 3.5, label, 11.5 if reference else 11.2, width=cols[2]-x-8)
        put(page, cols[2], y + 3, str(value), 10.4, face="BodyBold", width=39)


def span_style(line):
    span = max(line["spans"], key=lambda s: len(s["text"]))
    color = tuple(c / 255 for c in pdf.sRGB_to_rgb(span["color"]))
    return line["spans"][0]["origin"], span["size"], color


def right_edge(slug, folio, x):
    if slug == SRD:
        return 455 if folio in (28, 65) and 137 < x < 198 else 504
    if (slug, folio) == (PHB, 100):
        return 481
    if (slug, folio) in [(PHB, 78), (PHB, 139)]:
        return 510 if folio == 78 else 518
    if (slug, folio) == (PHB, 71) and x < 308:
        return 300
    if folio in (49, 246) and 150 < x < 202:
        return 453 if folio == 49 else 445
    if x < 115:
        return 261 if folio % 2 == 0 else 275.2
    return 504 if folio % 2 == 0 else 518.4


def check_copy(slug, folio, rows, page):
    """Check all the replacement text in context in an extracted page."""
    edits = REPLACE[slug][folio]
    ladder = {(PHB, 92): range(7, 22), (SRD, 16): range(12, 29)}.get((slug, folio), range(0))
    content = []
    for idx, row in enumerate(rows):
        if idx in ladder:
            if idx == ladder.start:
                content.extend(str(value) for record in LADDER for value in record)
        else:
            content.append(edits.get(idx, words(row)))
    if not compact(page.get_text()).startswith(compact("".join(content))):
        raise RuntimeError(f"Incorrect reading order on {slug} {folio}")


def amend(doc, slug, first):
    """Replace only marked glyphs and check all unmarked text survives."""
    changed = {}
    links = []
    for folio, changes in REPLACE[slug].items():
        page = doc[folio - 1]
        rows = lines(page)
        ladder = (slug, folio) in ((PHB, 92), (SRD, 16))
        removed = set(changes)
        if ladder:
            removed.update(range(7, 22) if slug == PHB else range(12, 29))
        for idx in removed:
            l, t, r, b = rows[idx]["bbox"]
            # Use a narrow strip through the centre of each line to avoid
            # touching a neighbouring line's descenders or an adjacent cell.
            mid = (t + b) / 2
            page.add_redact_annot((l, mid - 1.5, r, mid + 1.5), fill=False, cross_out=False)
        page.apply_redactions(images=pdf.PDF_REDACT_IMAGE_NONE, graphics=pdf.PDF_REDACT_LINE_ART_NONE)
        remaining = compact(page.get_text())
        for idx, row in enumerate(rows):
            needle = compact(words(row))
            if idx not in removed and needle and needle not in remaining:
                raise RuntimeError(f"Changed an adjacent line {slug} {folio} {idx}: {words(row)}")
        if len(page.get_contents()) != 1:
            raise RuntimeError(f"Expected normalized page {slug} {folio}")
        groups = {}
        for idx, copy in changes.items():
            previous = len(page.get_contents())
            (x, y), size, color = span_style(rows[idx])
            right = right_edge(slug, folio, x)
            if folio == 2:
                right = 261
            face = "Aubrey"
            if slug == PHB and folio == 3 and idx == 21:
                face, right = "Syne", 420
            bounds = put(page, x, y, copy, size, color, face=face, width=right-x)
            groups[idx] = page.get_contents()[previous:]
            if "p. 275" in copy or "p. 277" in copy or "page 87" in copy:
                links.append((folio, bounds, first + 8))
            if "pages 267" in copy or "pages 79" in copy:
                links.append((folio, bounds, first))
            if "276–277" in copy:
                links.append((folio, bounds, first + 9))
        if ladder:
            previous = len(page.get_contents())
            replace_ladder(page, slug)
            groups[7 if slug == PHB else 12] = page.get_contents()[previous:]
        if folio == 2:
            page.draw_line((39.6, 673), (504, 673), color=SAGE, width=.45)
            link = put(page, 39.6, 691, f"Playtest revision   /   Ordinary hits, declaring a sequence, companions, External BU and resources    /    {first}–{first+11}",
                       11.4, TEAL, width=464)
            links.append((folio, link, first))
        restore_order(page, rows, removed, groups)
        check_copy(slug, folio, rows, page)
        changed[folio] = len(removed)
    # Keep the original contents and locators useful in print as well as on
    # screen. These links occupy previously blank intervals between entries.
    toc_folio, x, y = {PHB: (5,54,688), GM: (7,230,606), SRD: (4,54,648)}[slug]
    page = doc[toc_folio - 1]
    bounds = put(page, x,y, f"Playtest rules and worksheets   /   {first}–{first+11}", 11.6, TEAL, "BodyBold", 260)
    links.append((toc_folio,bounds,first))
    if slug != GM:
        index = 266 if slug==PHB else 78
        page = doc[index-1]
        positions = [("Ordinary hits",1),("Action economy",2),("Companions",6),
                     ("Vehicles",7),("External BU",8),("Resources",9)]
        for idx,(heading,offset) in enumerate(positions):
            x = 40 + (idx % 3)*155 if slug==PHB else 299
            y = 657 + (idx // 3)*23 if slug==PHB else 144 + idx*25
            bounds = put(page, x,y, f"{heading}   /   {first+offset}", 11.2, TEAL, "BodyBold", 152)
            links.append((index,bounds,first+offset))
    return changed, links


def compact(text):
    return "".join(text.split())
