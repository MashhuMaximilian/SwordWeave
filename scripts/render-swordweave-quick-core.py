"""Render every closed review page and retain small overview/reading JPEGs."""
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ('output/publications/quick-core-release' if '--release' in sys.argv else 'output/publications/quick-core')
manifest = json.loads((OUT / 'manifest.json').read_text())
review = OUT / 'review'
review.mkdir(exist_ok=True)
poppler = shutil.which('pdftoppm')
assert poppler, 'Poppler pdftoppm is required'
records = {}
for d in manifest['documents']:
    slug = Path(d['source']).stem
    assert hashlib.sha256(Path(d['pdf']).read_bytes()).hexdigest() == d['sha256']
    folder = review / slug
    folder.mkdir(exist_ok=True)
    previous = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.glob('page-*.jpg')}
    subprocess.run([poppler, '-r', '110', '-jpeg', '-jpegopt', 'quality=93,optimize=y',
                    d['pdf'], str(folder / 'page')], check=True)
    files = [folder / f'page-{i}.jpg' for i in range(1, d['pages'] + 1)]
    assert all(p.is_file() for p in files)
    board = Image.new('RGB', (900, 660 * ((len(files) + 1) // 2)), '#d6d1c8')
    draw = ImageDraw.Draw(board)
    for i, p in enumerate(files):
        with Image.open(p) as src:
            im = src.copy()
        im.thumbnail((436, 625))
        x, y = i % 2 * 450 + (450 - im.width) // 2, i // 2 * 660 + 24
        board.paste(im, (x, y))
        draw.text((x, y - 17), f'{slug} / {i + 1}', fill='#173331')
    board.save(review / (slug + '-overview.jpg'), quality=92)
    for start in range(0, len(files), 2):
        ims = [Image.open(p).convert('RGB') for p in files[start:start + 2]]
        pair = Image.new('RGB', (sum(im.width for im in ims), max(im.height for im in ims)), '#f8f3e7')
        x = 0
        for im in ims:
            pair.paste(im, (x, 0))
            x += im.width
        pair.save(review / f'{slug}-reading-{start + 1}.jpg', quality=95)
    changed = [i + 1 for i, p in enumerate(files) if previous.get(p.name) != hashlib.sha256(p.read_bytes()).hexdigest()]
    records[slug] = dict(sha256=d['sha256'], pages=d['pages'], dpi=110, changed_pixel_pages=changed)
(review / 'render-manifest.json').write_text(json.dumps(records, indent=2))
print(json.dumps(records, indent=2))
