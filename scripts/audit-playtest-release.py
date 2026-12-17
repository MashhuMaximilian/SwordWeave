#!/usr/bin/env python3
"""Read back the candidate, including the files actually headed to each destination."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import runpy
from urllib.parse import urlparse
import zipfile

from PIL import Image
import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs/publications"
PUBLIC = ROOT / "public"
SOURCE = ROOT / "src/lib/publications"
REVISION = "playtest-2026-12-16"
STAGE = ROOT / "output/release" / REVISION


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read(path):
    return json.loads(path.read_text())


def proof(path, record):
    require(path.is_file() and path.stat().st_size == record["bytes"] and sha(path) == record["sha256"],
            f"Wrong bytes in {path}")


def check_sheet_packs(release):
    """Recheck the shipped archives without depending on local build snapshots."""
    data = read(DOCS / "aegis-print-pack-release.json")
    current = data["current"]
    require(current["folioEdition"] == release["folioEdition"], "Folio edition mismatch")
    base = (PUBLIC / current["pack"]["href"].lstrip("/")).parent
    require(current == read(base / "manifest.json"), "Printed edition and website differ")
    listed = {row["href"]: row["sha256"] for row in release["static"]}
    approved = data["color"]["source_snapshots"]
    builder = runpy.run_path(str(ROOT / "scripts/build-aegis-print-pack.py"))
    require(approved == builder["PUBLIC_INPUTS"], "Unapproved example snapshot")
    require(builder["FOLIO_EDITION"].isoformat() == current["folioEdition"], "Mismatched folio builder")
    files = current["files"]
    require(len(files) == 8 and [r["pages"] for r in files] == [1, 1, 1, 1, 13, 13, 7, 9],
            "Recheck sheet page references, gallery and downloads")
    for row in files:
        require(listed.get(row["href"]) == row["sha256"], "Unlisted individual sheet")
    for edition, key in (("color", "pack"), ("monochrome", "monochromePack")):
        report, archive = data[edition], current[key]
        require(report["source_snapshots"] == approved, "Examples differ by print edition")
        require(report["color"] == archive["color"] == (edition == "color"), "Wrong print edition")
        require(archive["sha256"] == report["zip"]["sha256"] == listed.get(archive["href"]), "Archive drift")
        require(archive["pages"] == sum(r["pages"] for r in report["files"]), "Pack page total")
        for path, digest in report["renderer"].items():
            require(sha(ROOT / path) == digest, f"Outdated print pack after changes to {path}")
        with zipfile.ZipFile(PUBLIC / archive["href"].lstrip("/")) as z:
            names = z.namelist()
            members = [name for name in names if name.endswith(".pdf")]
            notices = {f"font-notices/{family}-OFL.txt" for family in ("Aubrey", "Syne", "UnicaOne", "Oxanium", "Tinos")}
            expected = {"READ-ME.txt", "CREDITS.txt"} | notices
            for f in files:
                folder = {"blank-front": "01-blank-fronts", "blank-support": "02-supporting-pages",
                          "example": "03-filled-examples"}[f["group"]]
                expected.add(f'{folder}/{f["id"]}.pdf')
            require(len(names) == len(expected) and set(names) == expected, "Unexpected print archive contents")
            for name, row, active in zip(members, report["files"], files, strict=True):
                require(Path(name).name == row["filename"] == active["id"]+".pdf", f"Wrong order in {edition}")
                require(row["pages"] == active["pages"] and z.getinfo(name).file_size == row["bytes"], name)
                require(hashlib.sha256(z.read(name)).hexdigest() == row["sha256"], name)
                if edition == "color":
                    require(row["sha256"] == active["sha256"], f"Different file inside ZIP for {name}")
            for notice in notices:
                require(z.read(notice) == (ROOT / "assets/character-pdf/fonts" / Path(notice).name).read_bytes(),
                        f"Incorrect font notice for {notice}")
            if edition == "color":
                for name in ("READ-ME.txt", "CREDITS.txt"):
                    require(z.read(name) == (base / name).read_bytes(), f"Different public {name}")
    return approved["orren"]


def check_pages(path, row):
    pages, fonts, links, glyphs, sizes, images = [], {}, Counter(), 0, set(), set()
    bounds, blanks, replacement, drawing = [], [], [], set()
    with pdf.open(path) as book:
        require(not book.needs_pass and not book.is_repaired, f"PDF recovery needed for {path.name}")
        require(len(book) == row["pages"], f"Wrong pages for {path.name}")
        outline = book.get_toc()
        require(all(0 < entry[2] <= len(book) for entry in outline), f"Invalid bookmark in {path.name}")
        for page in book:
            num = page.number + 1
            w, h = page.rect.width, page.rect.height
            sizes.add((round(w, 1), round(h, 1)))
            # The high-resolution editions contain large plates. Inspect actual
            # text runs without decompressing each image into the extraction.
            data = page.get_text("dict", flags=pdf.TEXTFLAGS_DICT & ~pdf.TEXT_PRESERVE_IMAGES)
            strings = []
            for block in data["blocks"]:
                for line in block.get("lines", []):
                    for span in line["spans"]:
                        text = span["text"].strip()
                        if not text:
                            continue
                        strings.append(text)
                        glyphs += len(text)
                        drawing.add(span["font"])
                        x0, y0, x1, y1 = span["bbox"]
                        if x0 < -0.5 or y0 < -0.5 or x1 > w + 0.5 or y1 > h + 0.5:
                            bounds.append([num, text[:40]])
                        if "\ufffd" in text or "\x00" in text:
                            replacement.append([num, text[:40]])
            images.update(ref[0] for ref in page.get_images())
            if not strings:
                blanks.append(num)
            pages.append(" ".join(" ".join(strings).split()))
            for ref in page.get_fonts(full=True):
                xref, _, family, name = ref[:4]
                if xref not in fonts:
                    body = book.extract_font(xref)[3] if xref else None
                    require(body or (family == "Type1" and name in {
                        "Helvetica", "Helvetica-Bold", "Times-Roman", "Courier", "Symbol", "ZapfDingbats"}),
                        f"Unembedded font in {path.name}: {name} ({family})")
                    fonts[xref] = (name.split("+")[-1], bool(body))
            for link in page.get_links():
                if link["kind"] == pdf.LINK_GOTO:
                    require(0 <= link["page"] < len(book), f"Bad page link {path.name}/{num}")
                    links["internal"] += 1
                elif link["kind"] == pdf.LINK_URI:
                    uri = link["uri"]
                    url = urlparse(uri)
                    require(url.scheme in ("https", "http", "mailto") and "localhost" not in uri and "127.0.0.1" not in uri,
                            f"Non-public link {path.name}/{num}")
                    links["external"] += 1
                else:
                    raise ValueError(f"Unresolved link {path.name}/{num}")
        text = "\n".join(pages)
        require(not replacement, f"Invalid glyph {path.name}: {replacement[:3]}")
        require(not bounds, f"Out-of-trim text {path.name}: {bounds[:4]}")
        require(not blanks, f"Empty text pages {path.name}: {blanks[:8]}")
        require(not re.search(r"/Users/|file://|\.local-plans/|(?:postgres|postgresql)://", text),
                f"Internal material in {path.name}")
        if row.get("r2Key") and "quick-core/" not in row["r2Key"]:
            require(len(links) > 0 and links["internal"] > 10, f"Links missing in {path.name}")
            require("Multiattack" in text and "Close" in text and "crew" in text.lower(), f"Old content in {path.name}")
        return {
            "file": path.name, "sha256": row["sha256"], "pages": len(book), "characters": glyphs, "trimPoints": sorted(sizes),
            "bookmarks": len(outline), "pdfLinks": dict(links),
            "embedded": sorted({name for name, embedded in fonts.values() if embedded}),
            "standardPDFFontsUsed": sorted({name for name, embedded in fonts.values() if not embedded and name in drawing}),
            "images": len(images), "pageTextSha256": hashlib.sha256(text.encode()).hexdigest(),
        }


def main():
    release = read(DOCS / "playtest-release.json")
    require(release == read(STAGE/"destinations.json"), "Upload list out of sync")
    require(read(SOURCE / "download-metadata.json") == {
        r["id"]: {"href": r.get("stable", r["href"]), "bytes": r["bytes"], "pages": r["pages"]}
        for r in release["pdfs"]
    }, "Website download sizes, pages or links have drifted")
    require(len(release["pdfs"]) == 12 and len(release["static"]) == 13, "Missing website files")
    example_digest = check_sheet_packs(release)
    seen, reports, source_pdfs = set(), {}, {}
    for record in release["pdfs"] + release["static"]:
        path = ROOT / record["path"]
        proof(path, record)
        require(record["href"] not in seen, "Duplicate website link")
        seen.add(record["href"])
        if path.suffix == ".zip":
            with zipfile.ZipFile(path) as z:
                require(z.testzip() is None, "Zip verification failed")
            continue
        if "pages" not in record:
            with pdf.open(path) as document:
                record["pages"] = len(document)
        name = path.stem.removeprefix("swordweave-")
        reports[name] = check_pages(path, record)
        source_pdfs[name] = record["sha256"]
    for book in ("players-handbook", "game-masters-guide"):
        for key in ("pageTextSha256", "bookmarks", "pages", "pdfLinks"):
            require(reports[book][key] == reports[book+"-full"][key], f"Edition mismatch in {book}, {key}")
    require([r["slot"] for r in release["itch"]] == list(range(1, 20)), "Missing itch slot")
    names = {r["uploadName"] for r in release["itch"]}
    require(len(names) == 19 and names == {p.name for p in (STAGE / "itch-upload").iterdir()
                                          if p.name != ".DS_Store"}, "Unexpected itch.io filenames")
    for record in release["itch"]:
        proof(ROOT / record["path"], record)
        proof(ROOT / record["source"], record)
        proof(STAGE / "itch-upload" / record["uploadName"], record)
    preview_count = 0
    for name, row in read(SOURCE / "preview-manifest.json").items():
        require(source_pdfs.get(name) == row["sourcePdfSha256"], f"Stale gallery {name}")
        for thumb in row["previews"]:
            require(1 <= thumb["page"] <= reports[name]["pages"], f"Thumbnail page missing {name}")
            file = PUBLIC / thumb["src"].lstrip("/")
            with Image.open(file) as preview:
                require(preview.size == (thumb["width"], thumb["height"]) and file.stat().st_size == thumb["bytes"], file)
                preview.load()
            preview_count += 1
    require(preview_count == release["previews"], "Missing preview")
    choices = set()
    styles = PUBLIC / "character-sheet-styles" / ("folio-" + release["folioEdition"])
    layout = {p.name: sha(p) for p in (ROOT / "scripts/character_pdf").glob("*.py")
              if not p.name.startswith("test_")}
    for name in ("manifest.json", "manifest-color.json"):
        style = read(styles / name)
        require(style["renderer_sha256"] == layout["renderer.py"] and style["layout_sha256"] == layout,
                "Stale style renderer or page layout")
        require(style["source_sha256"] == example_digest, "Unapproved preview character")
        require(len(style["images"]) == 48 and style["color"] == (name == "manifest-color.json"), name)
        for img in style["images"]:
            suffix = "-color" if style["color"] else ""
            expected = f'{img["style"]}-{img["orientation"]}-{img["density"]}{suffix}.webp'
            require(img["color"] == style["color"] and img["path"] == expected, "Preview option mismatch")
            file = styles / img["path"]
            proof(file, img)
            with Image.open(file) as picture:
                require(list(picture.size) == img["size"], file)
                picture.load()
            choices.add(tuple(img[key] for key in ("style", "orientation", "density", "color")))
    require(len(choices) == 96, "Missing sheet choice")
    summary = {"documents": len(reports), "pages": sum(r["pages"] for r in reports.values()),
               "glyphs": sum(r["characters"] for r in reports.values()), "gallery": preview_count,
               "sheetChoices": len(choices), "itch": len(release["itch"])}
    inputs = ["docs/publications/playtest-release.json", "infrastructure/public-art/wrangler.jsonc",
              "infrastructure/public-art/worker.mjs"]
    result = {"revision": REVISION, "status": "verified locally", "summary": summary, "files": reports,
              "inputs": {name: sha(ROOT / name) for name in inputs},
              "limits": ["Digital proofs only", "No external publishing or certification",
                         "External URL syntax checked, live destination checks follow release approval"]}
    (STAGE / "verification.json").write_text(json.dumps(result, indent=2)+"\n")
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
