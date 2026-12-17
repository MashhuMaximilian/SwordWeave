"""Recover missing *opaque* dark-edition plates from the archived published PDFs.

Call with the directory containing the October dark PDFs. Original masters win
whenever present. This is a local staging step, never a download or a replacement
for the originals. The release manifest, placement and size all have to match.
"""
import argparse
import hashlib
import json
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / 'docs/publications'
DEST = ROOT / 'tmp/pdfs/books/recovered-plates'


def available_masters():
    keys = set()
    for inventory in ['expanded/art-manifest', 'print-edition/reused-art', 'print-edition/new-art']:
        for art in json.loads((DOCS / f'{inventory}.json').read_text())['assets']:
            if (ROOT / art['printMaster']).is_file():
                keys.add(art['key'])
    return keys


def extract(folder):
    archive = json.loads((DOCS / 'release-manifest.json').read_text())
    known, recovered = available_masters(), {}
    for book in archive['pdfs']:
        if book['theme'] != 'dark' or not book.get('artPlacements'):
            continue
        path = folder / book['filename']
        if hashlib.sha256(path.read_bytes()).hexdigest() != book['sha256']:
            raise ValueError(f'Archived PDF checksum mismatch for {path.name}')
        with pymupdf.open(path) as pdf:
            placements = book['artPlacements']
            images = ((page.number + 1, image) for page in pdf for image in page.get_image_info(xrefs=True))
            for (page, info), placement in zip(images, placements, strict=True):
                key = placement['key']
                box = pymupdf.Rect(info['bbox'])
                sizes = zip([box.width, box.height], placement['sizePoints'], strict=True)
                if (page != placement['page'] or [info['width'], info['height']] != placement['nativePixels']
                        or any(abs(actual - expected) > 0.12 for actual, expected in sizes)):
                    raise ValueError(f'{path.name}, page {page}: placement mismatch for {key}')
                if key in known:
                    continue
                image = pdf.extract_image(info['xref'])
                if image['ext'] != 'jpeg' or image['smask'] or placement['transparent']:
                    raise ValueError(f'{key} needs the original transparent master')
                data = image['image']
                if recovered.setdefault(key, data) != data:
                    raise ValueError(f'Inconsistent archived images of {key}')

    DEST.mkdir(parents=True, exist_ok=True)
    for key, data in recovered.items():
        dest = DEST / f'{key}.jpg'
        if dest.exists() and dest.read_bytes() != data:
            raise FileExistsError(f'Conflicting recovered art at {dest}')
        if not dest.exists():
            dest.write_bytes(data)
    # In October the targeting chapter shared a page with the prior lesson.
    # It now opens with its own approved Bestiary spot, absent from both PDFs.
    if 'lanternblind-mole' not in known:
        spot = folder.parents[1] / 'art/monsters/lanternblind-mole-graphic-v1.webp'
        data = spot.read_bytes()
        if hashlib.sha256(data).hexdigest() != 'e784e9858e2c4477a56a82b04203d386c2578c7875c751104fdbe1e948ec186d':
            raise ValueError(f'Archived spot checksum mismatch for {spot.name}')
        dest = DEST / 'lanternblind-mole.webp'
        if dest.exists() and dest.read_bytes() != data:
            raise FileExistsError(f'Conflicting recovered art at {dest}')
        if not dest.exists():
            dest.write_bytes(data)
    print(f'{len(recovered)} verified JPEG plates in {DEST.relative_to(ROOT)}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    extract(parser.parse_args().archive)
