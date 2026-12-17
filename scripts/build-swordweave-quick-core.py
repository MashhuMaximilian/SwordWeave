"""Build the four local review PDFs from editable Markdown, without web writes.

Page/column comments group the editorial manuscript. Compact pagination flows
those groups in reading order, keeping headings with content and type fixed.
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import sys
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, Table, TableStyle
from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/publications/quick-core'
RELEASE = '--release' in sys.argv
OUT = ROOT / ('output/publications/quick-core-release' if RELEASE else 'output/publications/quick-core')
PDF = ROOT / 'output/pdf/quick-core' if RELEASE else OUT / 'pdf'
W, H = A4
M, GAP, BOTTOM = 34.5, 21, 58
CW = (W - 2 * M - GAP) / 2
INK, PAPER, TEAL, GOLD, SILVER, PANEL = [colors.HexColor(v) for v in (
    '#173331', '#f8f3e7', '#1e706a', '#876323', '#adbcb0', '#e9eadc')]

SPECS = [
    ('play', 'Play SwordWeave', '01 / PLAY', 'Play + Create for players'),
    ('run', 'Run SwordWeave', '02 / RUN', 'Play + Run + Create for DMs'),
    ('create', 'Create SwordWeave', '03 / CREATE', 'Characters, primitives and accounting'),
    ('create-and-publish', 'Create & Publish', '04 / PUBLISH', 'Compatible products and permissions'),
]

PAGE_TITLES = {
    'play': ['Describe, agree, resolve', 'Permission, timing and reactions',
             'Attack sequences and reach', 'Movement, Cost and continuing work', 'Damage, rescue and recovery'],
    'run': ['Prepare choices, make clear rulings', 'Rulings and creature foundations',
            'Bestiary roles and operation', 'Compare both sides', 'Advancement and build boundaries'],
    'create': ['Build the foundation', 'Bound your permissions', 'The primitive language',
               'From rule families to a character', 'Ownership, mirrors and review'],
    'create-and-publish': ['Make something others can use', 'Rights, credit and compatibility',
                           'Sell, share and credit your assets', 'Release checks and creator credits',
                           'Credits and source notices'],
}
PAGE_STRAPS = {
    'play': 'Shared procedures / Read with Create; DMs also use Run.',
    'run': 'Preparing and adjudicating / Use the shared rules in Play and Create.',
    'create': 'Personal construction / Use Play for resolution and Run for creatures and advancement.',
    'create-and-publish': 'Compatible products / Existing licenses and recorded policy, explained for creators.',
}


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def fonts():
    paths = {
        'Body': 'tmp/pdfs/books/Body.ttf',
        'BodyBold': 'output/publications/full-phb-v6/fonts/semibold.ttf',
        'BodyItalic': 'output/publications/full-phb-v6/fonts/oblique.ttf',
        'Heading': 'tmp/pdfs/books/Bold.ttf',
        'Display': 'tmp/pdfs/books/Display.ttf',
        'Number': 'output/publications/equation-lettering/fonts/syne-600-lining.ttf',
    }
    for name, path in paths.items():
        local = ROOT / 'tmp/pdfs/quick-core/fonts' / Path(path).name
        if not (ROOT / path).is_file() and local.is_file():
            path = paths[name] = str(local.relative_to(ROOT))
        pdfmetrics.registerFont(TTFont(name, str(ROOT / path)))
    pdfmetrics.registerFontFamily('Body', normal='Body', bold='BodyBold', italic='BodyItalic', boldItalic='BodyBold')
    return [dict(name=n, path=p, sha256=sha(ROOT / p)) for n, p in paths.items()]


STYLES = {
    'body': ParagraphStyle('body', fontName='Body', fontSize=11.6, leading=14.8, textColor=INK,
                           spaceAfter=7, splitLongWords=False, allowWidows=0, allowOrphans=0),
    'heading': ParagraphStyle('heading', fontName='Heading', fontSize=12.2, leading=15.3,
                              textColor=TEAL, spaceBefore=8, spaceAfter=6, splitLongWords=False),
    'cell': ParagraphStyle('cell', fontName='Body', fontSize=10.9, leading=13.5,
                           textColor=INK, splitLongWords=False),
    'headcell': ParagraphStyle('headcell', fontName='Heading', fontSize=8.2, leading=10.7,
                               textColor=TEAL, splitLongWords=False),
    'numeric': ParagraphStyle('numeric', fontName='Number', fontSize=9.1, leading=13.5,
                              textColor=INK, alignment=1),
    'quote': ParagraphStyle('quote', fontName='Body', fontSize=11.4, leading=14.7,
                            textColor=INK, splitLongWords=False),
    'title': ParagraphStyle('title', fontName='Heading', fontSize=23, leading=27.5,
                            textColor=GOLD, splitLongWords=False),
    'strap': ParagraphStyle('strap', fontName='Body', fontSize=11.6, leading=14.4,
                            textColor=INK, splitLongWords=False),
}


def rich(text):
    text = html.escape(text)
    text = re.sub(r'\[([^\]]+)\]\((https?://[^\s)]+)\)',
                  lambda m: f'<link href="{m[2]}" color="#1e706a">{m[1]}</link>', text)
    text = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', text)
    return text


def plain(text):
    return re.sub(r'\[([^\]]+)\]\(([^)]+)\)', r'\1', text).replace('**', '')


def parse_blocks(text):
    blocks, lines, i = [], text.strip().splitlines(), 0
    while i < len(lines):
        line = lines[i].strip()
        if not line or line.startswith('# '):
            i += 1
            continue
        if line.startswith('## '):
            blocks.append(dict(kind='heading', text=line[3:]))
            i += 1
        elif line.startswith('|'):
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                row = [v.strip() for v in lines[i].strip().strip('|').split('|')]
                if not all(re.fullmatch(r':?-+:?', v) for v in row):
                    rows.append(row)
                i += 1
            if any(len(r) != len(rows[0]) for r in rows):
                raise ValueError('Inconsistent table columns')
            blocks.append(dict(kind='table', rows=rows))
        elif line.startswith('> '):
            blocks.append(dict(kind='quote', text=line[2:]))
            i += 1
        elif re.match(r'^\d+\. ', line):
            number, text = line.split('. ', 1)
            blocks.append(dict(kind='step', text=text, number=number))
            i += 1
        else:
            paragraph = [line]
            i += 1
            while i < len(lines) and lines[i].strip() and not lines[i].startswith(('## ', '|', '> ')) and not re.match(r'^\d+\. ', lines[i]):
                paragraph.append(lines[i].strip())
                i += 1
            blocks.append(dict(kind='body', text=' '.join(paragraph)))
    return blocks


def parse(path):
    text = path.read_text()
    matches = list(re.finditer(r'<!-- page: (.*?) \| (.*?) -->', text))
    pages = []
    for i, m in enumerate(matches):
        section = text[m.end():matches[i + 1].start() if i + 1 < len(matches) else len(text)]
        columns = section.split('<!-- column -->')
        if len(columns) != 2:
            raise ValueError(f'{path}: page {i + 1} requires two editorial columns')
        pages.append(dict(title=m[1], strap=m[2], columns=[parse_blocks(t) for t in columns]))
    return pages


def block_height(block, first=False):
    _, h, before, after = measure(block)
    return h + (0 if first else before) + after + (14 if block['kind'] == 'quote' else 0)


def paginate(slug, source_pages):
    blocks = [b for p in source_pages for col in p['columns'] for b in col]
    context = ''
    for b in blocks:
        if b['kind'] == 'heading':
            context = b['text']
        b['context'] = context
    pages, at = [], 0
    while at < len(blocks):
        if len(pages) >= len(PAGE_TITLES[slug]):
            raise ValueError(f'{slug} exceeds its readable page allowance')
        page = dict(title=PAGE_TITLES[slug][len(pages)], strap=PAGE_STRAPS[slug], columns=[[], []])
        capacity = page_top(page) - BOTTOM
        for col in page['columns']:
            used = 0
            while at < len(blocks):
                block = blocks[at]
                if slug == 'run' and block.get('text') in {'Canal Watcher / complete example', 'Prepare an encounter', 'Reward and advance by agreement'} and (col or page['columns'][0]):
                    break
                need = block_height(block, not col)
                reserve = block_height(blocks[at + 1]) if block['kind'] == 'heading' and at + 1 < len(blocks) else 0
                if used + need + reserve > capacity:
                    if not col:
                        raise ValueError(f'Unbreakable object too tall: {block}')
                    break
                col.append(block)
                used += need
                at += 1
        pages.append(page)
    # Balance the final page at a paragraph/table boundary. Keep a heading
    # with its following block and preserve the manuscript's reading order.
    page = pages[-1]
    last = [b for col in page['columns'] for b in col]
    choices = []
    for split in range(1, len(last)):
        if last[split - 1]['kind'] == 'heading':
            continue
        cols = [last[:split], last[split:]]
        heights = [sum(block_height(b, i == 0) for i, b in enumerate(col)) for col in cols]
        if max(heights) <= page_top(page) - BOTTOM:
            choices.append((abs(heights[0] - heights[1]), cols))
    if choices:
        page['columns'] = min(choices, key=lambda x: x[0])[1]
    return pages


def widths(rows):
    headers = [plain(v) for v in rows[0]]
    known = {
        ('Actual uncertainty', 'Procedure'): [0.45, 0.55],
        ('Phase', 'What happens'): [0.25, 0.75],
        ('Range permission', 'Default reach'): [0.31, 0.69],
        ('Baseline', 'Calculation'): [0.51, 0.49],
        ('Acquired rule', 'BU'): [0.83, 0.17],
        ('Proposed acquisition', 'Suggested BU'): [0.78, 0.22],
        ('Positive acquisition', 'BU'): [0.86, 0.14],
        ('Tier / BU', 'Bound access meaning'): [0.21, 0.79],
        ('Range', 'Bound reach', 'BU'): [0.23, 0.65, 0.12],
        ('Attribute', 'Practices'): [0.26, 0.74],
        ('Size', 'Walk', 'Base capacity', 'Item Load'): [0.30, 0.22, 0.25, 0.23],
        ('Material', 'What to check'): [0.37, 0.63],
    }
    if tuple(headers) in known:
        return [CW * n for n in known[tuple(headers)]]
    if len(headers) == 7:
        return [CW * 0.31] + [CW * 0.115] * 6
    return [CW / len(headers)] * len(headers)


def table_for(rows):
    ws = widths(rows)
    data = []
    for i, row in enumerate(rows):
        cells = []
        for cell in row:
            style = STYLES['headcell'] if i == 0 else STYLES['numeric'] if re.fullmatch(r'[\d,./ +\-]+', cell) else STYLES['cell']
            cells.append(Paragraph(rich(cell), style))
        data.append(cells)
    t = Table(data, colWidths=ws, hAlign='LEFT')
    commands = [
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 6), ('RIGHTPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
        ('BACKGROUND', (0, 0), (-1, 0), PANEL),
        ('LINEABOVE', (0, 0), (-1, 0), 0.8, GOLD),
        ('LINEBELOW', (0, 0), (-1, 0), 0.8, GOLD),
    ]
    for r in range(1, len(data)):
        commands.append(('LINEBELOW', (0, r), (-1, r), 0.35, SILVER))
    t.setStyle(TableStyle(commands))
    return t, ws


def measure(block):
    kind = block['kind']
    if kind == 'table':
        flow, _ = table_for(block['rows'])
        return flow, flow.wrap(CW, 10000)[1], 4, 9
    style = STYLES['heading' if kind == 'heading' else 'quote' if kind == 'quote' else 'body']
    inset = 10 if kind == 'quote' else 16 if kind == 'step' else 0
    flow = Paragraph(rich(block['text']), style)
    return flow, flow.wrap(CW - 2 * inset if kind == 'quote' else CW - inset, 10000)[1], (8 if kind == 'heading' else 5 if kind == 'quote' else 0), (6 if kind == 'heading' else 10 if kind == 'quote' else 6)


def page_top(page):
    title = Paragraph(rich(page['title']), STYLES['title'])
    th = title.wrap(W - 2 * M, 200)[1]
    strap = Paragraph(rich(page['strap']), STYLES['strap'])
    sh = strap.wrap(W - 2 * M, 100)[1]
    return H - 76 - th - 9 - sh - 18


def profile(pages):
    out = []
    for i, page in enumerate(pages):
        top = page_top(page)
        for col, blocks in enumerate(page['columns']):
            heights = []
            for j, block in enumerate(blocks):
                _, height, before, after = measure(block)
                if j == 0:
                    before = 0
                heights.append(height + before + after + (14 if block['kind'] == 'quote' else 0))
            need = sum(heights)
            out.append(dict(page=i + 1, column=col + 1, used=round(need, 1), available=round(top - BOTTOM, 1),
                            excess=round(max(0, need - (top - BOTTOM)), 1)))
    return out


def ornaments(c, y):
    c.saveState()
    c.setStrokeColor(GOLD)
    c.setLineWidth(0.45)
    c.line(M, y, W - M, y)
    for x in [M, W - M]:
        p = c.beginPath()
        p.moveTo(x, y + 2.5)
        p.lineTo(x + 2.5, y)
        p.lineTo(x, y - 2.5)
        p.lineTo(x - 2.5, y)
        p.close()
        c.drawPath(p, fill=0, stroke=1)
    c.restoreState()


def header(c, spec, page, n, count):
    slug, title, role, usage = spec
    c.setFillColor(PAPER)
    c.rect(0, 0, W, H, fill=1, stroke=0)
    c.setFillColor(INK)
    t = c.beginText(M, H - 35)
    t.setFont('Heading', 9)
    t.setCharSpace(2.0)
    t.textOut('SWORDWEAVE')
    # PDF character spacing persists beyond BT/ET. Reset it before ordinary
    # measured paragraphs, tables and the right-aligned masthead are drawn.
    t.setCharSpace(0)
    c.drawText(t)
    c.setFont('Display', 10.5)
    c.drawRightString(W - M, H - 35, f'{role} / ' + ('v0.1 ALPHA' if RELEASE else 'LOCAL REVIEW'))
    ornaments(c, H - 50)
    p = Paragraph(rich(page['title']), STYLES['title'])
    _, h = p.wrap(W - 2 * M, 200)
    p.drawOn(c, M, H - 76 - h)
    sub = Paragraph(rich(page['strap']), STYLES['strap'])
    _, sh = sub.wrap(W - 2 * M, 100)
    sub.drawOn(c, M, H - 76 - h - 9 - sh)
    ornaments(c, 43)
    c.setFont('Heading', 7.4)
    c.setFillColor(INK)
    c.drawString(M, 29, f'{title.upper()} / v0.1 ALPHA / 16 DEC 2026')
    c.drawRightString(W - M, 29, f'{n} / {count}')
    c.setFont('Body', 8.3)
    c.drawString(M, 16, 'Marius Ion / CC BY 4.0 text + instructional graphics / AI acknowledgement: Create & Publish')
    c.linkURL('https://creativecommons.org/licenses/by/4.0/', (M, 12, W - M, 23), relative=0)


def draw_document(spec, pages):
    slug, title, _, usage = spec
    path = PDF / (f'{slug}.pdf' if RELEASE else f'{slug}-review.pdf')
    c = canvas.Canvas(str(path), pagesize=A4, pageCompression=1, invariant=1)
    c.setTitle(f'SwordWeave / {title} / v0.1 alpha' + ('' if RELEASE else ' / local review'))
    c.setAuthor('Marius Ion')
    c.setSubject(f'{usage}. Compact core packet; ' + ('edition' if RELEASE else 'editable local review') + ', 16 December 2026.')
    boxes, tables = [], []
    for n, page in enumerate(pages, 1):
        c.bookmarkPage(f'p{n}')
        c.addOutlineEntry(page['title'], f'p{n}', level=0)
        header(c, spec, page, n, len(pages))
        for col, blocks in enumerate(page['columns']):
            x = M + col * (CW + GAP)
            y = page_top(page)
            if blocks and blocks[0]['kind'] != 'heading':
                c.setFillColor(TEAL)
                c.setFont('Heading', 6.9)
                c.drawString(x, y + 5, 'CONTINUED / ' + blocks[0]['context'].upper())
            for j, block in enumerate(blocks):
                flow, height, before, after = measure(block)
                if j == 0:
                    before = 0
                y -= before
                inset = 0
                if block['kind'] == 'quote':
                    c.setFillColor(PANEL)
                    c.rect(x, y - height - 14, CW, height + 14, fill=1, stroke=0)
                    c.setStrokeColor(GOLD)
                    c.setLineWidth(1)
                    c.line(x, y, x, y - height - 14)
                    y -= 7
                    inset = 10
                elif block['kind'] == 'step':
                    c.setFillColor(GOLD)
                    c.setFont('Heading', 8.9)
                    c.drawString(x, y - 11.6, block['number'] + '.')
                    inset = 16
                flow.drawOn(c, x + inset, y - height)
                box = dict(page=n, column=col + 1, kind=block['kind'],
                           x=round(x, 2), y0=round(y - height, 2), y1=round(y, 2), width=round(CW, 2),
                           text=block.get('text'), rows=block.get('rows'))
                boxes.append(box)
                if block['kind'] == 'table':
                    _, ws = table_for(block['rows'])
                    cell_top = y
                    for ri, rh in enumerate(flow._rowHeights):
                        cell_x = x
                        for ci, ww in enumerate(ws):
                            tables.append(dict(page=n, row=ri, column=ci, text=block['rows'][ri][ci],
                                               x0=round(cell_x + 6, 2), x1=round(cell_x + ww - 6, 2),
                                               y0=round(cell_top - rh + 5, 2), y1=round(cell_top - 5, 2)))
                            cell_x += ww
                        cell_top -= rh
                y -= height + after
                if block['kind'] == 'quote':
                    y -= 7
        c.showPage()
    c.save()
    writer = PdfWriter()
    writer.clone_document_from_reader(PdfReader(path))
    for notice in sorted((SOURCE / 'font-notices').glob('*.txt')):
        writer.add_attachment(notice.name, notice.read_bytes())
    with path.open('wb') as stream:
        writer.write(stream)
    return dict(pdf=str(path), sha256=sha(path), bytes=path.stat().st_size, pages=len(pages),
                source=str(SOURCE / (slug + '.md')), source_sha256=sha(SOURCE / (slug + '.md')),
                boxes=boxes, cells=tables)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    PDF.mkdir(parents=True, exist_ok=True)
    font_data = fonts()
    all_pages = [(spec, paginate(spec[0], parse(SOURCE / (spec[0] + '.md')))) for spec in SPECS]
    profiles = {spec[0]: profile(pages) for spec, pages in all_pages}
    (OUT / 'layout-profile.json').write_text(json.dumps(profiles, indent=2))
    bad = {k: [p for p in v if p['excess']] for k, v in profiles.items() if any(p['excess'] for p in v)}
    if bad:
        raise SystemExit(json.dumps(dict(overfull_columns=bad), indent=2))
    docs = [draw_document(spec, pages) for spec, pages in all_pages]
    manifest = dict(edition='v0.1 alpha', date='2026-12-16', status='release candidate' if RELEASE else 'local review; not published',
                    trim_pt=[W, H], palette='approved warm ivory / teal / antique gold',
                    body_pt=11.6, body_leading=14.8, table_body_pt=10.9, fonts=font_data,
                    illustrations='none; native vectors and tables only', documents=docs,
                    source_rules=['docs/implementation/playtest-update-plan.md',
                                  'docs/publications/manuscripts/system-reference-document.md',
                                  'docs/publications/expanded/srd-reference.md',
                                  'docs/publications/creator-rulings-2026-10-10.md',
                                  'docs/publications/book-rights-policy.md', 'LICENSE'])
    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2))
    print(json.dumps([dict(pdf=d['pdf'], pages=d['pages'], bytes=d['bytes']) for d in docs], indent=2))


if __name__ == '__main__':
    main()
