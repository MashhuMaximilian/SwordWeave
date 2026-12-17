#!/usr/bin/env python3
"""Closed-file preflight for runtime character PDFs, bound to final SHA-256.

Reads actual PDF operators, embedded raster/alpha bytes, fonts and glyphs. The
layout manifest supplies expected source crops and geometry, never substitutes
for the operations in the final PDF. Usage: python ... manifest.json [...].
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
from urllib.parse import urlsplit
import re

from PIL import Image
import pdfplumber
from pypdf import PdfReader
from pypdf.generic import ContentStream


def sha(data):
    return hashlib.sha256(data).hexdigest()


def norm(value):
    return re.sub(r'\s+', '', str(value)).replace('\u2013', '-').replace('\u2014', '-').replace('\u2011', '-')


def combine(o, n):
    a,b,c,d,e,f=o; A,B,C,D,E,F=n
    return (a*A+c*B,b*A+d*B,a*C+c*D,b*C+d*D,a*E+c*F+e,b*E+d*F+f)


def point(m, x, y):
    a,b,c,d,e,f=m
    return (a*x+c*y+e,b*x+d*y+f)


def near(a,b,tol=.025):
    return len(a)==len(b) and all(abs(float(x)-float(y))<tol for x,y in zip(a,b))


def verify_rule_text(manifest, page_text):
    """Compare each fragment on its page before reassembling any split records."""
    pages = [norm(text) for text in page_text]
    if "modules" in manifest.get("options", {}):
        return verify_folio_records(manifest, pages)
    records = {}
    for segment in manifest['rule_segments']:
        fragment = norm(segment.get('rendered_text', segment['text']))
        assert fragment in pages[segment['page']-1], ('missing painted fragment', segment['ref'])
        key = (segment['ref'], segment['name'])
        area = segment.get('area')
        records.setdefault(key, {}).setdefault(area, []).append(fragment)

    def contains(record, expected, area=None):
        editions = records.get((record.get('ref'), record['name']), {})
        # A ledger and the full reference may both contain this acquisition.
        # Never assemble one apparent match from two different editions.
        return any(norm(expected) in ''.join(parts) for section, parts in editions.items()
                   if area is None or section in (area, None))

    for group, rows in manifest['source_records'].items():
        for record in rows:
            if record.get('body'):
                area = 'full authored rules' if group == 'full_rules' else None
                expected = record.get('rendered_text', record['body'])
                assert contains(record, expected, area), ('missing full rule', record['name'])
    for record in manifest['primitive_records']:
        if record.get('rule'):
            # Continuation headers interrupt a verbatim search of the whole PDF.
            expected = record.get('rendered_text', record['rule'])
            assert contains(record, expected), ('missing primitive', record['ref'])


def verify_folio_records(manifest, pages):
    """Verify authored content, not the legacy renderer's added labels.

    The folio typesets ownership and component references as headers. Item
    counts are fields on the inventory and the prose is on a separate card.
    Look for each purchase on its own actual pages, never a similarly named
    acquisition in a different section or a copy on the character front.
    """
    from character_pdf.markdown import markdown_plain
    active = set(manifest["options"]["modules"])
    recorded = manifest["rule_placements"]
    fragments = manifest["rule_segments"]
    for segment in fragments:
        body = segment.get("rendered_text", segment["text"])
        assert norm(body) in pages[segment["page"] - 1], ("missing painted fragment", segment["ref"])
    names = {"full_rules": "primitives", "items": "inventory", "identity": "identity",
             "capabilities": "compositions", "effects": "compositions"}
    for group, records in manifest["source_records"].items():
        if names[group] not in active:
            continue
        for r in records:
            if not r.get("body"):
                continue
            ref = r["ref"]
            matching = [p for p in recorded if p.get("ref") == ref and p.get("name") == r["name"]]
            if group == "full_rules":
                matching = [p for p in matching if p["area"] == "full authored rules"]
                pieces = [s for s in fragments if s["area"] == "full authored rules" and s["ref"] == ref]
                actual = "".join(norm(s.get("rendered_text", s["text"])) for s in pieces)
                assert pieces, ("missing full rule", ref)
                for section in r["sections"]:
                    if section["text"] == "Table-resolved rule" and len(r["sections"]) > 1:
                        continue
                    assert norm(markdown_plain(section["text"])) in actual, ("lost text", ref, section["kind"])
                if r.get("identifier"):
                    assert any(norm(r["identifier"]) in pages[s["page"]-1] for s in pieces), ("identifier", ref)
                continue
            actual = "".join(pages[i-1] for i in dict.fromkeys(p["page"] for p in matching))
            prose = r["rendered_text"]
            if group in ("capabilities", "items"):
                prose = prose.partition("\n")[2]
            if prose.startswith("Owned references:"):
                prose = prose.partition("\n")[2]
            assert matching and norm(prose) in actual, ("missing printed text", group, ref, r["name"])
            if group in ("effects", "capabilities"):
                for key in r.get("refs", []):
                    assert norm(key) in actual, ("missing linked reference", ref, key)
            if group == "items":
                assert norm(r["name"]) in actual, ("missing gear", ref)
    if "primitives" in active:
        full = {r["ref"] for r in manifest["source_records"].get("full_rules", [])}
        assert all(r["ref"] in full for r in manifest["primitive_records"]), "acquisition missing from reference"


def verify_navigation(reader, manifest):
    """Check all internal destinations in the final, post-attachment document."""
    numbers = {p.indirect_reference.idnum: i for i, p in enumerate(reader.pages, 1)}
    links = set()
    for i, page in enumerate(reader.pages, 1):
        for ann in page.get("/Annots", []):
            obj = ann.get_object()
            if obj.get("/Subtype") != "/Link":
                continue
            left, bottom, right, top = map(float, obj["/Rect"])
            assert 0 <= left < right <= float(page.mediabox.width) + .1
            assert 0 <= bottom < top <= float(page.mediabox.height) + .1
            action = obj.get("/A")
            if action is not None:
                action = action.get_object()
                if action.get("/S") == "/URI":
                    url = urlsplit(action["/URI"])
                    assert url.scheme.lower() in ("https", "http") and url.netloc, ("invalid external link", i)
                    continue
                assert action.get("/S") == "/GoTo", ("unexpected link action", i)
            target = obj.get("/Dest") or action["/D"]
            dest = numbers.get(target[0].idnum)
            assert dest, ("bad PDF target", i)
            links.add((i, dest))
    for entry in reader.outline:
        assert 0 <= reader.get_destination_page_number(entry) < len(reader.pages), "bad chapter"
    if "guide" in manifest["options"]["modules"]:
        assert (1, 2) in links and (2, 1) in links, "missing front / guide link"
        # The guide groups multi-page records by section. A continuation
        # of an ally belongs to the same entry as its first page.
        groups = {}
        for role in manifest["roles"]:
            section = role["role"]
            if section in ("guide", "item capabilities"):
                continue
            if section in ("companion", "companion notes", "companion continuation"):
                section = "vehicles" if role.get("vehicle") else "companions"
            if section.startswith("workbench /"):
                section = "workbench"
            groups.setdefault(section, role["page"])
        for section, first in groups.items():
            assert (2, first) in links, ("missing chapter link", section, first)
    return len(links)


def painted_operations(reader, content, resources, fonts, visiting=()):
    """Visit each painted instance, including the deferred directory on page 2.

    A form has its own resources and an implicit graphics-state save/restore.
    Looking up all image names in the parent page misses its portrait and icons.
    """
    for ref in resources['/Font'].values() if '/Font' in resources else ():
        font = ref.get_object()
        fonts.add(str(font['/BaseFont']))
        assert '/ToUnicode' in font, ('font lacks Unicode map', font['/BaseFont'])
        desc = font['/FontDescriptor'].get_object()
        assert any(k in desc for k in ('/FontFile', '/FontFile2', '/FontFile3'))
    for operands, op in ContentStream(content, reader).operations:
        if op == b'Do':
            obj = resources['/XObject'][operands[0]].get_object()
            if obj['/Subtype'] == '/Form':
                assert id(obj) not in visiting and len(visiting) < 16, 'recursive PDF form'
                nested = obj['/Resources'] if '/Resources' in obj else resources
                yield [], b'q', resources
                if '/Matrix' in obj:
                    yield obj['/Matrix'], b'cm', resources
                yield from painted_operations(reader, obj, nested, fonts, (*visiting, id(obj)))
                yield [], b'Q', resources
                continue
        yield operands, op, resources


def verify(manifest):
    m=json.loads(Path(manifest).read_text()); path=Path(m['path'])
    assert sha(path.read_bytes())==m['sha256'], ('changed PDF',path)
    r=PdfReader(path)
    assert len(r.pages)==m['pages']
    required_notices={'Aubrey-OFL.txt','Syne-OFL.txt','Oxanium-OFL.txt','UnicaOne-OFL.txt'}
    if 'modules' in m['options']:
        required_notices.add('Tinos-OFL.txt')
    assert required_notices.issubset(set(r.attachments)), 'missing embedded font notice'
    if m.get('media_credits'):
        assert 'SwordWeave-image-and-icon-credits.txt' in r.attachments
    assert not r.get_fields()
    page_text = [p.extract_text() for p in r.pages]
    full='\n'.join(page_text)
    assert not any(bad in full for bad in ('\ufffd','<br/>','$undefined'))
    color_edition=m.get('options',{}).get('color',False)
    assert isinstance(color_edition,bool)
    assert bool(m.get('color_theme'))==color_edition
    sources={}
    for key, asset in m['raster_assets'].items():
        p=Path(asset['path']); assert sha(p.read_bytes())==asset['sha256']
        im=Image.open(p).convert('LA'); g,a=im.split()
        alpha_hash=sha(a.tobytes())
        assert asset.get('embedded_alpha_sha256',alpha_hash)==alpha_hash
        space=asset.get('color_space','DeviceGray')
        assert space==('DeviceRGB' if color_edition else 'DeviceGray')
        pixel_hash=asset['embedded_rgb_sha256'] if color_edition else sha(g.tobytes())
        assert pixel_hash
        sources[key]=(im.size,pixel_hash,alpha_hash,space)
    fonts=set(); min_ppi=float('inf'); images=0; clips=0; curves=0; color_operations=0
    for page_no,page in enumerate(r.pages,1):
        width,height=map(float,(page.mediabox.width,page.mediabox.height))
        assert near((width,height),m['page_size'])
        expected=[a for a in m['art_placements'] if a['page']==page_no]
        media=[a for a in m.get('media_placements',[]) if a['page']==page_no]
        stack=[]; ctm=(1,0,0,1,0,0); active_clips=[]; path_ops=[]; pending_clip=False; found=[]
        for operands,op,resources in painted_operations(r,page.get_contents(),page['/Resources'],fonts):
            v=[float(x) for x in operands] if op in (b'cm',b're',b'm',b'l',b'c',b'rg',b'RG',b'k',b'K') else operands
            if op==b'q': stack.append((ctm,list(active_clips)))
            elif op==b'Q': ctm,active_clips=stack.pop()
            elif op==b'cm': ctm=combine(ctm,v)
            elif op in (b'rg',b'RG'):
                if color_edition: color_operations+=max(v)-min(v)>1e-6
                else: assert max(v)-min(v)<1e-6, 'colour ink in monochrome edition'
            elif op in (b'k',b'K'):
                if not color_edition: assert max(map(abs,v[:3]))<1e-6, 'colour ink in monochrome edition'
            elif op==b're':
                x,y,w,h=v; path_ops.append(('re',*point(ctm,x,y),*point(ctm,x+w,y+h)))
            elif op in (b'm',b'l',b'c'):
                coords=[]
                for i in range(0,len(v),2): coords.extend(point(ctm,*v[i:i+2]))
                path_ops.append((op.decode(),*coords))
            elif op==b'h': path_ops.append(('h',))
            elif op in (b'W',b'W*'): pending_clip=True
            elif op in (b'n',b'S',b's',b'f',b'f*',b'B',b'B*',b'b',b'b*'):
                if pending_clip:
                    active_clips.append(list(path_ops)); clips+=1
                    curves+=any(p[0]=='c' for p in path_ops)
                path_ops=[];pending_clip=False
            elif op==b'Do':
                im=resources['/XObject'][operands[0]].get_object()
                assert im['/Subtype']=='/Image', 'unknown XObject'
                assert str(im['/ColorSpace']) in ('/DeviceGray','/DeviceRGB')
                if not color_edition: assert str(im['/ColorSpace'])=='/DeviceGray'
                found.append((ctm,list(active_clips),im))
        assert not stack, 'unbalanced graphics state'
        assert len(found)==len(expected)+len(media), (path.name,page_no,'image count',len(found),len(expected)+len(media))
        remaining=list(found)

        def take_image(pixel_hash,alpha_hash,matrix,space):
            for index,(actual_matrix,actual_clips,im) in enumerate(remaining):
                if near(actual_matrix,matrix) and sha(im.get_data())==pixel_hash:
                    assert str(im['/ColorSpace'])=='/'+space, 'different image color space'
                    assert sha(im['/SMask'].get_object().get_data())==alpha_hash, 'different decoded alpha bytes'
                    remaining.pop(index)
                    return actual_matrix,actual_clips,im
            raise AssertionError(('missing exact image transform/bytes',path.name,page_no,matrix))

        for a in expected:
            (iw,ih),pixel_hash,alpha_hash,space=sources[a['asset_key']]
            x,y,w,h=a['box'];sx,sy,sw,sh=a['source']; scale_x=w/sw;scale_y=h/sh
            A=iw*scale_x;D=ih*scale_y; E=x-sx*scale_x;F=height-y+sy*scale_y-ih*scale_y
            if a['mirror']: A=-A; E=2*x+w-E
            if a['flip_y']: D=-D; F=2*(height-y)-h-F
            origin=a['global_box'][0]-x
            matrix,actual_clips,im=take_image(pixel_hash,alpha_hash,(A,0,0,D,E+origin,F),space)
            assert (int(im['/Width']),int(im['/Height']))==(iw,ih)
            want=('re',x+origin,height-y-h,x+origin+w,height-y)
            assert any(any(p[0]=='re' and near(p[1:],want[1:]) for p in clip) for clip in actual_clips), 'missing actual crop clip'
            if a['clip_contour']:
                contour=[]
                for piece in a['clip_contour']:
                    coords=list(piece[1:]);coords=[v+origin if i%2==0 else v for i,v in enumerate(coords)]
                    contour.append((piece[0],*coords))
                assert any(len(clip)==len(contour) and all(p[0]==q[0] and near(p[1:],q[1:]) for p,q in zip(clip,contour)) for clip in actual_clips), 'missing actual native contour'
            ppi=min(iw*72/math.hypot(matrix[0],matrix[1]),ih*72/math.hypot(matrix[2],matrix[3]))
            min_ppi=min(min_ppi,ppi); assert ppi>=299.9, ('native image PPI',ppi)
            images+=1
        for a in media:
            x,y,right,bottom=a['draw_box'];iw,ih=a['native_size']
            space=a.get('color_space','DeviceGray')
            assert space==('DeviceRGB' if color_edition else 'DeviceGray')
            pixel_hash=a['rgb_sha256'] if color_edition else a['gray_sha256']
            matrix,actual_clips,im=take_image(pixel_hash,a['alpha_sha256'],(right-x,0,0,bottom-y,x,height-bottom),space)
            assert (int(im['/Width']),int(im['/Height']))==(iw,ih)
            clip=a.get('clip')
            if clip and clip['kind']=='polygon':
                want=[('m' if i==0 else 'l',px,height-py) for i,(px,py) in enumerate(clip['points'])]+[('h',)]
                assert any(len(c)==len(want) and all(p[0]==q[0] and near(p[1:],q[1:]) for p,q in zip(c,want)) for c in actual_clips), 'missing actual portrait polygon clip'
            elif clip and clip['kind']=='rounded':
                x0,y0,x1,y1=clip['box']
                matched=False
                for c in actual_clips:
                    if not any(p[0]=='c' for p in c): continue
                    xs=[p[i] for p in c for i in range(1,len(p),2)]
                    ys=[p[i] for p in c for i in range(2,len(p),2)]
                    if near((min(xs),min(ys),max(xs),max(ys)),(x0,height-y1,x1,height-y0)):
                        matched=True
                assert matched, 'missing actual rounded portrait clip'
            ppi=min(iw*72/abs(matrix[0]),ih*72/abs(matrix[3]))
            min_ppi=min(min_ppi,ppi);assert ppi>=299.9,('media PPI',a['key'],ppi)
            images+=1
        assert not remaining, 'unverified embedded image'
    if color_edition: assert color_operations>len(r.pages)*10, 'missing native color styling'
    families=' '.join(fonts).replace('-','').lower()
    # Some sections have no display name. Check all actual faces above, then
    # require the expected family for each style of text on these pages.
    modular = 'modules' in m['options']
    if modular:
        for alias, face in (('Body','aubrey'),('Label','syne'),('Head','oxanium'),('Display','unicaone'),('FolioSerif','tinos')):
            if any(t["font"] == alias for t in m["text_boxes"]):
                assert face in families, ('missing app font',face)
    else:
        for face in ('aubrey','syne','unicaone','oxanium'): assert face in families, ('missing app font',face)
    navigation = verify_navigation(r, m) if modular else None
    verify_rule_text(m, page_text)
    for value in m['numeric_values']:
        assert value['value'] in page_text[value['page']-1], ('missing number',value)
    for pair in m.get('metric_pairs',[]):
        lx,ly,lr,lb=pair['label_box'];vx,vy,vr,vb=pair['value_box']
        cx,cy,cr,cb=pair['card'];sx,sy,sr,sb=pair['cell']
        assert lr+2<=sx and sx<=vx<=vr<=sr, ('label/value separation',pair)
        assert cx+5<=vx and vr<=cr-5 and cy<=vy and vb<=cb, ('number outside card',pair)
    for mark in m.get('roll_annotations',[]):
        practice=mark['target'].split('.')[-1]
        pair=next(p for p in m['metric_pairs'] if p['page']==mark['page'] and p['role']=='practice_'+practice)
        value=next(t for t in m['text_boxes'] if t['page']==pair['page'] and t['box']==pair['value_box'])
        assert abs(mark['baseline']-(value['box'][1]+value['size']*.8))<.01, ('roll marker baseline',mark)
        assert mark['box'][0]>=pair['cell'][2]+2.9 and mark['box'][2]<=pair['card'][2]-4, ('roll marker clearance',mark)
    for box in m['text_boxes']+m['writing_fields']:
        x,y,right,bottom=box['box']
        assert x>=0 and right<=m['page_size'][0]+.03 and y>=0 and bottom<=m['page_size'][1]-.01,(path.name,'bounds',box)
        if m['fold_gutter']:
            left,right_fold=m['fold_gutter']; assert right<=left or x>=right_fold, ('fold collision',box)
    glyphs=0
    with pdfplumber.open(path) as pdf:
        for page_no,page in enumerate(pdf.pages,1):
            for seal in (s for s in m.get('attribute_seals',[]) if s['page']==page_no):
                left,top,right,bottom=seal['value_box']
                chars=[c for c in page.chars if c['x0']>=left-.02 and c['x1']<=right+.02 and abs(c['top']-top)<3]
                expected=next(n['value'] for n in m['numeric_values'] if n['page']==page_no and n['role']==seal['role'])
                assert ''.join(c['text'] for c in chars)==expected, ('missing attribute glyph',seal)
                inner_left,inner_top,inner_right,inner_bottom=seal['inner_box']
                assert all(c['x0']>=inner_left-.02 and c['x1']<=inner_right+.02 and
                           c['top']>=inner_top-.02 and c['bottom']<=inner_bottom+.02 for c in chars), ('attribute touches seal',seal)
            for ch in page.chars:
                assert ch['x0']>=10 and ch['x1']<=page.width-10, ('glyph x bounds',path.name,ch['text'])
                assert ch['top']>=10 and ch['bottom']<=page.height-10, ('glyph y bounds',path.name,ch['text'])
                if m['fold_gutter']:
                    left,right=m['fold_gutter']; assert ch['x1']<=left or ch['x0']>=right, ('actual glyph at fold',ch['text'])
                glyphs+=1
    return {'file':str(path),'sha256':m['sha256'],'pages':len(r.pages),'color_edition':color_edition,'native_color_operations':color_operations,'images':images,'actual_clip_paths':clips,
            'internal_page_pairs':navigation,
            'actual_curved_clips':curves,'minimum_native_ppi':round(min_ppi,2),'fonts':sorted(fonts),'glyphs':glyphs,
            'source_rules':'PASS','decoded_image_and_alpha_bytes':'PASS','transforms_and_clips':'PASS','bounds_and_fold':'PASS',
            'inline_roll_markers_and_attribute_clearance':'PASS'}


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('manifests',nargs='+');parser.add_argument('--output');args=parser.parse_args()
    reports=[verify(p) for p in args.manifests]
    result={'status':'PASS','files':reports}
    if args.output: Path(args.output).write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({'status':'PASS','files':len(reports),'pages':sum(r['pages'] for r in reports),'minimum_native_ppi':min(r['minimum_native_ppi'] for r in reports)}))
