#!/usr/bin/env python3
"""Compare the five December book files to their authenticated illustrated masters.

Every original page keeps its trim, crop, bleed and rotation. An unedited
folio must also match both the original text and the rendered page, even when
the new chapter has shifted its physical page number.
"""
import argparse
import hashlib
import json
from pathlib import Path

import pymupdf as pdf

from illustrated.errata import PHB, GM, SRD, ROOT, REPLACE, MASTERS, check_copy, lines


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def geometry(page):
    return page.rotation, page.mediabox, page.cropbox, page.trimbox, page.bleedbox


def image(page):
    return page.get_pixmap(dpi=54, colorspace=pdf.csRGB, alpha=False, annots=False).digest


def compare(directory):
    manifest = json.loads((ROOT / "docs/publications/playtest-illustrated-manifest.json").read_bytes())
    totals = {"originalPages": 0, "matchedPages": 0, "textEdits": 0, "navigationEdits": 0, "addedPages": 0}
    reports = {}
    for key, master_digest in MASTERS.items():
        slug = key.removesuffix("-full")
        row = manifest["files"][key]
        filename = key + ".pdf"
        master = directory / filename
        candidate = ROOT / "output/pdf" / filename
        if digest(master) != master_digest or digest(candidate) != row["sha256"]:
            raise ValueError(f"{key} does not match the recorded input or output")
        nav = {PHB: [5, 266], GM: [7], SRD: [4, 78]}[slug]
        changes = set(REPLACE[slug])
        start = row["referenceStarts"]
        count = row["referenceEnds"] - start + 1
        if changes.intersection(nav) or sorted(changes) != row["revisedMasterFolios"] or count != 12:
            raise ValueError(f"Check the expected folios for {key}")
        with pdf.open(master) as before, pdf.open(candidate) as after:
            if len(after) != len(before) + count or after.is_repaired:
                raise ValueError(f"Unexpected page count or repair in {key}")
            checked = 0
            for n, original in enumerate(before, 1):
                new = after[n - 1 + (count if n >= start else 0)]
                if geometry(original) != geometry(new):
                    raise ValueError(f"Changed page geometry in {key} {n}")
                if n in changes:
                    check_copy(slug, n, lines(original), new)
                if n in changes or n in nav:
                    if original.get_text() == new.get_text():
                        raise ValueError(f"Expected a revised page in {key} {n}")
                else:
                    if original.get_text() != new.get_text() or image(original) != image(new):
                        raise ValueError(f"Unexpected page edit in {key} {n}")
                    checked += 1
                if n % 16 == 0:
                    pdf.TOOLS.store_shrink(100)
            reports[key] = {"originalPages": len(before), "matchedPages": checked,
                            "textEdits": len(changes), "navigationEdits": len(nav), "addedPages": count}
            for field, value in reports[key].items():
                totals[field] += value
            print(f"{key} · {checked} untouched pages matched, {len(changes)} corrections, {len(nav)} locator pages", flush=True)
    return {"edition": manifest["revision"], "rasterDpi": 54, "counts": totals, "files": reports}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--masters", type=Path, required=True)
    result = compare(parser.parse_args().masters)
    print(json.dumps(result["counts"]))
    report = ROOT / "output/release" / result["edition"] / "illustrated-comparison.json"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps(result, indent=2) + "\n")
