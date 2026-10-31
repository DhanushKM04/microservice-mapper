"""Formatting pass for the plain Part B documents (full and splits): justified text and figures that fit their page.

Content is never touched; only paragraph alignment, picture size and pagination properties change.
"""
import re, copy, sys
import docx
from docx.shared import Pt, Cm, Emu
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

CAPTION = re.compile(r'^(Figure|Table) [0-9A-C]+\.[0-9]+:')
WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
MAX_H = Cm(16.5)        # a figure plus its caption must fit on one page (22.9 cm of text height)
MAX_W = Cm(16.0)


def is_image(p):
    return 'a:blip' in p._p.xml and not p.text.strip()


def extent(p):
    e = p._p.find('.//{%s}extent' % WP)
    return e, int(e.get('cx')), int(e.get('cy'))


def resize(p, max_w, max_h):
    for e in p._p.iter('{%s}extent' % WP):
        cx, cy = int(e.get('cx')), int(e.get('cy'))
        k = min(max_w / cx, max_h / cy, 1.0)
        nx, ny = int(cx * k), int(cy * k)
        e.set('cx', str(nx)); e.set('cy', str(ny))
        for x in p._p.iter('{%s}ext' % A):
            if x.get('cx'): x.set('cx', str(nx)); x.set('cy', str(ny))


def justify(d):
    n = 0
    for p in d.paragraphs:
        name = p.style.name
        if name not in ('Body Text', 'First Paragraph', 'Normal', 'Compact'): continue
        t = p.text.strip()
        if not t or CAPTION.match(t) or is_image(p) or 'oMathPara' in p._p.xml: continue
        if p.alignment == WD_ALIGN_PARAGRAPH.CENTER: continue
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY; n += 1
    return n


def borderless_table(d, rows, cols):
    tbl = d.add_table(rows=rows, cols=cols)
    el = tbl._tbl
    pr = el.tblPr
    for tag in ('w:tblStyle', 'w:tblBorders'):
        for e in pr.findall(qn(tag)): pr.remove(e)
    w = OxmlElement('w:tblW'); w.set(qn('w:w'), '5000'); w.set(qn('w:type'), 'pct'); pr.append(w)
    jc = OxmlElement('w:jc'); jc.set(qn('w:val'), 'center'); pr.append(jc)
    return tbl


def pair_tall_figures(d):
    """Two tall flow charts that follow each other (image, caption, image, caption) go side by side, as in the LaTeX report."""
    ps = list(d.paragraphs); done = 0
    i = 0
    while i + 3 < len(ps):
        a, ca, b, cb = ps[i:i + 4]
        if is_image(a) and is_image(b) and CAPTION.match(ca.text.strip()) and CAPTION.match(cb.text.strip()):
            ha, hb = extent(a)[2], extent(b)[2]
            if max(ha, hb) > MAX_H:
                tbl = borderless_table(d, 1, 2)
                a._p.addprevious(tbl._tbl)
                for cell, img, cap in ((tbl.cell(0, 0), a, ca), (tbl.cell(0, 1), b, cb)):
                    cell._tc.remove(cell.paragraphs[0]._p)
                    resize(img, Cm(7.6), Cm(19.5))
                    img.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    for r in cap.runs: r.font.size = Pt(9)
                    img.paragraph_format.keep_with_next = True
                    cell._tc.append(img._p); cell._tc.append(cap._p)
                tbl.rows[0]._tr.get_or_add_trPr().append(OxmlElement('w:cantSplit'))
                done += 1; i += 4; continue
        i += 1
    return done


def fit_figures(d):
    n = 0
    for p in d.paragraphs:
        if not is_image(p): continue
        resize(p, MAX_W, MAX_H)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.keep_with_next = True   # image stays on the page of its caption
        n += 1
    return n


def fix(path):
    d = docx.Document(path)
    pairs = pair_tall_figures(d)
    figs = fit_figures(d)
    j = justify(d)
    d.save(path)
    return {'justified': j, 'figures': figs, 'paired': pairs}


if __name__ == '__main__':
    for f in sys.argv[1:]:
        print(f, fix(f))
