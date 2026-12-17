#!/usr/bin/env python3
"""Verify the local handouts, fill every field on disposable copies and prepare cover previews.

Run after build-companion-materials.py. Requires PyMuPDF, Pillow and Poppler.
Only blank originals under public/press/materials/ are release inputs.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import unicodedata

import pymupdf as pdf
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/publications/printable-review'
REVISION = 'playtest-2026-12-16'
LICENSE = 'https://creativecommons.org/licenses/by/4.0/'
SPECS = {'first-session-run-sheet': (2, 15, 6), 'build-with-neris': (3, 4, 0)}


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def compact(text):
    return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFKC', text).lower())


def check_copy(page, spec, markdown):
    text = compact(page.get_text())
    required = [spec['title'], *(item['title'] for item in spec['links'])]
    for block in spec['blocks']:
        if block['type'] == 'table':
            # Foundation portraits have individual captions instead of a printed header.
            if block['headers'][0] != 'Foundation':
                required.extend(block['headers'])
            required.extend(cell for row in block['rows'] for cell in row)
        elif block['type'] == 'checks':
            required.extend(block['items'])
        else:
            required.append(block['text'])
    for line in required:
        assert compact(line) in text, ('PDF text missing', page.number + 1, line)
        assert compact(line) in markdown, ('Markdown text missing', page.number + 1, line)
    return len(required)


def exercise(document, blank_source, proof):
    """Match the original field IDs and prove data and appearance survive saving."""
    answers, views = {}, {}
    with pdf.open(blank_source) as prior:
        original = [[(w.field_name, w.field_type) for w in page.widgets()] for page in prior]
    assert original == [[(w.field_name, w.field_type) for w in page.widgets()] for page in document]
    for page in document:
        widgets = list(page.widgets())
        for i, widget in enumerate(widgets):
            key = widget.field_name
            assert key not in answers and widget.field_label
            assert widget.field_flags & 3 == 0, ('Read-only or required widget', key)
            assert int(document.xref_get_key(widget.xref, 'F')[1]) & 4, ('Unprintable widget', key)
            assert page.rect.contains(widget.rect) and widget.rect.y1 <= 780
            assert not any(widget.rect.intersects(w.rect) for w in widgets[:i]), key
            assert not any(widget.rect.intersects(pdf.Rect(*word[:4])) for word in page.get_text('words')), key
            if widget.field_type == pdf.PDF_WIDGET_TYPE_CHECKBOX:
                assert widget.field_value == 'Off'
                answer = widget.on_state()
            else:
                assert widget.field_type == pdf.PDF_WIDGET_TYPE_TEXT and widget.field_value == ''
                answer = f'Entry {i+1} on page {page.number+1}'
                if widget.field_flags & (1 << 12):
                    answer += '\nSecond line saved'
            views[key] = page.get_pixmap(clip=widget.rect).digest
            answers[key] = answer
        for widget in widgets:
            widget.field_value = answers[widget.field_name]
            widget.update()
    document.save(proof)
    with pdf.open(proof) as result:
        for page in result:
            for w in page.widgets():
                assert w.field_value.replace('\r', '\n') == answers[w.field_name], w.field_name
                assert page.get_pixmap(clip=w.rect).digest != views[w.field_name], ('Missing appearance', w.field_name)
                if w.field_type == pdf.PDF_WIDGET_TYPE_TEXT:
                    assert compact(answers[w.field_name]) in compact(page.get_text(clip=w.rect)), w.field_name
    return len(answers)


def verify(material):
    slug = material['slug']
    key = slug.removeprefix('swordweave-')
    pages, fields, checks = SPECS[key]
    source = ROOT / 'public/press/materials' / REVISION / (slug + '.pdf')
    md = source.with_suffix('.md')
    for kind, path in [('pdf', source), ('markdown', md)]:
        assert material[kind] == '/' + path.relative_to(ROOT / 'public').as_posix()
        assert digest(path) == digest(ROOT / 'output/pdf/materials' / REVISION / path.name)
    markdown = compact(md.read_text())
    words, links, lines = 0, 0, 0
    proof = OUT / (key + '-filled.pdf')
    with pdf.open(source) as document:
        assert len(document) == material['pageCount'] == len(material['pages']) == pages
        assert document.get_toc() == [[1, p['title'], i] for i, p in enumerate(material['pages'], 1)]
        assert sum(w.field_type == pdf.PDF_WIDGET_TYPE_CHECKBOX for p in document for w in p.widgets()) == checks
        for p, spec in zip(document, material['pages']):
            fonts = {font[3].split('+')[-1]: font[0] for font in p.get_fonts()}
            for name in ('Aubrey-Regular', 'Syne-Regular', 'UnicaOne-Regular'):
                assert document.extract_font(fonts[name])[-1], ('Missing embedded type', name)
            if p.number == 0 and key == 'build-with-neris':
                portraits = [image for image in p.get_image_info() if image['width'] == image['height'] == 480]
                assert len(portraits) == 3 and all(pdf.Rect(i['bbox']).width == 64 for i in portraits)
            assert abs(p.rect.width - 595.28) < .1 and abs(p.rect.height - 841.89) < .1
            assert all(p.rect.contains(link['from']) for link in p.get_links())
            assert [link['uri'] for link in p.get_links()] == [LICENSE, *(item['url'] for item in spec['links'])]
            links += len(p.get_links())
            for word in p.get_text('words'):
                assert word[0] > 35 and word[2] < p.rect.width-35 and word[1] > 20 and word[3] < p.rect.height-16, word
                words += 1
            lines += check_copy(p, spec, markdown)
        assert exercise(document, source.parent.parent / source.name, proof) == fields + checks == material['fieldCount']
    preview = ROOT / 'public/press/previews' / REVISION / (key + '.jpg')
    preview.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['pdftoppm', '-f', '1', '-singlefile', '-jpeg', '-jpegopt', 'quality=92',
                    '-scale-to', '1200', str(source), str(preview.with_suffix(''))], check=True)
    with Image.open(preview) as image:
        assert image.size == (849, 1200)
        image.verify()
    return dict(id=slug, pages=pages, textFields=fields, checkboxes=checks, links=links,
                copyUnitsChecked=lines, wordsChecked=words,
                path=source.relative_to(ROOT).as_posix(), bytes=source.stat().st_size, sha256=digest(source),
                markdown=md.relative_to(ROOT).as_posix(), markdownSha256=digest(md),
                preview=preview.relative_to(ROOT).as_posix(), previewSha256=digest(preview))


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    materials = json.loads((ROOT / 'src/lib/marketing/companion-content.json').read_text())
    assert [entry['slug'] for entry in materials] == ['swordweave-' + key for key in SPECS]
    records = [verify(entry) for entry in materials]
    manifest = dict(revision=REVISION, status='local candidate', pdfs=records,
                    checks='A4, text, embedded display and reading fonts, portraits, links, bookmarks, unchanged field names, printable annotations, saved values and visible answers in disposable copies. No physical printer test.')
    (ROOT / 'docs/publications/playtest-materials-manifest.json').write_text(json.dumps(manifest, indent=2)+'\n')
    print(f"Verified {sum(d['pages'] for d in records)} pages and {sum(d['textFields']+d['checkboxes'] for d in records)} fields.")
