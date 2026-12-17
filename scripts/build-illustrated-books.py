#!/usr/bin/env python3
"""Build and independently reopen the five illustrated playtest candidates.

Supply --masters with the five previously published PDFs named as in MASTERS.
All plates are local. This script neither downloads nor publishes anything.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import tempfile

import pymupdf as pdf

from illustrated.errata import PHB, GM, SRD, ROOT, REPLACE, MASTERS, amend, compact
from illustrated.spreads import Spreads, FOLIOS, EDITION, ART_USED, ART, URL
from illustrated.records import READING

OUT = ROOT / "output/pdf"
MANIFEST = ROOT / "docs/publications/playtest-illustrated-manifest.json"
REVISION = "playtest-2026-12-16"
INSERTED = len(FOLIOS)


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def require(value, message):
    if not value:
        raise RuntimeError(message)


def original_links(doc):
    return Counter((p.number, link.get("page", link.get("uri"))) for p in doc for link in p.get_links())


def attach(doc, folio, box, target):
    page = doc[folio-1]
    definition = {"from": pdf.Rect(box)}
    if isinstance(target, str):
        definition.update({"kind":pdf.LINK_URI,"uri":target})
    else:
        definition.update({"kind":pdf.LINK_GOTO,"page":target-1,"to":pdf.Point(0,0)})
    page.insert_link(definition)


def layout(page):
    return tuple(tuple(b) for b in [page.mediabox, page.cropbox, page.trimbox, page.bleedbox])


def typeset(master, target, key):
    slug = key.removesuffix("-full")
    with pdf.open(master) as doc:
        first = EDITION[slug][2]
        toc = doc.get_toc(simple=False)
        previous = original_links(doc)
        changes, links = amend(doc, slug, first)
        boxes = layout(doc[4])
        spreads = Spreads(slug, key.endswith("-full"), boxes[0][0]<0)
        with pdf.open(stream=spreads.build(),filetype="pdf") as appendix:
            require(len(appendix)==INSERTED, "Missing a teaching folio")
            if spreads.bleed:
                for page in appendix:
                    # Like the press masters, keep the 558 x 756 pt crop and
                    # extend the background 9 pt on all four sides.
                    for name, value in [("MediaBox","[-9 -9 567 765]"), ("CropBox","[0 0 558 756]"),
                                        ("TrimBox","[0 0 558 756]"), ("BleedBox","[-9 -9 567 765]")]:
                        appendix.xref_set_key(page.xref, name, value)
            doc.insert_pdf(appendix, start_at=first-1)
        for entry in toc:
            if entry[2] >= first:
                entry[2] += INSERTED
                entry[3]["page"] += INSERTED
        chapter = [[1,"Table reference / December 2026",first]]
        chapter.extend([[2,name,first+i] for i,name in enumerate(FOLIOS)])
        at = next((idx for idx,row in enumerate(toc) if row[2]>=first), len(toc))
        toc[at:at] = chapter
        doc.set_toc(toc, collapse=1)
        for source,bounds,dest in links + spreads.links:
            attach(doc,source,bounds,dest)
        doc.set_metadata({**doc.metadata, "title":doc.metadata["title"]+" / 16 December 2026",
                          "modDate":"D:20261216000000Z", "subject":"Playtest rules and table reference"})
        doc.save(target, garbage=2, deflate=True, no_new_id=True, use_objstms=1, raise_on_repair=True)
        return previous, changes, spreads, boxes


def verify(target, key, previous, changes, spreads, boxes):
    slug = spreads.slug
    first = spreads.first
    with pdf.open(target) as d:
        require(not d.is_repaired and len(d)==(90 if slug == SRD else 280), f"Invalid pages in {target}")
        links = original_links(d)
        require(not (previous-links),f"Lost a destination {previous-links}")
        require(all(0 <= dest < len(d) for page,dest in links if isinstance(dest,int)),"Bad internal target")
        for _, suffix in READING:
            require(any(str(url).endswith("#"+suffix) for _,url in links),f"Missing {suffix}")
        for id in (189,394,395,396,23972,23973):
            require(any(str(url).endswith("/library/item/PRIMITIVE:"+str(id)) for _,url in links),"Missing entry")
        require(all(1 <= row[2] <= len(d) for row in d.get_toc()),"Broken outline")
        fonts = set()
        for j in range(INSERTED):
            p = d[first+j-1]
            require(layout(p)==boxes, f"Trim changed {layout(p)} vs {boxes}")
            for font in p.get_fonts():
                if font[3]=="Helvetica": # Unused ReportLab default resource.
                    continue
                require(font[1]!="n/a",f"Unembedded {font}")
                fonts.add(font[3].split("+")[-1])
            for w in p.get_text("words"):
                require(w[0]>25 and w[2]<533 and w[1]>10 and w[3]<747,f"Text bounds: {w}")
            for l in p.get_links():
                require(l["from"] in p.rect, f"Invalid link bounds {l}")
        for n,replacements in REPLACE[slug].items():
            text = compact(d[n-1].get_text())
            for line in replacements.values():
                require(compact(line) in text, f"Missing revised rule on page {n}: {line}")
        content = "\n".join(page.get_text() for page in d)
        squashed = compact(content)
        for phrase in ("2d8 Magical Water", "4d10 Magical Metal" if slug==GM else
                       ("2d6 Physical Stone" if slug==PHB else "3d6 Physical Metal"),
                       "4 × 4d8 = 16d8", "24d8", "Multiattack", "External BU",
                       "Close", "Do not use these counters as spell slots.", "362 − 386 = −24",
                       "Ordinary d6 hit", "PB +2", "Marius Ion", "OpenAI"):
            require(compact(phrase) in squashed,f"Missing {phrase}")
        for stale in ("1d8 Magical Water","1d10 Magical Metal","1d6 Physical Stone","1d6 Physical Metal",
                      "1d8 Physical Metal", "17 October 2026","21 October 2026", "\ufffd"):
            require(compact(stale) not in squashed,f"Stale {stale}")
        print(f"{key} / {len(d)} pp / {sum(links.values())} links / {len(fonts)} embedded reference faces",flush=True)
        return {
            "file": "output/pdf/"+target.name,
            "masterSha256": MASTERS[key], "sha256": sha(target), "bytes": target.stat().st_size,
            "pages":len(d), "outlineEntries":len(d.get_toc()), "internalAndWebLinks":sum(links.values()),
            "masterLinkTargetsPreserved": sum(previous.values()),
            "referenceStarts":first, "referenceEnds":first+INSERTED-1,
            "revisedMasterFolios":sorted(changes), "referenceFonts":sorted(fonts),
            "referenceNativeLineCounts":[row["textLines"] for row in spreads.proofs],
            "contentSha256":hashlib.sha256(squashed.encode()).hexdigest(),
            "publicHref":f"/books/v0.1-alpha/{REVISION}/{key}.pdf",
            "r2Key":f"documents/swordweave/v0.1-alpha/{REVISION}/{key}.pdf",
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--masters", type=Path, required=True)
    parser.add_argument("--only", choices=MASTERS, help="Local proof only, does not replace the manifest")
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True,parents=True)
    manifest = {"status":"local candidate", "revision":REVISION,
                "plates":{key:sha(ART/(key+"-master.png")) for key in ART_USED},
                "files":{}}
    for key in ([args.only] if args.only else MASTERS):
        path = args.masters/(key+".pdf")
        require(sha(path)==MASTERS[key],f"Incorrect source {path}. No edits attempted.")
        with tempfile.TemporaryDirectory(dir=OUT) as work:
            target = Path(work)/(key+".pdf")
            status = typeset(path, target, key)
            manifest["files"][key] = verify(target, key, *status)
            target.replace(OUT/target.name)
    if not args.only:
        for slug in [PHB,GM]:
            master = manifest["files"][slug]
            high = manifest["files"][slug+"-full"]
            require(master["contentSha256"]==high["contentSha256"],f"{slug} reading/press text mismatch")
        MANIFEST.write_text(json.dumps(manifest, indent=2)+"\n")

if __name__ == "__main__":
    main()
