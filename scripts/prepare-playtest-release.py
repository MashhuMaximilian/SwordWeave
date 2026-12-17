#!/usr/bin/env python3
"""Build a local release candidate from verified PDFs. No network or uploads."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

import pymupdf as fitz
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
DATE = "2026-12-16"
VERSION = "playtest-" + DATE
FOLDER = "aegis-v0.1-alpha-" + DATE + "-r4"
URL = "/books/v0.1-alpha/" + VERSION + "/"
PREFIX = "documents/swordweave/v0.1-alpha/" + VERSION + "/"
BOOKS = ("players-handbook", "game-masters-guide", "srd")
QUICK = ("play", "create", "run", "create-and-publish")
MATERIALS = ("first-session-run-sheet", "build-with-neris")
OUTPUT = Path("output/pdf")
STAGE = Path("output/release") / VERSION
DOCS = Path("docs/publications")
DATA = Path("src/lib/publications")
FOLIO = "2026-12-17"
SHEETS = {
    "aegis-blank-portrait-normal": "Five spacious rule cards beside your owned access, with space for conditions and resources.",
    "aegis-blank-portrait-dense": "Fourteen quick rules in two columns, plus owned access and session trackers.",
    "aegis-blank-landscape-normal": "Fold between the character panel and twelve rule cards in two columns.",
    "aegis-blank-landscape-dense": "Fold between the character panel and sixteen quick rules in two compact columns.",
    "aegis-blank-supporting-portrait": "Print single pages for a binder. Page 6 tracks one companion or vehicle. Page 8 separates character and External BU.",
    "aegis-blank-supporting-landscape": "Two facing panels per sheet. Print page 7 for resources, or page 11 for consequences and recovery.",
    "aegis-example-tarn": "Level 1 in portrait. Follow Tarn’s Tier I action from the guide to its full rule and the blade that supplies the die.",
    "aegis-example-orren": "Level 16 in dense landscape. Trace Orren’s purchased tiers, item rules, conditional bonuses and totals.",
}


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def encode(data):
    return json.dumps(data, ensure_ascii=False, indent=2)


def store(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(encode(data) + "\n", encoding="utf-8")


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def require(condition, note):
    if not condition:
        raise ValueError(f"Release check failed for {note}")


def verify(path, row):
    require(path.is_file() and path.stat().st_size == row["bytes"] and sha(path) == row["sha256"], path)


def stage(path, destination):
    """Separate upload copies. Use APFS clones when possible, never mutable hard links."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        require(destination.is_file() and not destination.is_symlink(), destination)
        if sha(destination) == sha(path):
            return
    temp = destination.with_suffix(destination.suffix + ".staging")
    require(not temp.exists() and not temp.is_symlink(), temp)
    try:
        if sys.platform != "darwin" or subprocess.run(["cp", "-c", str(path), str(temp)], check=False).returncode:
            shutil.copyfile(path, temp)
        require(sha(temp) == sha(path), temp)
        temp.replace(destination)
    finally:
        temp.unlink(missing_ok=True)


def page_picture(path, number, length):
    with fitz.open(str(path)) as doc:
        page = doc[number - 1]
        scale = length / max(page.rect.width, page.rect.height)
        pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), colorspace=fitz.csRGB, alpha=False)
        return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def fronts(folder, files):
    # Reproduce the four-format contact sheet, including its original trim.
    image = Image.new("RGB", (1800, 1450), (238, 243, 239))
    draw = ImageDraw.Draw(image)
    label = ImageFont.truetype("assets/character-pdf/fonts/Syne.ttf", 17)
    sheets = [r for r in files if r["group"] == "blank-front"]
    require(len(sheets) == 4, "Aegis front selection")
    for i, record in enumerate(sheets):
        left, top = (i % 2) * 900, (i // 2) * 725
        shot = page_picture(folder / (record["id"] + ".pdf"), 1, 1720)
        shot.thumbnail((848, 640), Image.Resampling.LANCZOS)
        draw.text((left+28, top+12), record["label"], fill="#124b46", font=label)
        image.paste(shot, (left + (900 - shot.width)//2, top + 44))
    image.save(folder / "aegis-four-formats.webp", quality=91, method=6)
    image.save(folder / "aegis-four-formats.jpg", quality=93, subsampling=0, optimize=True)


def sheet_pack(proof):
    source = OUTPUT / "print-pack"
    dest = Path("public/character-sheets") / FOLDER
    dest.mkdir(exist_ok=True)
    preflight = read(proof / "preflight.json")
    require(preflight["status"] == "PASS" and len(preflight["files"]) == 16, "both eight-sheet proofs")
    hashes = {f["sha256"] for f in preflight["files"]}
    prefix = "/character-sheets/" + FOLDER + "/"
    reports, archives = {}, {}
    for family in ("color", "mono"):
        folder = source / family
        report = read(proof / family / "manifest.json")
        require(report["color"] == (family == "color"), family)
        require(report["folioEdition"] == FOLIO, "Study 07 print edition")
        require(len(report["files"]) == 8 and report["updated"] == DATE, "Aegis build")
        for script, expected in report["renderer"].items():
            require(sha(script) == expected, f"{script} changed after sheet generation")
        archive = folder / report["zip"]["filename"]
        verify(archive, report["zip"])
        with zipfile.ZipFile(archive) as z:
            require(z.testzip() is None, archive)
            pdfs = [x for x in z.namelist() if x.endswith(".pdf")]
            require(len(pdfs) == 8 and len(set(pdfs)) == 8, archive)
            for record in report["files"]:
                file = folder / record["filename"]
                verify(file, record)
                require(record["sha256"] in hashes, f"preflight {file}")
                member, = [x for x in pdfs if Path(x).name == file.name]
                require(hashlib.sha256(z.read(member)).hexdigest() == record["sha256"], member)
                if family == "color":
                    stage(file, dest / file.name)
                record.pop("manifest", None)
            for name in ("READ-ME.txt", "CREDITS.txt"):
                require(z.read(name) == (folder / name).read_bytes(), archive)
                if family == "color":
                    stage(folder / name, dest / name)
        stage(archive, dest / archive.name)
        archives[family] = dict(report["zip"], href=prefix+archive.name, color=report["color"],
                                pages=sum(f["pages"] for f in report["files"]))
        reports[family] = report
    from character_pdf.renderer import MODULES
    require(len(hashes) == 16, "distinct color and monochrome proofs")
    require(reports["color"]["source_snapshots"] == reports["mono"]["source_snapshots"], "public sources")
    require([r["id"] for r in reports["color"]["files"]] == list(SHEETS), "sheet order")
    files = []
    for row, other in zip(reports["color"]["files"], reports["mono"]["files"], strict=True):
        require(all(row[k] == other[k] for k in ("id", "group", "pages", "modules", "contents")), row["id"])
        expected = {"blank-front": ["front"], "blank-support": list(MODULES[2:]), "example": list(MODULES[:9])}
        require(row["modules"] == expected[row["group"]], row["id"])
        if row["group"] == "blank-front":
            require(row["pages"] == 1, row["id"])
        if row["group"] == "blank-support":
            require(row["pages"] == 13, "Check the page guide for the new supporting folio")
            for entry in row["contents"]:
                title = {6: "Companion or vehicle", 7: "Resources and rulings", 8: "Advancement and gear",
                         11: "What carries forward"}.get(entry["page"])
                require(not title or entry["section"] == title, "website worksheet references")
        if row["group"] == "example":
            require(any(e == {"page": 2, "section": "guide"} for e in row["contents"]), "page 2 guide")
        files.append(dict({k: row[k] for k in ("id", "label", "group", "pages", "bytes", "sha256")},
                          href=prefix + row["filename"],
                          edition=row["id"].replace("-blank", "").replace("-", "_"),
                          description=SHEETS[row["id"]]))
    fronts(dest, files)
    current = dict(version="v0.1-alpha", updated=DATE, revision=4, folioEdition=FOLIO, defaultEdition="gold_teal",
                   printable=True, fillable=False, physicalProof="pending",
                   sourceGeneratorCommit=reports["color"]["sourceGeneratorCommit"],
                   files=files, pack=archives["color"], monochromePack=archives["mono"],
                   preview=prefix+"aegis-four-formats.webp", readme=prefix+"READ-ME.txt")
    store(dest / "manifest.json", current)
    store(DOCS / "aegis-print-pack-release.json", {
        "current": current, "color": reports["color"], "monochrome": reports["mono"]})
    ts = DATA / "character-sheets.ts"
    code = ts.read_text()
    suffix = code[code.index("export function characterSheetDownloadEvent"):]
    code = code[:code.index("export const CHARACTER_SHEET_PACK")]
    for name, key in [("PACK", "pack"), ("MONOCHROME_PACK", "monochromePack"), ("FILES", "files"),
                      ("PREVIEW", "preview"), ("README", "readme")]:
        end = " as const;\n\n" if key in ("pack", "monochromePack", "files") else ";\n"
        code += "export const CHARACTER_SHEET_" + name + " = " + encode(current[key]) + end
    ts.write_text(code + "\n" + suffix)
    return current


def document_inventory():
    rows = []
    for record in read(DOCS / "playtest-illustrated-manifest.json")["files"].values():
        rows.append((Path(record["file"]), record))
    for record in read(DOCS / "playtest-dark-manifest.json")["pdfs"]:
        rows.append((OUTPUT / record["filename"], record))
    for record in read(DOCS / "playtest-quick-core-manifest.json")["pdfs"]:
        rows.append((Path(record["path"]), record))
    require(len(rows) == len({file.name for file, _ in rows}) == 12, "book inventory")
    for path, record in rows:
        verify(path, record)
        relative = path.relative_to(OUTPUT).as_posix()
        require(record.get("r2Key", PREFIX+relative) == PREFIX+relative, relative)
        with fitz.open(str(path)) as pdf:
            require(len(pdf) == record["pages"], relative)
        yield {
            "id": path.stem, "path": str(path), "filename": path.name, "href": URL+relative,
            "r2Key": PREFIX+relative, **({"stable": "/books/v0.1-alpha/"+relative} if "/" not in relative else {}),
            **{k: record[k] for k in ("bytes", "sha256", "pages")},
        }


def press_files():
    root = Path("public/press")
    kit = root / ("swordweave-creator-kit-v0.1-alpha-" + DATE + ".zip")
    records = read(DOCS / "playtest-materials-manifest.json")["pdfs"]
    with zipfile.ZipFile(kit) as z:
        require(z.testzip() is None, kit)
        for record in records:
            verify(Path(record["path"]), record)
            for key, digest in [("path", "sha256"), ("markdown", "markdownSha256"), ("preview", "previewSha256")]:
                p = Path(record[key])
                member = "swordweave-creator-kit/" + str(p.relative_to(root))
                require(sha(p) == record[digest] == hashlib.sha256(z.read(member)).hexdigest(), member)
    return {r["id"].removeprefix("swordweave-"): Path(r["path"]) for r in records}, kit


def previews(source):
    index = DATA / "preview-manifest.json"
    previous = read(index)
    require(source.keys() == previous.keys() and len(source) == 20, "all twenty publication previews")
    folder = Path("public/publications/previews") / DATE
    folder.mkdir(parents=True, exist_ok=True)
    pages = {"players-handbook": [1, 18, 270], "game-masters-guide": [1, 21, 277], "srd": [1, 12, 82]}
    pages.update({"aegis-blank-supporting-portrait": [1, 2, 6, 8],
                  "aegis-blank-supporting-landscape": [1, 2, 7, 11],
                  "aegis-example-tarn": [1, 2, 3], "aegis-example-orren": [1, 2, 6]})
    manifest = {}
    for key, record in previous.items():
        path = source[key]
        pictures = []
        for number in pages.get(key, [p["page"] for p in record["previews"]]):
            pic = page_picture(path, number, 1800)
            pic.thumbnail((1000, 1000), Image.Resampling.LANCZOS)
            dest = folder / f"{key}-{number}.webp"
            pic.save(dest, quality=91, method=5)
            with Image.open(dest) as proof:
                proof.load()
                require(proof.size == pic.size, dest)
            pictures.append(dict(src="/"+str(dest.relative_to("public")), width=pic.width, height=pic.height,
                                 page=number, bytes=dest.stat().st_size))
        manifest[key] = {"sourcePdfSha256": sha(path), "previews": pictures}
    store(index, manifest)
    return sum(len(m["previews"]) for m in manifest.values())


def website_record(source):
    return {"path": str(source), "href": "/" + str(source.relative_to("public")),
            "bytes": source.stat().st_size, "sha256": sha(source)}


# itch.io recognises a browser replacement by its original filename. Keep
# the names buyers received, even when the local PDF or label has changed.
ITCH_ORIGINALS = (
    "01-Play-SwordWeave-v0.1-alpha.pdf",
    "02-Create-SwordWeave-v0.1-alpha.pdf",
    "03-Run-SwordWeave-v0.1-alpha.pdf",
    "04-SwordWeave-Players-Handbook-v0.1-alpha.pdf",
    "05-SwordWeave-Game-Masters-Guide-v0.1-alpha.pdf",
    "06-SwordWeave-SRD-v0.1-alpha.pdf",
    "07-SwordWeave-First-Session-Run-Sheet-fillable.pdf",
    "08-SwordWeave-Build-with-Neris-fillable.pdf",
    "09-SwordWeave-Create-and-Publish-v0.1-alpha.pdf",
)


def itch_rows(books, user_files, sheets):
    colour, mono = (Path("public") / sheets[k]["href"].lstrip("/") for k in ["pack", "monochromePack"])
    printable = [Path("public") / r["href"].lstrip("/") for r in sheets["files"]]
    require(len(printable) == 8 and [r["group"] for r in sheets["files"]] == ["blank-front"]*4 + ["blank-support"]*2 + ["example"]*2, "itch print sequence")
    entries = [
        ("Start here — Play SwordWeave", books["play"]),
        ("Create SwordWeave", books["create"]),
        ("Run SwordWeave", books["run"]),
        ("Player’s Handbook — illustrated v0.1 alpha", books["players-handbook"]),
        ("Game Master’s Guide — illustrated v0.1 alpha", books["game-masters-guide"]),
        ("System Reference Document — v0.1 alpha", books["srd"]),
        ("First-session run sheet — fillable", user_files[MATERIALS[0]]),
        ("Build with Neris — fillable", user_files[MATERIALS[1]]),
        ("Create & Publish — creator guide", books["create-and-publish"]),
        ("Aegis color print pack (ZIP)", colour),
        *zip(["Blank portrait / normal", "Blank portrait / dense", "Blank landscape / normal",
              "Blank landscape / dense", "Blank supports / portrait", "Blank supports / landscape",
              "Tarn / level 1 filled example", "Orren / level 16 filled example"], printable),
        ("Aegis monochrome print pack (ZIP)", mono),
    ]
    outputs = []
    for i, (name, source) in enumerate(entries, 1):
        target = STAGE / "itch" / f"{i:02}-{source.name}"
        stage(source, target)
        # The two Aegis packs and eight individual sheets already use their
        # unprefixed website filenames on itch.io.
        original = ITCH_ORIGINALS[i - 1] if i <= len(ITCH_ORIGINALS) else source.name
        stage(source, STAGE / "itch-upload" / original)
        base = dict(slot=i, path=str(target), uploadName=original, source=str(source),
                    sha256=sha(target), bytes=target.stat().st_size)
        if target.suffix == ".pdf":
            with fitz.open(str(target)) as doc:
                base["pages"] = len(doc)
                if i < 10:
                    name += f" ({len(doc)} pages)"
        outputs.append(dict(base, label=f"{i:02} · {name}"))
    require(len(outputs) == len([p for p in (STAGE / "itch").iterdir() if p.name != ".DS_Store"]) == 19, "itch slot count")
    uploads = {row["uploadName"] for row in outputs}
    require(len(uploads) == 19 and uploads == {
        p.name for p in (STAGE / "itch-upload").iterdir() if p.name != ".DS_Store"
    }, "unexpected or duplicate itch upload name")
    return outputs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--proof", type=Path, default=Path(".local-plans/pack"))
    args = parser.parse_args()
    os.chdir(ROOT)
    books = list(document_inventory())
    # Keep download labels in sync with the bytes that actually ship.
    store(DATA / "download-metadata.json", {
        row["id"]: {"href": row.get("stable", row["href"]), "bytes": row["bytes"], "pages": row["pages"]}
        for row in books
    })
    sheet_manifest = sheet_pack(args.proof)
    sheet_pdfs = {f["id"]: Path("public") / f["href"].lstrip("/") for f in sheet_manifest["files"]}
    materials, kit = press_files()
    paths = {r["id"]: Path(r["path"]) for r in books if not r["id"].endswith("-full")}
    count = previews(paths | materials | sheet_pdfs)
    files = list(sheet_pdfs.values()) + [
        Path("public") / sheet_manifest[k]["href"].lstrip("/") for k in ("pack", "monochromePack")
    ] + list(materials.values()) + [kit]
    site = [website_record(path) for path in files]
    itch = itch_rows(paths, materials, sheet_manifest)
    data = {"edition": "v0.1 alpha", "revision": VERSION, "folioEdition": FOLIO,
            "status": "local candidate, publication requires approval", "previews": count,
            "worker": {"bucket": "swordweave-public-art", "prefix": PREFIX},
            "pdfs": books, "static": site, "itch": itch}
    store(DOCS / "playtest-release.json", data)
    store(STAGE / "destinations.json", data)
    (STAGE / "SHA256SUMS").write_text("".join(
        r["sha256"] + "  " + r["path"] + "\n" for r in books + site + itch))
    lines = ["# SwordWeave · 16 December rules and 17 December 2026 character sheets", "",
             "This is a local release candidate. Keep the existing public files available through verification.",
             "", "## Website and R2", "", "| Source | Destination | Bytes |", "|---|---|---:|"]
    lines += [f"| {r['path']} | {r.get('r2Key', r['href'])} | {r['bytes']:,} |" for r in books + site]
    lines += ["", "## itch.io", "", "Use itch-upload for in-place replacements. The numbered itch copies are for review.",
              "", "| Upload filename | Display name | Bytes |", "|---|---|---:|"]
    lines += [f"| {r['uploadName']} | {r['label']} | {r['bytes']:,} |" for r in itch]
    (STAGE / "destinations.md").write_text("\n".join(lines)+"\n")
    print(f"Prepared {len(books)} R2 PDFs, {len(site)} website downloads, {count} gallery previews and {len(itch)} itch files.")


if __name__ == "__main__":
    main()
