#!/usr/bin/env python3
"""Exercise the local SwordWeave sheet renderer with original, synthetic snapshots.

Use the character PDF environment with PyMuPDF installed. No network, stored
characters or existing PDFs are needed. Temporary PDFs are unlinked after each
case. Add --proof-dir to rasterize a few review pages with local pdftoppm.
"""
import argparse
from collections import Counter
import gc
import itertools
from pathlib import Path
import re
import runpy
import subprocess
import tempfile
import time
import unicodedata

import pymupdf
from pypdf import PdfReader

from character_pdf.design import GROUPS, ROOT, STYLES
from character_pdf.renderer import MODULES, render

# These are snapshot inputs. The application's engine tests own the calculation.
LEVELS = {3: 2, 5: 3, 10: 4, 20: 6, 30: 9}
MIXES = list(itertools.product(("portrait", "landscape"), ("normal", "compact"), (False, True)))
NAME, PET = "Nell Rivet", "Mossbell"
LINK = "https://www.swordweave.quest/rules#first-character"
PROSE_STEPS = 86
COMPANION_STEPS = 45
PROOFS = {"aegis-portrait-normal-mono-L3-low", "aegis-landscape-compact-color-L20-high",
          "vesper-portrait-compact-color-L3-low", "helix-landscape-normal-mono-L20-high",
          "cipher-portrait-compact-mono-L20-high", "tidal-portrait-compact-color-L20-high"}


def practices(attributes, pb, companion_sheet=False):
    rows = []
    for group, skills in GROUPS:
        for index, name in enumerate(skills):
            training = int(group == "Physical") if companion_sheet else index % 3
            rows.append({"name" if companion_sheet else "practice": name, "training": training,
                         "total": attributes[group.lower()] + training*pb})
    return rows


def primitive(key, name, category, prose, mechanics="", **extra):
    return {"instanceId": f"occurrence-{key}", "primitiveId": key, "versionId": f"v{key}",
            "primitive": {"id": key, "name": name, "category": category, "buCost": 1,
                          "narrativeRule": prose, "mechanicalOutputText": mechanics,
                          "originalMechanicalOutputText": mechanics, **extra}}


def companion(high):
    attributes = {"physical": 2, "mental": 1, "magical": 0}
    route = "Follow the blue tassel until the last bell."
    if high:
        route += "\n\n" + " ".join(
            f"At bell{i:03}, check the trail and turn back if the light is out."
            for i in range(COMPANION_STEPS))
    return {
        "name": PET, "templateName": "Reed courser", "templateVersion": 2, "size": "SMALL",
        "identity": "Creature / Companion", "concept": "A shy courier who sings to bridge keepers.",
        "vitality": {"current": 8, "max": 12}, "speed": 30, "proficiencyBonus": 3,
        "attributes": attributes,
        "saves": {"physical": 5, "mental": 1, "magical": 0}, "attackBonus": 5, "saveDc": 11,
        "practices": practices(attributes, 3, companion_sheet=True),
        "attacks": {"summary": "3d4 per eligible hit", "lines": ["d4 · Courser · 3d4 per eligible hit"]},
        "resources": [{"name": "Beacon oil", "amount": "5", "links": ["Signal lamp"]}],
        "components": [{"name": "Signal lamp", "kind": "item", "quantity": 1,
                        "description": "Reveals the next marker after dark."}],
        "rules": [{"name": "Singing trail", "mirrored": False, "quantity": 1, "source": "Signal lamp",
                   "description": route + " The bellpath ends at dawn."}],
        "consequences": [{"title": "Wet fur", "duration": "Until warm",
                          "description": "Shivers after the crossing.", "effect": "Leaves tracks.",
                          "recovery": "Dry by the stove."}],
    }


def snapshot(level, high):
    pb = LEVELS[level]
    prose = f"Read the [harbour charter]({LINK}) before choosing a crossing."
    if high:
        prose += "\n\n" + " ".join(
            f"At reach{i:03}, check the guide line and take the marked route at low tide."
            for i in range(PROSE_STEPS))
    links = [
        primitive(1, "Lock watch", "CUSTOM", prose + " Return the charter to the ferryman."),
        primitive(2, "Verb Tier I", "VERB_TIER", "Make a simple change."),
        primitive(3, "Domain of Reed", "DOMAIN", "Work with reed and rush."),
        primitive(4, "Close Range", "RANGE", "Reach across the landing.", "Close reaches about 10 ft.", buCost=2),
        primitive(5, "Reed die", "INTENSITY_DICE", "Use a reed to sound the shallows.",
                  "Unlock [d6] damage or healing output."),
        primitive(6, "Dawn echo", "INTENSITY_DICE", "Listen for the echo.",
                  "Add 1d10 only when the bell rings.", hardModifiers=[
                      {"operation": "add", "condition": "When the bell rings."}]),
        primitive(7, "Return tide", "CUSTOM", "Wash away a footprint.",
                  "Restore exactly 1d4+1 Vitality.", hardModifiers=[{"operation": "add"}]),
    ]
    if high:
        links.extend(primitive(100+i, f"Buoy {i+1}", "CUSTOM",
                               f"Signal{i:03} marks a landing where the tide runs against the pier.")
                     for i in range(32))
    item_die = primitive(7001, "Bobbin die", "INTENSITY_DICE", "Available only through the bobbin.",
                         "Unlock [d12] damage or healing output.")
    echo = {"effectId": "glow", "versionId": "e1", "effect": {
        "id": "glow", "name": "Green flash", "description": "Shows the return route.",
        "primitiveLinks": [links[2]]}}
    signal = {"capabilityId": "guide", "versionId": "c1", "capability": {
        "id": "guide", "name": "Guide home", "description": "Tie a **green ribbon** at the landing.",
        "primitiveLinks": [links[3]], "effectLinks": [echo]}}
    attributes = {"physical": 2, "mental": 1, "magical": -1}
    spent = sum(row["primitive"]["buCost"] for row in links)
    return {
        "id": "sheet-witness", "name": NAME, "level": level, "viewerPermission": "OWNER",
        "primitiveLinks": links, "capabilityLinks": [signal], "effectLinks": [echo],
        "heritageLinks": [{"heritage": {"id": "keeper", "name": "Lock keeper", "kind": "UPBRINGING",
                                          "description": "Raised on a ferry."}}],
        "itemLinks": [{"quantity": 1, "equipped": True, "load": 1, "equippedSlotCost": 1,
                       "item": {"id": "bobbin", "name": "Tide bobbin", "size": "SMALL",
                                "buCost": 4, "primitiveLinks": [item_die]}}],
        "readOnlyGraph": {"nodes": [], "edges": []},
        "backstory": {"origin": "Maps the old river gates."},
        "notes": "Check the reed chart.", "dmNotes": "HIDDENLOCKNOTE",
        "vitality": {"max": 37, "current": 6},
        "buBalance": {"progressionPool": 100, "progressionSpent": spent,
                      "progressionRemaining": 100-spent, "itemBuSpent": 4},
        "volatility": {"rating": 0, "ceiling": 5, "levelBracket": "Fixture"},
        "pdfDerived": {"attributes": attributes, "currentLoad": 1, "equippedSlotsUsed": 1,
                       "saves": {"physical": 2+pb, "mental": 1, "magical": pb-1},
                       "pb": pb, "dc": 10+pb, "restCap": 11, "carryCapacity": 88, "slotCapacity": 4,
                       "movement": {"walk": 30, "swim": 10},
                       "practices": practices(attributes, pb)},
        "attacks": {"summary": f"{pb}d6 or {pb}d12 per eligible hit",
                    "lines": [f"d6 · Personal · {pb}d6 per eligible hit",
                              f"d12 · Tide bobbin · {pb}d12 per eligible hit",
                              "Confirm access before use · Dawn echo"]},
        "resources": [{"name": "Reed coils", "amount": "2 / 3", "source": "Marsh stores",
                       "note": "Replenish at the ferry.", "links": ["Tide bobbin", "Guide home"]}],
        "companions": [companion(high)],
    }


def cases(full):
    """Cover every format and each level/volume pair within each style."""
    order = (0, 3, 5, 6, 1, 2, 4, 7)
    for index, (style, _, _, _) in enumerate(STYLES):
        for offset, level in enumerate(LEVELS):
            for high in (False, True):
                balanced = order[(index + offset + 4*high) % len(order)]
                for mix in range(8) if full else [balanced]:
                    orientation, density, color = MIXES[mix]
                    options = dict(style=style, orientation=orientation, density=density, color=color,
                                   workbench=bool((index + offset + high) % 2))
                    name = "-".join((style, orientation, density, "color" if color else "mono",
                                     f"L{level}", "high" if high else "low"))
                    yield name, level, high, options


def require(test, detail):
    if not test:
        raise AssertionError(detail)


def packed(text):
    """Ignore PDF line breaks and typographic spacing, retain words and punctuation."""
    return "".join(unicodedata.normalize("NFKC", text).split())


def configure_folio(source, options):
    """Reuse the legacy stress fixture but supply real bindings and a second independent sheet."""
    options["modules"] = list(MODULES if options["workbench"] else MODULES[:9])
    p = [row["primitive"] for row in source["primitiveLinks"]]
    p[1]["mechanicalRule"] = {"family": "VERB_ACCESS", "bindings": {"tier": "I"}}
    p[2]["mechanicalRule"] = {"family": "DOMAIN_ACCESS", "bindings": {"domain": "Reed", "tier": "II"}}
    p[3]["mechanicalRule"] = {"family": "RANGE", "bindings": {"range": "Close"}}
    p[3]["mechanicalOutputText"] = p[3]["originalMechanicalOutputText"] = "Set maximum range to Close."
    p[4]["ordinaryDie"], p[5]["ordinaryDie"] = "d6", None
    ferry = dict(companion(False), vehicle=True, name="Windlass", templateName="Raft",
                 identity="Vehicle / Crewed", concept="A ferry on the eastern canal.",
                 rules=[{"name": "Tow line", "source": "Anchor", "mirrored": False, "quantity": 1, "description": "Carry ropes across the canal."}],
                 consequences=[], resources=[], components=[])
    source["companions"].append(ferry)


def check_folio(path, layout, source, options, high, pages, verify):
    """Check ink, ownership and navigation after merging the guide and the final pages."""
    verify["verify_rule_text"](layout, pages)
    count = verify["verify_navigation"](PdfReader(path, strict=True), layout)
    pb = source["pdfDerived"]["pb"]
    refs = [row["ref"] for row in layout["source_records"]["full_rules"]]
    expected = [f"P{i:02}" for i in range(1, len(source["primitiveLinks"])+1)]
    require(refs == expected + ["I01.P01"], f"primitive ordering {refs}")
    granted = {p["ref"]: p["permission"]["value"] for p in layout["primitive_records"]
               if p["permission"]["value"]}
    require(granted == {"P02": "I", "P03": "Reed", "P04": "Close", "P05": "d6"}, f"grants {granted}")
    front, guide = pages[:2]
    for token in ("P02", "P03", "P04", "P05", f"PB +{pb}", "Close P04 10 ft", "Extreme", "ATTACKS", "PER HIT",
                  "CV optional.", "Ordinary hit = PB in dice"):
        require(packed(token) in front, f"missing front label {token}")
    for token in ("VERB REMINDERS", "I P02 Interact", "II Reshape", "III Reconfigure", "IV Alter"):
        require(packed(token) in guide, f"wrong reminder or purchase {token}")
    destination = next(r["page"] for r in layout["rule_placements"]
                       if r["area"] == "full authored rules" and r["ref"] == "P02")
    mark, = [r for r in layout["text_boxes"] if r["page"] == 2 and r["text"] == "P02"]
    with pymupdf.open(path) as pdf:
        require(any(link.get("page") == destination - 1 and link["from"].intersects(mark["box"])
                    for link in pdf[1].get_links()), "missing or misdirected verb reference")
    text = "".join(pages)
    for token in (f"{pb}d6 per eligible hit", f"{pb}d12 per eligible hit", "3d4 per eligible hit",
                  "Confirm access before use", "Add 1d10 only when the bell rings.", "Reed coils / 2 / 3",
                  "Replenish at the ferry.", "Recovery: Dry by the stove.", "The bellpath ends at dawn.",
                  "Singing trail", "Return the charter to the ferryman.", "Windlass", "Tow line",
                  "Carry ropes across the canal.", "Vehicle of " + NAME, "Companion of " + NAME,
                  "I01.P01", "DOMAIN II / Reed", "VERB I", "DICE / d6", "RANGE / Close"):
        require(packed(token) in text, f"missing printed text {token}")
    require("HIDDENLOCKNOTE" not in text and f"{pb}d10pereligiblehit" not in text,
            "private note or damage modifier printed as permission")
    require(("Between scenes" in " ".join(r.get("chapter", "") for r in layout["roles"]))
            == options["workbench"], "worksheet selection")
    if high:
        for prefix, total in (("reach", PROSE_STEPS), ("Signal", 32), ("bell", COMPANION_STEPS)):
            for step in range(total):
                marker = f"{prefix}{step:03}"
                require(marker in text, f"omitted continuation {marker}")
    return count


def check_layout(layout, source, options, high):
    width, height = layout["page_size"]
    fold = layout["fold_gutter"]
    require((width > height) == (options["orientation"] == "landscape"), "orientation")
    require((fold and fold[1]-fold[0] >= 16) if width > height else not fold, "fold geometry")
    require(layout["chosen_density"] == options["density"], "requested density was changed")
    for group in ("text_boxes", "writing_fields", "choices", "rule_segments"):
        for entry in layout[group]:
            x, y, right, bottom = entry["box"]
            require(0 <= x <= right <= width and 0 <= y <= bottom <= height-30,
                    f"{group} outside printable area on page {entry['page']}: {entry['box']}")
            require(not fold or right <= fold[0] or x >= fold[1],
                    f"{group} in fold on page {entry['page']}: {entry['box']}")
    if "modules" in options:
        return len(layout["rule_segments"])
    owned = {(c["family"], c["option"]) for c in layout["choices"]
             if c["page"] == 1 and c["selected"] and c["meaning"] == "owned"}
    require({label for kind, label in owned if kind == "output_die"} == {"d6"},
            f"ambiguous or equipment die marked personal: {owned}")
    require({label for kind, label in owned if kind == "range"} == {"Close"}
            and ("verb_tier", "Tier 1") in owned, f"acquisitions {owned}")
    if options["style"] == "aegis" and width < height and options["density"] == "normal":
        hints = [e for e in layout["text_boxes"] if e["page"] == 1 and e["text"].startswith("Practice hex")]
        require(len(hints) == 1 and 411 <= hints[0]["box"][0] < hints[0]["box"][2] <= width-36,
                "Aegis practice legend missing or crossing the engraved joint")
    axes = Counter(c["family"] for c in layout["choices"]
                   if c["page"] == 1 and c["family"].startswith("intent_"))
    require(axes == {"intent_targets": 4, "intent_shape": 7, "intent_size": 5, "intent_placement": 5,
                     "intent_effect_duration": 8, "intent_casting_time": 8}, f"incomplete selection grid {axes}")
    fields = {e["role"] for e in layout["writing_fields"] if e["page"] == 1}
    require({"attack_count", "dice_count", "current_vitality"} <= fields, f"front fields {fields}")
    expected = [f"P{i:02}" for i in range(1, len(source["primitiveLinks"])+1)]
    refs = [row["ref"] for row in layout["source_records"]["full_rules"]]
    require(refs == expected + ["I01.P01"], f"missing, duplicate or unscoped references {refs}")
    priority = layout["front_order"]
    require(priority[0] == "P01" and priority[-2:] == ["P06", "P07"], f"primitive order {priority}")
    pb = source["pdfDerived"]["pb"]
    values = {row["role"]: row["value"] for row in layout["numeric_values"] if row["page"] == 1}
    require(values.get("pb") == f"+{pb}" and values.get("practice_knowledge") == f"+{1+2*pb}",
            "front PB or expertise value")
    require(any(n["role"] == "companion_proficiency" and n["value"] == "+3"
                for n in layout["numeric_values"]), "companion PB")
    if not fold:
        page = next(r["page"] for r in layout["roles"] if r["role"] == "companion")
        influence = next(p for p in layout["metric_pairs"]
                         if p["page"] == page and p["role"] == "practice_influence")
        require(influence["card"][3]-influence["value_box"][3] >= 7,
                "companion practice reaches the card ornament")
    if high:
        require(any(s["continued"] and s["ref"] == "P01" for s in layout["rule_segments"]),
                "oversized prose rule was not continued")
        require(any(r["role"] == "companion continuation" for r in layout["roles"]),
                "companion did not continue")
    return len(layout["rule_segments"])


def check_pdf(path, layout, source, options, high, verify=None):
    pages, links = [], []
    panels = {}
    fold = layout["fold_gutter"]
    with pymupdf.open(path) as pdf:
        require(len(pdf) == layout["pages"] and not pdf.is_repaired, "page count or structure")
        fonts = {font[0] for page in pdf for font in page.get_fonts()}
        require(fonts and all(pdf.extract_font(ref)[3] for ref in fonts), "font embedding")
        notices = {f"{family}-OFL.txt" for family in ("Aubrey", "Oxanium", "Syne", "UnicaOne")}
        if verify:
            notices.add("Tinos-OFL.txt")
        require(notices <= set(pdf.embfile_names()), "missing font license")
        require(NAME in pdf.metadata["title"], "document title")
        pixels = pdf[0].get_pixmap(matrix=pymupdf.Matrix(.2, .2)).samples
        has_color = any(max(rgb)-min(rgb) > 4 for rgb in zip(*[iter(pixels)]*3))
        require(has_color == options["color"], "front raster color")
        for page in pdf:
            require(all(abs(a-b) < .02 for a, b in zip(page.rect[2:], layout["page_size"])), "paper size")
            content = packed(page.get_text())
            pages.append(content)
            if fold:
                # Another panel's identical heading must not hide a missing identity.
                for index, (left, right) in enumerate(((0, fold[0]), (fold[1], page.rect.width))):
                    clip = (left, 0, right, page.rect.height)
                    panels[(page.number+1, index)] = packed(page.get_text(clip=clip))
            require("\ufffd" not in content, f"replacement character on page {page.number+1}")
            for link in page.get_links():
                if verify and link["kind"] == pymupdf.LINK_GOTO:
                    require(0 <= link["page"] < len(pdf), "invalid destination")
                    continue
                require(link.get("uri") == LINK and page.rect.contains(link["from"]),
                        f"unusable or unexpected link {link}")
                links.append(link["uri"])
            for x, y, right, bottom, word, *_ in page.get_text("words"):
                require(0 <= x <= right <= page.rect.width and 0 <= y <= bottom <= page.rect.height,
                        f"word outside page {page.number+1}: {word}")
                require(not fold or right <= fold[0] or x >= fold[1],
                        f"word in fold on page {page.number+1}: {word}")
    if verify:
        require(links, "missing external link on the full rule")
        return len(links) + check_folio(path, layout, source, options, high, pages, verify)
    require(len(links) >= 2, "front or full-rule hyperlink missing")
    for role in layout["roles"]:
        if "workbench" in role["role"]:
            continue
        identity = role.get("companion", NAME)
        text = panels[(role["page"], role["panel"])] if fold else pages[role["page"]-1]
        require(packed(identity) in text, f"identity missing on {role}")
    for segment in layout["rule_segments"]:
        expected = packed(segment["text"])
        text = panels[(segment["page"], segment["panel"])] if fold else pages[segment["page"]-1]
        require(expected in text, f"unrecovered text p{segment['page']} {expected[:84]}")
    pb = source["pdfDerived"]["pb"]
    for token in (f"LEVEL / BU {source['level']} /", f"PB +{pb}", "Ordinary hit = PB in dice",
                  "ATTACKS", "PER HIT", "CV optional.", "Close 10 ft", "P01 / Lock watch"):
        require(packed(token) in pages[0], f"missing front label {token}")
    document = "".join(pages)
    for token in (f"d6 · Personal · {pb}d6 per eligible hit", f"d12 · Tide bobbin · {pb}d12 per eligible hit",
                  "3d4 per eligible hit", "Confirm access before use · Dawn echo", "Add 1d10 only when the bell rings.",
                  "Restore exactly 1d4+1 Vitality.", "at no extra Strain", "I01.P01 / Bobbin die",
                  "Owned references: P04, E01.", "Owned references: P03.", "Reed coils / 2 / 3",
                  "Linked to Tide bobbin, Guide home", "Beacon oil / 5", "Linked to Signal lamp",
                  "Recovery: Dry by the stove.", "The bellpath ends at dawn.", "Return the charter to the ferryman.",
                  "Dots show acquired rules.", "A longer reach can include nearer targets.",
                  "Separate Item BU 4.", "Check the reed chart.", "Companion of " + NAME):
        require(packed(token) in document, f"missing printed text {token}")
    require("HIDDENLOCKNOTE" not in document and f"{pb}d10pereligiblehit" not in document,
            "private note or ambiguous die as damage")
    if high:
        counts = Counter(re.findall(r"(?:reach|Signal|bell)\d{3}", document))
        for prefix, total, copies in (("reach", PROSE_STEPS, 2), ("Signal", 32, 2), ("bell", COMPANION_STEPS, 1)):
            for step in range(total):
                marker = f"{prefix}{step:03}"
                require(counts[marker] == copies, f"{marker} found {counts[marker]} times, expected {copies}")
    return len(links)


def review_pages(path, directory, name, layout, high):
    # Bound proof storage even in the optional 960-case sweep.
    if not directory or name not in PROOFS:
        return
    directory.mkdir(parents=True, exist_ok=True)
    roles = {"companion", "companion continuation", "identity and notes", "primitive continuation"}
    page_numbers = {1}
    if high:
        for role in roles:
            pages = [r["page"] for r in layout["roles"] if r["role"] == role]
            if pages:
                page_numbers.add(pages[-1] if role == "companion continuation" else pages[0])
    for number in sorted(page_numbers):
        prefix = directory / f"{name}-p{number:02}"
        subprocess.run(["pdftoppm", "-png", "-scale-to", "1250", "-f", str(number), "-l", str(number),
                        "-singlefile", str(path), str(prefix)], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--folio", action="store_true", help="exercise Complete and Full folio with a crewed vehicle")
    parser.add_argument("--full", action="store_true", help="960 cases instead of the balanced 120")
    parser.add_argument("--style", choices=[s[0] for s in STYLES], help="limit to one print style")
    parser.add_argument("--proof-dir", type=Path, help="save selected proof PNGs, no PDFs")
    parser.add_argument("--preflight", action="store_true", help="also check actual PDF operators on six selected proofs")
    args = parser.parse_args()
    verify = runpy.run_path(str(ROOT / "scripts" / "verify-character-pdf-runtime.py")) if args.folio or args.preflight else None
    preflight = verify["verify"] if args.preflight else None
    selected = [c for c in cases(args.full) if args.style is None or c[3]["style"] == args.style]
    combinations = {(opts["style"], opts["orientation"], opts["density"], opts["color"]) for *_, opts in selected}
    require(len(combinations) == (8 if args.style else 96), "format coverage")
    require(len(selected) == (80 if args.full else 10) * (1 if args.style else 12), "volume/level coverage")
    parent = ROOT / "tmp" / "pdfs"
    parent.mkdir(parents=True, exist_ok=True)
    start = time.monotonic()
    pages = links = segments = failures = 0
    for name, level, high, options in selected:
        with tempfile.TemporaryDirectory(prefix="sheet-qa-", dir=parent) as temp:
            path = Path(temp) / "sheet.pdf"
            source = snapshot(level, high)
            if args.folio:
                configure_folio(source, options)
            try:
                manifest = Path(temp) / "manifest.json" if preflight and name in PROOFS else None
                layout = render({"character": source, "options": options}, path, manifest)
                review_pages(path, args.proof_dir, name, layout, high)
                if manifest:
                    check = preflight(manifest)
                    print("PREFLIGHT", name, check["glyphs"], "glyphs,", check["minimum_native_ppi"], "ppi", flush=True)
                require(len(PdfReader(path, strict=True).pages) == layout["pages"], "independent page count")
                segments += check_layout(layout, source, options, high)
                links += check_pdf(path, layout, source, options, high, verify if args.folio else None)
                pages += layout["pages"]
                print("PASS", name, layout["pages"], "pages", flush=True)
            except Exception as error:
                failures += 1
                print("FAIL", name, type(error).__name__, str(error)[:280], flush=True)
            finally:
                gc.collect()
    print(f"{len(selected)-failures}/{len(selected)} cases, {len(combinations)} print formats, "
          f"{pages} pages, {segments} rule segments, {links} links, {time.monotonic()-start:.1f} seconds")
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
