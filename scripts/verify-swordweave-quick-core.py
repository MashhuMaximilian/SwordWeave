"""Check the closed PDFs against manuscript copy, actual glyphs and cell bounds."""
from pathlib import Path
import hashlib
import math
import importlib.util
import json
import re
import sys
import unicodedata

import pdfplumber
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ('output/publications/quick-core-release' if '--release' in sys.argv else 'output/publications/quick-core')
spec = importlib.util.spec_from_file_location('quick_core', ROOT / 'scripts/build-swordweave-quick-core.py')
model = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model)
model.fonts()


def normalized(text):
    return re.sub(r'[^\w]', '', unicodedata.normalize('NFKC', text).lower())


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write_release_candidate(manifest, results):
    """Pin only the verified local outputs, leaving the October release intact."""
    version = 'v0.1-alpha/playtest-' + manifest['date'] + '/quick-core'
    pdfs = []
    for doc in manifest['documents']:
        pdf, source = Path(doc['pdf']), Path(doc['source'])
        assert pdf == ROOT / 'output/pdf/quick-core' / (source.stem + '.pdf')
        key = version + '/' + pdf.name
        pdfs.append(dict(id=source.stem, filename=pdf.name, path=pdf.relative_to(ROOT).as_posix(),
                         href='/books/' + key, r2Key='documents/swordweave/' + key,
                         pages=doc['pages'], bytes=doc['bytes'], sha256=doc['sha256'],
                         source=source.relative_to(ROOT).as_posix(), sourceSha256=doc['source_sha256']))
    candidate = dict(
        edition=manifest['edition'], revisionDate=manifest['date'], status='local candidate',
        verification=dict(pages=sum(v['pages'] for v in results),
                          tableCells=sum(v['table_cells_checked'] for v in results),
                          copyBoundsFontsArithmetic='pass', approvedCreatorNote='exact'),
        pdfs=pdfs)
    (ROOT / 'docs/publications/playtest-quick-core-manifest.json').write_text(
        json.dumps(candidate, indent=2) + '\n')


def main():
    manifest = json.loads((OUT / 'manifest.json').read_text())
    rendered = json.loads((OUT / 'review/render-manifest.json').read_text())
    failures, results = [], []
    assert [Path(d['source']).stem for d in manifest['documents']] == [s[0] for s in model.SPECS]
    required = {
        'play': [
            'Core Action Multiplication (Haste Vector), 16 BU',
            'Legendary Cadence I, II or III costs 18, 32 or 45 BU', 'Multiattack, 12 BU',
            'Scaling Multiattack, 32 BU', 'The count stays two', 'Both count and damage can scale',
            'The 1d8 roll gives 6 checks', 'each hit deals 4d8', 'Four hits give 16d8',
            'Six give 24d8', 'Matching resistance would leave 8', 'Do not use these counters as spell slots',
        ],
        'run': [
            'At 150 BU the baseline d6 attack deals 4d6', 'At 250 BU it deals 5d6',
            'each hit deals 2d8 Magical Water', 'The skiff gains no extra action',
            'External BU is 259, total 386', '62 external, total 362', 'Each side has three actors',
            'ratio 362/386, about 0.94', '336 BU and two independent actors', 'difference is now +26',
        ],
        'create': ['At level 10, d6 gives 4d6', 'ordinary d8 water attack would deal 2d8 per hit'],
    }
    for d in manifest['documents']:
        path, source = Path(d['pdf']), Path(d['source'])
        slug = source.stem
        assert digest(path) == d['sha256']
        assert digest(source) == d['source_sha256']
        assert rendered[slug]['sha256'] == d['sha256']
        reader = PdfReader(path)
        full = normalized('\n'.join(p.extract_text() for p in reader.pages))
        for phrase in required.get(slug, []):
            if normalized(phrase) not in full:
                failures.append(dict(document=slug, error='missing rule or arithmetic', text=phrase))
        bookmarks = [(item.title, reader.get_destination_page_number(item)) for item in reader.outline]
        if bookmarks != [(title, i) for i, title in enumerate(model.PAGE_TITLES[slug][:d['pages']])]:
            failures.append(dict(document=slug, error='wrong bookmark or destination'))
        source_pages = model.parse(source)
        blocks = [b for p in source_pages for col in p['columns'] for b in col]
        checked = 0
        for b in blocks:
            units = [cell for row in b['rows'] for cell in row] if b['kind'] == 'table' else [b['text']]
            for text in units:
                checked += 1
                if normalized(model.plain(text)) not in full:
                    failures.append(dict(document=slug, error='missing manuscript text', text=text))
        fonts, uris, raster_count = set(), set(), 0
        for p in reader.pages:
            for font in p['/Resources'].get('/Font', {}).get_object().values():
                f = font.get_object()
                fonts.add(str(f.get('/BaseFont')))
                if f.get('/Subtype') == '/TrueType':
                    fd = f.get('/FontDescriptor', {}).get_object()
                    if '/FontFile2' not in fd or '/ToUnicode' not in f:
                        failures.append(dict(document=slug, error='unembedded font or absent Unicode map'))
            for x in p['/Resources'].get('/XObject', {}).values():
                if x.get_object().get('/Subtype') == '/Image':
                    raster_count += 1
            for a in p.get('/Annots', []):
                action = a.get_object().get('/A', {})
                if action.get('/S') == '/URI':
                    uris.add(action.get('/URI'))
        expected_uris = {'https://creativecommons.org/licenses/by/4.0/'}
        expected_uris.update(re.findall(r'\]\((https?://[^\s)]+)\)', source.read_text()))
        if uris != expected_uris:
            failures.append(dict(document=slug, error='wrong PDF link destinations', links=sorted(uris)))
        if len(reader.pages) != d['pages'] or (slug != 'create-and-publish' and len(reader.pages) > 5):
            failures.append(dict(document=slug, error='page count'))
        if set(reader.attachments) != {'aubrey-OFL.txt', 'syne-OFL.txt', 'unicaone-OFL.txt'}:
            failures.append(dict(document=slug, error='missing embedded font notices'))
        for name, contents in reader.attachments.items():
            if contents[0] != (model.SOURCE / 'font-notices' / name).read_bytes():
                failures.append(dict(document=slug, error='font-notice bytes differ'))

        cells_checked, word_count = 0, 0
        with pdfplumber.open(path) as pdf:
            for n, p in enumerate(pdf.pages, 1):
                words = p.extract_words(x_tolerance=1.5, y_tolerance=2)
                word_count += len(words)
                for word in words:
                    if word['x0'] < 29 or word['x1'] > p.width - 29 or word['top'] < 20 or word['bottom'] > p.height - 8:
                        failures.append(dict(document=slug, page=n, error='word outside page safety bounds', word=word))
                # A word spilling the column gap or outer measure reveals the
                # persisted character-spacing defect that extraction alone misses.
                for word in words:
                    cy = p.height - (word['top'] + word['bottom']) / 2
                    if 58 < cy < 700 and word['x0'] < model.M + model.CW + model.GAP / 2 < word['x1']:
                        failures.append(dict(document=slug, page=n, error='word spans column gutter', word=word))
                for cell in [v for v in d['cells'] if v['page'] == n]:
                    # pdfplumber reports top-origin boxes; all four sides are
                    # checked against the actual rendered cell content measure.
                    box = (cell['x0'] - .5, p.height - cell['y1'] - 2,
                           cell['x1'] + .5, p.height - cell['y0'] + 2)
                    observed = p.crop(box).extract_text(x_tolerance=1.2, y_tolerance=2) or ''
                    if normalized(observed) != normalized(model.plain(cell['text'])):
                        failures.append(dict(document=slug, page=n, error='cell text/bounds',
                                             expected=cell['text'], observed=observed, box=box))
                    cells_checked += 1
        results.append(dict(document=slug, sha256=d['sha256'], pages=d['pages'], bytes=d['bytes'],
                            manuscript_units_checked=checked, table_cells_checked=cells_checked,
                            words_checked=word_count, embedded_fonts=sorted(fonts),
                            raster_images=raster_count, links=sorted(uris)))

    # Independent arithmetic anchors, read from the closed files rather than
    # adopting the new renderer's output as their own expected values.
    assert 2 + (5 - 1) // 4 == 3
    assert (10 + 3) * 5 == 65
    assert 286 + 4 * 10 + 24 == 350
    assert 350 + 4 * 10 + 28 == 418
    for b, points, pb, vitality in [(25, 3, 2, 13), (50, 5, 3, 25), (75, 6, 3, 38),
                                    (100, 6, 3, 50), (150, 8, 4, 75), (250, 10, 5, 125)]:
        r = math.sqrt(b / 25)
        assert (math.ceil(3 * r), 1 + math.ceil(r), max(1, math.ceil(b / 2))) == (points, pb, vitality)

    assert 4 * 4 == 16 and 6 * 4 == 24 and math.ceil((1 + 2 + 4 + 6 + 2) / 2) == 8
    party = 127 + 34 + 75 + 50 + 100
    enemy = 2 * 150 + 12 + 50
    assert (party, enemy, enemy - party, round(enemy / party, 2)) == (386, 362, -24, 0.94)
    assert (party - 50, enemy - (party - 50)) == (336, 26)
    for slug, header in [('create', 'Range'), ('play', 'Range permission')]:
        guide = next(d for d in manifest['documents'] if Path(d['source']).stem == slug)
        ladder = next(b['rows'][1:] for b in guide['boxes'] if b['kind'] == 'table' and b['rows'][0][0] == header)
        assert [row[0] for row in ladder] == ['Touch', 'Close', 'Near', 'Far', 'Very Far', 'Extreme']
        assert ladder[1][1] == 'About 10 ft.'
        if slug == 'create':
            assert [int(row[2]) for row in ladder] == [0, 2, 4, 8, 12, 24]

    run = next(d for d in manifest['documents'] if Path(d['source']).stem == 'run')
    table = [b['rows'] for b in run['boxes'] if b['kind'] == 'table' and b['rows'][0] == ['Level', 'Total BU', 'Level', 'Total BU']][0]
    actual = {int(row[0]): int(row[1]) for row in table[1:]}
    actual.update({int(row[2]): int(row[3]) for row in table[1:]})
    expected = [25, 35, 45, 55, 69, 79, 89, 99, 117, 127, 137, 147, 169, 179, 189, 199, 225, 235, 245, 255, 286, 296]
    assert [actual[i] for i in range(1, 23)] == expected

    note_spec = importlib.util.spec_from_file_location('approved_note', ROOT / 'scripts/phb_ai_disclosure.py')
    note = importlib.util.module_from_spec(note_spec)
    note_spec.loader.exec_module(note)
    creator = next(d for d in manifest['documents'] if Path(d['source']).stem == 'create-and-publish')
    creator_text = normalized('\n'.join(p.extract_text() for p in PdfReader(creator['pdf']).pages))
    for text in note.PARAGRAPHS:
        if normalized(text) not in creator_text:
            failures.append(dict(document='create-and-publish', error='approved creator note differs'))
    report = dict(status='pass' if not failures else 'fail', documents=results, failures=failures,
                  scope='Copy, actual PDF cell bounds, fonts, links, page limits, arithmetic and approved note. Visual inspection recorded separately. No newcomer playtest claimed.')
    (OUT / 'verification.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(dict(status=report['status'], failures=failures[:15],
                          pages=sum(v['pages'] for v in results), cells=sum(v['table_cells_checked'] for v in results)), indent=2))
    if failures:
        raise SystemExit(1)
    if model.RELEASE:
        write_release_candidate(manifest, results)


if __name__ == '__main__':
    main()
