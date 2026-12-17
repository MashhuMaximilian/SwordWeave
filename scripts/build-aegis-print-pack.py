#!/usr/bin/env python3
"""Build a public Aegis print pack from the current, reviewed native renderer.

No application, database or source character is changed. Supply public-only
Tarn/Orren snapshots produced by loadCharacterPdfSnapshot(id, null).
"""
import argparse
from datetime import date
import hashlib
import json
from pathlib import Path
import sys
import zipfile


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


FOLIO_EDITION = date(2026, 12, 17)
PUBLIC_INPUTS = {
    'tarn': 'daea217a0dc9eebdf9a31fe94b427026a1c59654979232f4ede98954200bc952',
    'orren': '7e3009e44769c35cd57f89bcec5ff58b5146633935091aafce99340715a3060e',
}


def pack_member(archive, path, name):
    """Keep local file times, permissions and OS metadata out of the public ZIP."""
    info = zipfile.ZipInfo(name, FOLIO_EDITION.timetuple()[:6])
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)


def public_input(key, path):
    # Identify the reviewed public file, not just a character id. An owner
    # export of the same character can include private resources and notes.
    raw = Path(path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != PUBLIC_INPUTS[key]:
        raise ValueError(f'Expected the approved public {key} snapshot for this edition')
    source = json.loads(raw)
    if source.get('viewerPermission') != 'VIEWER' or source.get('notes') or source.get('dmNotes'):
        raise ValueError('Personal character data is not a publication input')
    return source


def prepare_example(key, source):
    """Apply teaching notes to the two public print copies only.

    Check the source IDs and numbers before referring to their pins in prose.
    No saved character, ownership, price, rule or live catalogue row changes.
    """
    from character_pdf.renderer import supporting_records, primitive_records
    from copy import deepcopy
    card = deepcopy(source)
    parts = supporting_records(card, primitive_records(card))
    refs = {r['ref']: r for group in ('capabilities', 'effects', 'full_rules') for r in parts[group]}
    if key == 'tarn':
        assert card['id'] == 'aae2fea8-e17b-4887-afbe-a59bea94ad97'
        assert (card['pdfDerived']['pb'], card['pdfDerived']['attributes']['physical']) == (2, 5)
        assert [int(refs[k]['source_id']) for k in ('P04', 'P07', 'P08', 'I01.P02', 'I01.P03')] == [389,65,23345,19,32]
        assert refs['I01.P04']['name'] == 'Prepared Two-Action Sequence'
        assert 'Add +1d6' in refs['P04']['body'] and 'Max 6 units' in refs['P04']['body']
        assert card['itemLinks'][0]['equipped']
        for k in ('narrativeRule', 'verboseDescription'):
            rule = card['primitiveLinks'][6]['primitive']
            if rule.get(k):
                rule[k] = rule[k].split(' This currently overlaps Attack Bonus Increment')[0]
        card['attacks'] = {'summary':'2d4 per eligible hit with I01', 'lines':[
            'Tarn uses Driving Blow (C02, P08) against one guard at Touch (I01.P03). Roll d20 + 8 against DC. '
            'The bonus is Physical 5 + PB 2 + P07 while active (+1). On a hit, the equipped I01 supplies d4 (I01.P02). Roll 2d4 before defenses.',
            'P04 is a separate legacy +1d6 modifier with a six-unit limit per baseline capability. It does not replace the d4. '
            'If the table confirms it applies here, add it once for 2d4 + 1d6. Confirm what a unit means before stacking it.',
            'Third Beat (C03, E01, I01.P04) · for this example declare two successive Driving Blow hits against the same guard. '
            'A failed qualifying attack breaks the sequence. Spend the completed record once on another ordinary Driving Blow on your next available intent, then clear it. No extra action or damage.',
        ]}
    else:
        assert key == 'orren' and card['id'] == '1da4e351-da76-4822-bf1f-632d2e657145'
        assert card['pdfDerived']['pb'] == 5 and card['pdfDerived']['saves']['physical'] == 13
        assert 'I01.P01' in refs['C08']['body'] and 'I01.P02' in refs['E13']['body']
        assert [int(refs[k]['source_id']) for k in ('I01.P01', 'I01.P02', 'P21')] == [23219,23347,23387]
        assert card['itemLinks'][0]['item']['buCost'] == 14 and '6 BU' in refs['I01.P01']['body']
        card['attacks'] = {'summary':'PB 5 / confirm die access', 'lines':[
            'Check P02 and the staff’s separate item rule before treating either modifier as a die grant. '
            'With eligible d8 access an ordinary hit would deal 5d8 before separate modifiers.',
            'Doorway Brace (C08) needs the named stance (E13, I01.P02). With I01.P01 active the printed +13 Physical save becomes +15. '
            'Leaving the stance ends this benefit. A separate +2 to DC uses P21 (E05) and never increases that save.',
            'The shield’s 14 Item BU include the save (6), the braced position (4) and the held-passage DC rule (4). Count the shield once.',
        ]}
    return card


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--renderer-root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--snapshots', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--review', type=Path, required=True)
    parser.add_argument('--color', action='store_true', help='Gold/teal Aegis edition')
    parser.add_argument('--zip-filename', default='swordweave-aegis-character-sheets-v0.1-alpha.zip')
    parser.add_argument('--release-date', default='2026-12-16')
    parser.add_argument('--source-generator-commit', default='uncommitted')
    args = parser.parse_args()
    args.renderer_root = args.renderer_root.resolve()
    edition = 'Gold / teal color' if args.color else 'Monochrome'
    sys.path.insert(0, str(args.renderer_root / 'scripts'))
    from character_pdf.renderer import MODULES, render, ASSETS, FONT_NOTICES
    from aegis_blank import BlankFolio
    from pypdf import PdfReader, PdfWriter

    args.output.mkdir(parents=True, exist_ok=True)
    args.review.mkdir(parents=True, exist_ok=True)
    files = []

    def save_result(result, ident, label, group):
        if group.startswith('blank-'):
            # A blank template has no character sources. Runtime's empty
            # snapshot helper still creates identity/budget placeholders;
            # those are not authored rules rendered by this template.
            result['source_records'] = {}
        path = Path(result['path'])
        writer = PdfWriter()
        writer.clone_document_from_reader(PdfReader(path))
        writer.add_metadata({'/Title': f'SwordWeave / Aegis / {edition} / {label} / v0.1 alpha',
                             '/Author': 'Marius Ion (Mashu)',
                             '/Subject': 'Printable character-sheet '+('example' if group == 'example' else 'blank template'),
                             '/Creator': 'SwordWeave'})
        writer.add_attachment('SwordWeave-print-pack-notices.txt', (
            'SwordWeave / Aegis / v0.1 alpha\nCreated by Marius Ion (Mashu).\n'
            'Keep a copy, print for your table and share these complete free sheets with friends.\n'
            'Printable pencil-and-paper PDF; no interactive form fields.\n'
            'Original game text: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/\n'
            'Artwork, branding, fonts and icons retain their separate notices.\n'
            f'AI-generated illustrations: OpenAI image tools under Marius Ion\'s direction; {"source color preserved" if args.color else "rendered in grayscale"}.\n'
            'Font notices and any used image/icon credits are attached to this PDF.\n'
            'This does not grant a standalone artwork or trademark license.\n'
            'https://www.swordweave.quest/books#character-sheets\n'
            'https://www.swordweave.quest/contact\n').encode())
        with path.open('wb') as stream:
            writer.write(stream)
        result['sha256'] = sha(path)
        manifest = args.review / (ident+'.json')
        manifest.write_text(json.dumps(result, indent=2)+'\n')
        contents = []
        for role in result['roles']:
            section = role.get('chapter') or role['role']
            if section in ('blank workbench', 'workbench / compositions', 'workbench / acquisitions'):
                section = 'Working surface and acquisitions'
            entry = {'page': role['page'], 'section': section}
            if not contents or contents[-1] != entry:
                contents.append(entry)
        files.append({'id': ident, 'label': label, 'group': group,
            'filename': Path(result['path']).name, 'pages': result['pages'],
            'bytes': Path(result['path']).stat().st_size, 'sha256': result['sha256'],
            'modules': result['options']['modules'],
            'contents': contents,
            'manifest': str(manifest)})

    for orientation in ('portrait', 'landscape'):
        for density in ('normal', 'compact'):
            ident = f'aegis-blank-{orientation}-'+('dense' if density == 'compact' else 'normal')
            options = {'style': 'aegis', 'orientation': orientation, 'density': density, 'workbench': False, 'color': args.color}
            result = BlankFolio(options, args.output/(ident+'.pdf')).generate()
            save_result(result, ident, f'{orientation.title()} - '+('Dense' if density == 'compact' else 'Normal'), 'blank-front')
    # Keep the four fronts together in both packs and in slots 11–14 on itch.
    for orientation in ('portrait', 'landscape'):
        ident = f'aegis-blank-supporting-{orientation}'
        options = {'style': 'aegis', 'orientation': orientation, 'density': 'normal', 'workbench': False, 'color': args.color}
        result = BlankFolio(options, args.output/(ident+'.pdf'), supporting=True).generate()
        save_result(result, ident, f'Blank supporting pages - {orientation}', 'blank-support')

    examples = {}
    for key, orientation, density in [('tarn', 'portrait', 'normal'), ('orren', 'landscape', 'compact')]:
        source = public_input(key, args.snapshots/(key+'-public-snapshot.json'))
        assert not source['buBalance']['overBudget']
        assert source['level'] == (1 if key == 'tarn' else 16)
        source = prepare_example(key, source)
        examples[key] = source
        ident = 'aegis-example-'+key
        result = render({'character': source, 'options': {'style': 'aegis', 'orientation': orientation,
                        'density': density, 'modules': list(MODULES[:9]), 'color': args.color}}, args.output/(ident+'.pdf'))
        save_result(result, ident, source['name']+f" - level {source['level']} example", 'example')

    supporting = [r for r in files if r['group'] == 'blank-support']
    pages = []
    for doc in supporting:
        index = {}
        for entry in doc['contents']:
            index.setdefault(entry['page'], entry['section'])
        pages.append([(n, title) for n, title in index.items()])
    if pages[0] != pages[1]:
        raise ValueError('The matching portrait and landscape supporting page guides disagree.')
    support_guide = '\n'.join(f'{n:>2}   {title}' for n, title in pages[0])
    readme = f'''SwordWeave - Aegis character-sheet print pack
v0.1 alpha / {args.release_date} / playtest revision / 17 December 2026 folio
{edition} edition

The standard individual downloads and complete pack use the gold/teal color
edition. The separate monochrome ZIP provides the same sheets for economical
printing. Other styles and personalized sheets are in the website generator.

START HERE
Choose one blank front from portrait normal, portrait dense, landscape normal,
or landscape dense. Then print only the matching supporting leaves you need.
Each supporting PDF contains one copy of each sheet below. Print the pages
you need in the matching orientation. Use portrait for a binder or fold the
landscape pages into facing panels.

{support_guide}

Choose a filled example for another way to learn. Page 2 links to the
character's sections. In the verb reminders, highlighted tiers have a
purchase reference. The other tiers are reminders only. A condition can be
explicitly unrestricted or left unrecorded. Ask the table when uncertain.
Repeat a supporting leaf when needed. Continue numbering new entries from
the last P/C/E/I reference. Reuse that number for the same source. Record
BU, quantity and source or version alongside the actual rule.

RULER AND ROLLS
* Touch covers self, contact or ordinary melee reach as applicable. Close
costs 2 BU and reaches about 10 ft. Near 30 ft, Far 60 ft, Very Far 120 ft.
Extreme continues beyond 120 ft to roughly three miles. Use your setting's
units consistently for movement and areas.
An ordinary damaging hit rolls current PB in dice of the eligible size
without extra Strain. Agree attack count, per-hit output and Cost before
rolling. Check each attack separately. Numeric CV comparison is optional.
When order matters, declare in Council and use Fast (0-1), Measured (2-3),
then Heavy (4+). Check what must happen first. Record ongoing effects,
their actual restrictions and how they end.

PRINTING
A4 portrait fronts are one page. A4 landscape fronts have two separately
composed halves, with two primitive columns in BOTH normal and dense formats.
Dense fits more rules into the same spread. Choose by legibility and content.
Print landscape at 100% / actual size and fold through the protected 16 pt
centre clearance. Matching landscape supporting pages also fold centrally.
Review your printer preview before printing: scaling to Fit changes the size.
These are printable pencil-and-paper sheets, NOT interactive fillable PDFs.
All numerical values and ownership choices on the blank sheets are empty.

EXAMPLES
Tarn Emberpost is a level-one public demonstration character: portrait normal,
{examples['tarn']['buBalance']['progressionSpent']} of {examples['tarn']['buBalance']['progressionPool']} Character BU, separate Item BU. Orren Vaultwright is a level-sixteen
public demonstration in landscape dense, {examples['orren']['buBalance']['progressionSpent']} of {examples['orren']['buBalance']['progressionPool']} Character BU. Their full
owned rules and continuation references are included, rather than only a
front-page summary. Current tracking fields remain available for pencil.
Teaching notes clarify the pinned public examples. The underlying sheets stay unchanged.

The supplied sheets passed digital layout, font, content and fold-gutter checks.
A physical print, pencil and fold proof remains pending. This alpha may change.

WEBSITE AND RULES
https://www.swordweave.quest/books#character-sheets
https://www.swordweave.quest/rules
https://www.swordweave.quest/character
https://www.swordweave.quest/characters/aae2fea8-e17b-4887-afbe-a59bea94ad97?view=public
https://www.swordweave.quest/characters/1da4e351-da76-4822-bf1f-632d2e657145?view=public

Created by Marius Ion (Mashu). Keep a copy, print it for your table and share
these complete, free sheets with friends. Support is optional:
https://buymeacoffee.com/mashhul

Designated original game text uses CC BY 4.0; software uses MIT. Artwork,
branding, fonts and icons retain their separate notices. These print files
do not grant a standalone artwork or trademark license. See CREDITS.txt,
the font notices and any image/icon notices attached to the example PDFs.

CONTENTS / {edition}
'''+''.join(f"{file['filename']} - {file['pages']} page(s), {file['bytes']:,} bytes\n" for file in files)
    (args.output/'READ-ME.txt').write_text(readme)
    (args.output/'CREDITS.txt').write_text(f'''SwordWeave / Aegis print pack / {edition}
Created by Marius Ion (Mashu).
AI-generated frame, character and heritage illustrations were created with
OpenAI image-generation tools under Marius Ion's direction. Original Aegis
frames retain their native transparency. {"The renderer applies the approved simulated gold/teal/silver palette and preserves source illustration color." if args.color else "Print rendering converts artwork to grayscale."}
No new artwork was generated for this pack. Metallic appearance is simulated
with process color, not foil or metallic ink.

Aubrey, Syne, Unica One, Oxanium and Tinos have embedded OFL notices.
Tinos by Steve Matteson and the Tinos Project authors supplies the serif
headings and italics. https://github.com/googlefonts/tinos
Game-icons.net artwork retains its source authors and CC BY 3.0 notices;
the exact used image/icon credits are attached to each example PDF.

Original rules/explanatory game text: CC BY 4.0.
https://creativecommons.org/licenses/by/4.0/
Software: https://github.com/MashhuMaximilian/SwordWeave/blob/main/LICENSE
For asset reuse not covered by the existing notices:
https://www.swordweave.quest/contact
''')
    archive = args.output/args.zip_filename
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for file in files:
            folder = '01-blank-fronts' if file['group'] == 'blank-front' else '02-supporting-pages' if file['group'] == 'blank-support' else '03-filled-examples'
            pack_member(z, args.output/file['filename'], folder+'/'+file['filename'])
        for name in ('READ-ME.txt', 'CREDITS.txt'):
            pack_member(z, args.output/name, name)
        for name in (*FONT_NOTICES, 'Tinos'):
            pack_member(z, ASSETS/'fonts'/(name+'-OFL.txt'), 'font-notices/'+name+'-OFL.txt')
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        assert len([n for n in z.namelist() if n.endswith('.pdf')]) == 8
        for file in files:
            member = next(n for n in z.namelist() if n.endswith('/'+file['filename']))
            assert hashlib.sha256(z.read(member)).hexdigest() == file['sha256']
    scripts = args.renderer_root/'scripts'
    inputs = [Path(__file__).resolve(), scripts/'aegis_blank.py',
              *(scripts/f'build-character-sheet-v{n}.py' for n in range(6, 12)),
              *(p for p in sorted((scripts/'character_pdf').glob('*.py')) if not p.name.startswith('test_')),
              *sorted((ASSETS/'fonts').iterdir()), *sorted((ASSETS/'styles/aegis').glob('*.png'))]
    manifest = {'release': 'v0.1-alpha', 'updated': args.release_date, 'folioEdition': FOLIO_EDITION.isoformat(),
        'sourceGeneratorCommit': args.source_generator_commit, 'style': 'Aegis',
        'color': args.color, 'edition': edition, 'printable': True, 'fillable': False, 'physicalProof': 'pending', 'files': files,
        'zip': {'filename': archive.name, 'bytes': archive.stat().st_size, 'sha256': sha(archive)},
        'renderer': {str(p.relative_to(args.renderer_root.resolve())): sha(p) for p in inputs},
        'source_snapshots': {key: sha(args.snapshots/(key+'-public-snapshot.json')) for key in examples}}
    (args.review/'manifest.json').write_text(json.dumps(manifest, indent=2)+'\n')
    print(json.dumps({'pdfs': len(files), 'pages': sum(f['pages'] for f in files),
                      'zip': str(archive), 'bytes': archive.stat().st_size}))


if __name__ == '__main__':
    main()
