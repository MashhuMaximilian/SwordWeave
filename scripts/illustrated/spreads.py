"""Native teaching spreads for the December revision of the illustrated books.

One shared press layout for the repeated rules. The reading path, scenes,
questions, locators, companion notes and worksheets depend on the audience.
Coordinates use the top of the trimmed folio. No downscaling to fit copy.
"""
from io import BytesIO

from PIL import Image
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from .errata import FONTS, PHB, GM, SRD, ROOT

WIDTH, HEIGHT = 558, 756
ART = ROOT / "output" / "book-art"
URL = "https://www.swordweave.quest"
GUIDE = URL + "/books/players-handbook#"
ART_USED = ("watcher", "tools", "artificer-cutout")
EDITION = {
    PHB: ("PLAYER’S HANDBOOK", "At the lock gates", 267),
    GM: ("GAME MASTER’S GUIDE", "Pressure at the crossing", 269),
    SRD: ("SYSTEM REFERENCE DOCUMENT", "Action and encounter reference", 79),
}
FOLIOS = [
    "Find the ruling", "Count damage per hit", "Read the permission", "Resolve the sequence",
    "Invent an action", "Decide what acts first", "Travel with a companion", "Operate a vehicle",
    "Count the convoy once", "Choose whether to track", "Record a shared resource", "Prepare the next crossing",
]
for face in ("Aubrey", "BodyBold", "BodyItalic", "Syne", "UnicaOne"):
    pdfmetrics.registerFont(TTFont("Rev"+face, str(FONTS / (face+".ttf"))))

def measure(txt, size, face="Aubrey"):
    return pdfmetrics.stringWidth(txt, "Rev"+face, size)


def wrap(text, width, size, face):
    result = []
    for group in text.split("\n"):
        line = ""
        for word in group.split():
            test = (line + " " + word).lstrip()
            if line and measure(test, size, face) > width:
                result.append(line)
                line = word
            else:
                line = test
        result.append(line)
    return result


class Spreads:
    def __init__(self, slug, full, bleed):
        self.book, self.opener, self.first = EDITION[slug]
        self.slug, self.full, self.bleed = slug, full, bleed
        self.buf = BytesIO()
        self.c = Canvas(self.buf, pagesize=(WIDTH, HEIGHT), invariant=1, pageCompression=1)
        self.links, self.boxes, self.proofs = [], [], []
        self.i = -1
        self.arts = {}

    def text(self, x, y, text, size=11.6, face="Aubrey", color=None, width=None, align=0):
        length = measure(text, size, face)
        left = x - length * align
        if width is not None and length > width + .1:
            raise ValueError(f"{self.slug} {self.i+1}: {text} ({length:.1f} > {width:.1f})")
        missing = [c for c in text if ord(c) not in pdfmetrics.getFont("Rev"+face).face.charToGlyph]
        if missing:
            raise ValueError(f"{face} {missing} {text}")
        self.c.setFillColor(color or self.ink)
        self.c.setFont("Rev"+face, size)
        self.c.drawString(left, HEIGHT-y, text)
        rect = (left, y-size*.80, left+length, y+size*.22)
        if rect[0]<27 or rect[2]>531 or rect[1]<12 or rect[3]>746:
            raise ValueError((text, rect))
        self.boxes.append(rect)
        return rect

    def rule(self, x, y, end, color=None, weight=.48, end_y=None):
        self.c.setStrokeColor(color or self.line)
        self.c.setLineWidth(weight)
        self.c.line(x, HEIGHT-y, end, HEIGHT-(y if end_y is None else end_y))

    def rect(self, x, y, width, height, color=None):
        self.c.setFillColor(color or self.panel)
        self.c.rect(x, HEIGHT-y-height, width, height, fill=1, stroke=0)

    def lozenge(self, x, y, side=4, color=None, fill=None):
        self.c.saveState()
        self.c.setLineWidth(.75)
        self.c.setStrokeColor(color or self.gold)
        self.c.translate(x, HEIGHT-y)
        self.c.rotate(45)
        if fill:
            self.c.setFillColor(fill)
        self.c.rect(-side*.5, -side*.5, side, side, fill=bool(fill), stroke=1)
        self.c.restoreState()

    def title(self, x, y, copy, size=14, width=None):
        self.text(x, y, copy, size, "Syne", self.gold, width or self.right-x)
        return y + 23

    def small(self, x, y, text, size=8.5, width=None, color=None):
        return self.text(x, y, text, size, "Syne", color or self.teal, width or self.right-x)

    def link(self, rect, target):
        self.links.append((self.first+self.i, rect, target))

    def paragraph(self, x, y, width, copy, *, face="Aubrey", color=None, size=11.6, lead=15.6):
        lines = wrap(copy, width, size, face)
        for line in lines:
            self.text(x, y, line, size, face, color, width)
            y += lead
        return y

    def equation(self, x, y, copy, width, size=18):
        # A single metallic sweep under the complete editable expression.
        c = self.c
        length = measure(copy, size, "Syne")
        if length>width:
            raise ValueError((copy, length, width))
        c.saveState()
        native = c.beginText(x, HEIGHT-y)
        native.setFont("RevSyne", size)
        native.setTextRenderMode(7)
        native.textOut(copy)
        c.drawText(native)
        stops = ("#ffecb3","#deb564","#fff0c1","#bde9dc") if self.dark else ("#6b4c10","#8c6118","#674317","#1e665f")
        c.linearGradient(x, HEIGHT-y, x+length, HEIGHT-y, [HexColor(v) for v in stops], extend=True)
        c.restoreState()
        self.boxes.append((x, y-size*.8, x+length, y+size*.22))

    def art(self, key, box):
        x, y, w, h = box
        if key not in self.arts:
            source = ART / (key+"-master.png")
            im = Image.open(source).convert("RGBA")
            im = im.crop(im.getbbox())
            target = 360 if self.full else 158
            im.thumbnail((round(w*target/72), round(h*target/72)), Image.Resampling.LANCZOS)
            # Keep the transparent cutout, including the painted edges.
            image = ImageReader(im)
            self.arts[key] = (image, im.width, im.height)
        image, iw, ih = self.arts[key]
        scale = min(w/iw,h/ih)
        self.c.drawImage(image, x+(w-iw*scale)/2, HEIGHT-y-h, iw*scale, ih*scale, mask="auto")

    def start(self, title, kicker="", dark=False, size=26):
        if self.i>=0:
            self.finish()
        self.i+=1
        self.boxes = []
        self.dark = dark and self.slug!=SRD
        colors = (["#102c30","#f5eedc","#8bd8cb","#e9c574","#b6cbc3","#536d6c","#183b3d"] if self.dark else
                  ["#f8f3e7","#173331","#1e706a","#876323","#58726b","#adbcb0","#e9eadc"])
        self.paper,self.ink,self.teal,self.gold,self.muted,self.line,self.panel = map(HexColor,colors)
        folio = self.first + self.i
        self.left = 54 if folio%2 or self.slug==SRD else 39.6
        self.width = 450 if self.slug==SRD else 464.4
        self.right = self.left+self.width
        self.col = (self.width-22)/2
        self.mid = self.left+self.col+22
        self.rect(-9,-9,576,774,self.paper)
        l,r = self.left,self.right
        self.small(l,30,"S W O R D W E A V E",7.1)
        self.text(r,30,self.book,7.3,"Syne",self.muted,align=1)
        for y in (44,714):
            self.rule(l,y,r,self.gold,.55)
            self.lozenge(l,y,3.8,fill=self.paper)
            self.lozenge(r,y,3.8,fill=self.paper)
        self.lozenge(l+self.width/2,714,7,fill=self.paper)
        self.lozenge(l+self.width/2,714,2.4,fill=self.gold)
        self.link(self.small(l,734,"v0.1 ALPHA    /    TABLE REFERENCE    /    16 DECEMBER 2026",7.2,color=self.muted),self.first)
        self.text(r,735,str(folio),11,"Syne",self.gold,align=1)
        self.small(l,76,f"{self.i+1:02}   /   "+(kicker or FOLIOS[self.i].upper()),8.8)
        self.text(l,111,title,size,"Syne",self.gold,self.width)

    def finish(self):
        collisions = []
        for i,(l,t,r,b) in enumerate(self.boxes):
            if 697<b<712 or 715<b<723:
                raise ValueError((self.i+1,"footer",b))
            for x1,y1,x2,y2 in self.boxes[:i]:
                if min(b,y2)-max(t,y1)>2 and min(r,x2)-max(l,x1)>1:
                    collisions.append((i,(l,t,r,b),(x1,y1,x2,y2)))
        if collisions:
            raise ValueError((self.slug,self.i+1,collisions[:3]))
        self.proofs.append({"page":self.i+self.first,"textLines":len(self.boxes),"lastLine":round(max(
            (b for l,t,r,b in self.boxes if b<710)),1)})
        self.c.showPage()

    def table(self, x, top, widths, rows, rowheight=29, strong=(), links=None):
        width = sum(widths)
        for j,row in enumerate(rows):
            offset = x
            if j in strong or not j:
                self.rect(x,top,width,rowheight)
            self.rule(x,top,x+width,self.gold if j<2 else self.line,.7 if j<2 else .4)
            assert len(row)==len(widths)
            for i,(value,col) in enumerate(zip(row,widths)):
                face = "Syne" if not j else ("BodyBold" if j in strong or i==0 else "Aubrey")
                size = 8.7 if not j else 11.6
                self.text(offset+7, top+rowheight*.5+size*.3, value,size,face,
                          self.teal if not j or (i==0 and links) else self.ink,col-13)
                offset += col
            if j and links:
                self.link((x,top,x+widths[0],top+rowheight),links[j-1])
            top+=rowheight
        self.rule(x,top,x+width,self.line)
        return top

    def note(self, y, label, copy):
        self.rule(self.left,y,self.right,self.line)
        self.lozenge(self.left+4,y,5,fill=self.paper)
        self.small(self.left,y+20,label.upper(),9)
        return self.paragraph(self.left, y+41, self.width, copy)

    def build(self):
        from .lessons import opening, attacks, permissions, sequence, improvise, timing
        from .records import companion, vehicle, encounter, resources, shared, worksheet
        for lesson in (opening, attacks, permissions, sequence, improvise, timing, companion, vehicle,
                       encounter, resources, shared, worksheet):
            lesson(self)
        self.finish()
        self.c.save()
        return self.buf.getvalue()
