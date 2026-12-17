"""Restore PDF text order on the hash-pinned print masters after line edits."""
import re

import pymupdf as pdf

# These are emitted by MuPDF's redaction writer. Only parse normalized streams
# on the known editions. Skip names, strings and arrays, including escaped ().
_STRING = rb"\((?:\\.|[^()\\])*\)|<[\da-fA-F\s]*>"
_TOKEN = re.compile(_STRING + rb"|\[(?:" + _STRING + rb"|[-.\d\s])*\]"
                    rb"|/[^\s/()\[\]<>]+|[-.\d]+|[a-zA-Z]+[*]?", re.S)


def starts(stream, page_matrix):
    """Yield the start of each independently positioned row of original type."""
    state = []
    ctm = pdf.Matrix(1, 1)
    leading = 0
    args = []
    moved = False
    for token in _TOKEN.finditer(stream):
        op = token[0]
        if op[0] in b"-.0123456789":
            args.append(float(op))
            continue
        if op[0] in b"[(<":
            if moved:
                yield text * ctm * page_matrix, token.start(), ctm, text
            moved = False
        elif op == b"q":
            state.append((ctm, leading))
        elif op == b"Q":
            ctm, leading = state.pop()
        elif op == b"cm":
            ctm = pdf.Matrix(*args) * ctm
        elif op == b"BT":
            text = pdf.Matrix(1, 1)
            moved = True
        elif op == b"ET":
            moved = False
        elif op == b"TL":
            leading = args[0]
        elif op == b"Tm":
            text = pdf.Matrix(*args)
            moved = True
        elif op in (b"Td", b"TD", b"T*"):
            x, y = (0, -leading) if op == b"T*" else args
            if op == b"TD":
                leading = -y
            text = pdf.Matrix(1, 0, 0, 1, x, y) * text
            moved = True
        args.clear()
    if state:
        raise ValueError("Unbalanced graphics state")


def _numbers(matrix):
    return b" ".join((f"{x:.8f}".rstrip("0").rstrip(".") or "0").encode() for x in matrix)


def _between_lines(ctm, text, inserts):
    # Finish the previous line before opening a fresh isolated graphics state.
    # Appended replacement streams are in page space. Restore the original
    # position as well as the graphics state for the next unmodified line.
    return (b" ET q " + _numbers(~ctm) + b" cm 0 Tw 0 Tc 100 Tz 0 Ts 0 Tr\n"
            + inserts + b"\nQ BT " + _numbers(text) + b" Tm ")


def restore_order(page, rows, removed, groups):
    """Weave corrections back in rather than leaving them at the end on copy."""
    doc = page.parent
    base, *extras = page.get_contents()
    stream = doc.xref_stream(base)
    positions = list(starts(stream, page.transformation_matrix))
    runs = {}
    taken = set()
    for i, ids in sorted(groups.items()):
        taken.update(ids)
        while i in removed:
            i += 1
        runs.setdefault(i, []).extend(ids)
    pieces = []
    cursor = 0
    for i, ids in runs.items():
        if i == len(rows):
            break
        inserts = b"\n".join(doc.xref_stream(x) for x in ids)
        x, y = rows[i]["spans"][0]["origin"]
        here = [(pos, ctm, text) for mat, pos, ctm, text in positions
                if pos > cursor and abs(mat.e - x) + abs(mat.f - y) < .1]
        if len(here) != 1:
            raise RuntimeError(f"Unclear reading position p.{page.number+1} line {i}")
        pos, ctm, text = here[0]
        pieces.extend((stream[cursor:pos], _between_lines(ctm, text, inserts)))
        cursor = pos
    pieces.append(stream[cursor:])
    pieces.extend(doc.xref_stream(x) for x in runs.get(len(rows), []))
    pieces.extend(doc.xref_stream(x) for x in extras if x not in taken)
    before = page.get_pixmap(dpi=144).digest
    doc.update_stream(base, b"\n".join(pieces))
    page.set_contents(base)
    if before != page.get_pixmap(dpi=144).digest:
        raise RuntimeError(f"Reading order changed the print image on p.{page.number+1}")
