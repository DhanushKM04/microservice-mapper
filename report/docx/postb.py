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
MAX_H = Cm(11.5)        # a figure plus its caption must fit on one page with room for text
MAX_W = Cm(15.5)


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


# ------------------------------------------------------------------------------------------------
# Look of the document: Times New Roman 12 pt, justified, 1.34 spacing, black headings, chapter openers,
# centred captions and bordered tables (the format the department's reports use).
# ------------------------------------------------------------------------------------------------
from docx.shared import RGBColor

FONT = 'Times New Roman'


def _fonts(rpr):
    rf = rpr.find(qn('w:rFonts'))
    if rf is None:
        rf = OxmlElement('w:rFonts'); rpr.insert(0, rf)
    for k in list(rf.attrib):
        del rf.attrib[k]
    for a in ('ascii', 'hAnsi', 'eastAsia', 'cs'):
        rf.set(qn('w:' + a), FONT)


def _style(st, size=None, bold=None, italic=None, align=None, after=None, before=None, spacing=None, keep_next=None):
    f = st.font
    f.name = FONT; f.color.rgb = RGBColor(0, 0, 0)
    _fonts(st.element.get_or_add_rPr())
    if size is not None: f.size = Pt(size)
    if bold is not None: f.bold = bold
    if italic is not None: f.italic = italic
    pf = st.paragraph_format
    if align is not None: pf.alignment = align
    if after is not None: pf.space_after = Pt(after)
    if before is not None: pf.space_before = Pt(before)
    if spacing is not None: pf.line_spacing = spacing
    if keep_next is not None: pf.keep_with_next = keep_next
    pf.left_indent = 0; pf.first_line_indent = 0


def restyle_styles(d):
    names = {s.name: s for s in d.styles}
    J, C = WD_ALIGN_PARAGRAPH.JUSTIFY, WD_ALIGN_PARAGRAPH.CENTER
    for n in ('Normal', 'Body Text', 'First Paragraph', 'Compact', 'Block Text'):
        if n in names: _style(names[n], size=12, bold=False, align=J, after=6.8, before=0, spacing=1.15)
    if 'Normal' in names: names['Normal'].paragraph_format.widow_control = True
    for n, size in (('Heading 1', 18), ('Heading 2', 16), ('Heading 3', 14), ('Heading 4', 13)):
        if n in names:
            _style(names[n], size=size, bold=True, italic=False, align=C if n == 'Heading 1' else WD_ALIGN_PARAGRAPH.LEFT,
                   after=9, before=14 if n != 'Heading 1' else 0, spacing=1.1, keep_next=True)
    for n in ('Table Caption', 'Image Caption', 'Caption'):
        if n in names: _style(names[n], size=10.5, bold=False, italic=False, align=C, after=8, before=4, spacing=1.15)
    for n in ('Source Code', 'Verbatim Char'):
        if n in names:
            names[n].font.name = 'Courier New'; names[n].font.size = Pt(9)


def restyle_page(d):
    for sec in d.sections:
        sec.page_width = Cm(21.0); sec.page_height = Cm(29.7)
        sec.left_margin = Cm(3.175); sec.right_margin = Cm(2.54)
        sec.top_margin = Cm(2.2); sec.bottom_margin = Cm(2.5)


def chapter_openers(d):
    """'3. Proposed System and Scope' becomes a centred 'CHAPTER 3' line above the upper-case title, on a new page."""
    import re as _re
    n = 0
    for p in list(d.paragraphs):
        if p.style.name != 'Heading 1':
            continue
        t = p.text.strip()
        m = _re.match(r'^(\d+)\.\s+(.*)$', t)
        a = _re.match(r'^Appendix ([A-Z]):\s*(.*)$', t)
        if m: lead, title = 'CHAPTER ' + m.group(1), m.group(2)
        elif a: lead, title = 'APPENDIX ' + a.group(1), a.group(2)
        elif t.lower() == 'references': lead, title = None, 'REFERENCES'
        else: continue
        for r in p.runs[1:]: r._r.getparent().remove(r._r)
        if p.runs: p.runs[0].text = title.upper()
        else: p.add_run(title.upper())
        if lead:
            q = copy.deepcopy(p._p); p._p.addprevious(q)
            from docx.text.paragraph import Paragraph as _P
            qp = _P(q, p._parent)
            qp.runs[0].text = lead
            qp.paragraph_format.page_break_before = True
            qp.paragraph_format.space_after = Pt(2); qp.paragraph_format.keep_with_next = True
        else:
            p.paragraph_format.page_break_before = True
        n += 1
    return n


def captions(d):
    for p in d.paragraphs:
        t = p.text.strip()
        if not CAPTION.match(t):
            continue
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.line_spacing = 1.15
        p.paragraph_format.space_after = Pt(10)
        p.paragraph_format.keep_together = True
        for r in p.runs:
            r.font.size = Pt(10.5); r.font.italic = False
        if t.startswith('Table'):
            p.paragraph_format.keep_with_next = True; p.paragraph_format.space_before = Pt(6)
        if p.runs and not any(r.bold for r in p.runs[:2]):
            m = CAPTION.match(p.text)
            if m and p.runs and p.runs[0].text.startswith(m.group(0)) and len(p.runs[0].text) > len(m.group(0)):
                lab = p.runs[0].text[:len(m.group(0))]; rest = p.runs[0].text[len(m.group(0)):]
                p.runs[0].text = rest
                nr = copy.deepcopy(p.runs[0]._r); p.runs[0]._r.addprevious(nr)
                from docx.text.run import Run as _R
                r0 = _R(nr, p); r0.text = lab; r0.bold = True


def tables(d):
    for t in d.tables:
        x = t._tbl.xml
        if 'a:blip' in x:            # picture grids keep their plain layout
            continue
        pr = t._tbl.tblPr
        for tag in ('w:tblStyle', 'w:tblBorders', 'w:tblCellMar', 'w:tblW', 'w:jc', 'w:tblLayout'):
            for e in pr.findall(qn(tag)): pr.remove(e)
        b = OxmlElement('w:tblBorders')
        for side in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
            e = OxmlElement('w:' + side)
            e.set(qn('w:val'), 'single'); e.set(qn('w:sz'), '4'); e.set(qn('w:space'), '0'); e.set(qn('w:color'), '000000')
            b.append(e)
        pr.append(b)
        w = OxmlElement('w:tblW'); w.set(qn('w:w'), '5000'); w.set(qn('w:type'), 'pct'); pr.append(w)
        jc = OxmlElement('w:jc'); jc.set(qn('w:val'), 'center'); pr.append(jc)
        mar = OxmlElement('w:tblCellMar')
        for side, v in (('top', 40), ('left', 80), ('bottom', 40), ('right', 80)):
            e = OxmlElement('w:' + side); e.set(qn('w:w'), str(v)); e.set(qn('w:type'), 'dxa'); mar.append(e)
        pr.append(mar)
        # column widths follow the content (pandoc gives every column the same width)
        ncols = len(t.columns)
        if ncols >= 2:
            lens = []
            for ci in range(ncols):
                texts = [len(r.cells[ci].text.strip()) for r in t.rows if ci < len(r.cells)]
                avg = sum(texts) / max(1, len(texts))
                lens.append(max(6.0, avg) ** 0.75)
            tot = sum(lens); TW = 8674
            widths = [max(1050, int(TW * l / tot)) for l in lens]
            lay = OxmlElement('w:tblLayout'); lay.set(qn('w:type'), 'fixed'); pr.append(lay)
            grid = t._tbl.tblGrid
            for gc, wd in zip(grid.findall(qn('w:gridCol')), widths): gc.set(qn('w:w'), str(wd))
            for row in t.rows:
                for cell, wd in zip(row.cells, widths):
                    tcpr = cell._tc.get_or_add_tcPr()
                    for e in tcpr.findall(qn('w:tcW')): tcpr.remove(e)
                    cw = OxmlElement('w:tcW'); cw.set(qn('w:w'), str(wd)); cw.set(qn('w:type'), 'dxa'); tcpr.insert(0, cw)
        for ri, row in enumerate(t.rows):
            trpr = row._tr.get_or_add_trPr()
            if trpr.find(qn('w:cantSplit')) is None: trpr.append(OxmlElement('w:cantSplit'))
            if ri == 0 and trpr.find(qn('w:tblHeader')) is None: trpr.append(OxmlElement('w:tblHeader'))
            for cell in row.cells:
                if ri == 0:
                    tcpr = cell._tc.get_or_add_tcPr()
                    for e in tcpr.findall(qn('w:shd')): tcpr.remove(e)
                    sh = OxmlElement('w:shd'); sh.set(qn('w:val'), 'clear'); sh.set(qn('w:color'), 'auto'); sh.set(qn('w:fill'), 'EDEDED'); tcpr.append(sh)
                for p in cell.paragraphs:
                    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
                    pf = p.paragraph_format
                    pf.line_spacing = 1.0; pf.space_after = Pt(1); pf.space_before = Pt(1); pf.left_indent = 0; pf.first_line_indent = 0
                    for r in p.runs:
                        r.font.size = Pt(9.5); r.font.name = FONT
                        if ri == 0: r.bold = True


def restyle(d):
    restyle_styles(d)
    restyle_page(d)
    chapter_openers(d)
    captions(d)
    tables(d)


def fix(path):
    d = docx.Document(path)
    restyle(d)
    pairs = pair_tall_figures(d)
    figs = fit_figures(d)
    j = justify(d)
    d.save(path)
    return {'justified': j, 'figures': figs, 'paired': pairs}


if __name__ == '__main__':
    for f in sys.argv[1:]:
        print(f, fix(f))
