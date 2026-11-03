"""Step 3: fill the contents / figure / table lists with real page numbers (render with LibreOffice, read the footers)."""
import copy, json, os, re, subprocess, sys
import docx
from docx.text.paragraph import Paragraph
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); B = f'{R}/docx/build'
idx = json.load(open(f'{B}/index.json'))
D = docx.Document(f'{B}/stage1.docx')
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'

def short(c):
    c = re.sub(r'\s+', ' ', c).strip()
    first = re.split(r'(?<=[a-z\)])\.\s', c)[0].rstrip('.')
    if len(first) > 66:   # shorten at a natural break, never mid-phrase with an ellipsis
        for sep in (': ', '; ', ' (', ', ', ' of ', ' for ', ' and '):
            cut = first[:66].rfind(sep)
            if cut > 16: first = first[:cut]; break
        else: first = first[:66].rsplit(' ', 1)[0]
    if first.count('(') > first.count(')'): first = first[:first.rindex('(')]   # never leave an open bracket
    return first.rstrip(' ,;:')

# ---------------------------------------------------------------- one page geometry for every section
# The department template's front-matter sections each carry their own page size and margins (the cover is
# larger than A4, the declaration section has 1 cm margins), so each page border sat somewhere else and tables
# sized for one section overflowed another. Put every section on A4 with the body's margins and fit every
# table to that text width.
from docx.shared import Pt
from docx.oxml import OxmlElement
from docx.enum.text import WD_ALIGN_PARAGRAPH
TEXT_W = 11906 - 1800 - 1440
def q(tag): return W + tag
def normalize_geometry():
    for sp in D.element.body.iter(q('sectPr')):
        sz = sp.find(q('pgSz')); sz.set(q('w'), '11906'); sz.set(q('h'), '16838')
        for k in list(sz.attrib):
            if k.endswith('}orient'): del sz.attrib[k]
        mar = sp.find(q('pgMar'))
        for k_, v_ in (('left', 1800), ('right', 1440), ('top', 1080), ('bottom', 1080)): mar.set(q(k_), str(v_))
        # borders measured from the page edge, so every section draws its frame in the same place whether
        # or not it has a footer
        pgb = sp.find(q('pgBorders'))
        if pgb is not None:
            pgb.set(q('offsetFrom'), 'page')
            for side in pgb: side.set(q('space'), '24')
        cols = sp.find(q('cols'))
        cs = cols.findall(q('col')) if cols is not None else []
        if len(cs) == 3:
            for c_, (w_, gap) in zip(cs, [(3333, 200), (1600, 200), (3333, None)]):
                c_.set(q('w'), str(w_))
                if gap is not None: c_.set(q('space'), str(gap))
    body = D.element.body
    stop = next(k for k in body.iterchildren() if k.tag == q('p') and Paragraph(k, D).text.strip() == 'CHAPTER 1')
    before_abstract = True; past_cover_logo = False
    for k in body.iterchildren():
        if k is stop: break
        if k.tag == q('tbl'): fit_table(k)
        if k.tag == q('p'):
            p_ = Paragraph(k, D)
            if p_.text.strip() == 'ABSTRACT': before_abstract = False
            if p_.text.strip() == 'PROJECT REPORT': past_cover_logo = True   # the cover logo is anchored above this line
            front_paragraph(p_, before_abstract and past_cover_logo)
    # every front-matter page starts with its heading; explicit page-break lines would add blank pages, and an
    # empty line just before a heading (or holding a section break) must not spill onto a page of its own
    heads = ('DECLARATION', 'ACKNOWLEDGEMENTS', 'ABSTRACT', 'TABLE OF CONTENTS', 'LIST OF FIGURES', 'LIST OF TABLES', 'ABBREVIATIONS AND NOTATIONS')
    kids = []
    for k in body.iterchildren():
        if k is stop: break
        kids.append(k)
    for k in kids:
        if k.tag == q('p') and 'w:type="page"' in k.xml and not Paragraph(k, D).text.strip() and 'w:sectPr' not in k.xml:
            body.remove(k)
    kids = [k for k in kids if k.getparent() is not None]
    for i, k in enumerate(kids):
        if k.tag != q('p'): continue
        t_ = Paragraph(k, D).text.strip()
        # a heading right after a section break already starts a page (the break is a next-page break)
        prev_is_break = i > 0 and kids[i - 1].tag == q('p') and 'w:sectPr' in kids[i - 1].xml
        if t_ in heads: Paragraph(k, D).paragraph_format.page_break_before = not prev_is_break
        nxt = kids[i + 1] if i + 1 < len(kids) else None
        nt = Paragraph(nxt, D).text.strip() if nxt is not None and nxt.tag == q('p') else ''
    # walk back from each heading or section break over the empty lines just before it
    for i, k in enumerate(kids):
        if k.tag != q('p'): continue
        t_ = Paragraph(k, D).text.strip()
        if t_ in heads or 'w:sectPr' in k.xml:
            j = i - 1 if t_ in heads else i
            while j >= 0 and kids[j].tag == q('p') and not Paragraph(kids[j], D).text.strip() and 'w:drawing' not in kids[j].xml:
                tiny(Paragraph(kids[j], D)); j -= 1
def fit_table(tbl):
    grid = tbl.find(q('tblGrid')); gcs = grid.findall(q('gridCol'))
    widths = [int(g.get(q('w'))) for g in gcs]; tot = sum(widths)
    if tot <= TEXT_W and len(gcs) < 3: return
    k = TEXT_W / tot if tot > TEXT_W else 1.0
    new = [int(w_ * k) for w_ in widths]
    for g, w_ in zip(gcs, new): g.set(q('w'), str(w_))
    pr = tbl.find(q('tblPr'))
    for tag in ('tblpPr', 'tblOverlap'): 
        for e in pr.findall(q(tag)): pr.remove(e)
    if len(new) == 3 and sum(widths) > 9000:   # contents / figure / table lists: narrow number columns, wide title
        new = [1500, TEXT_W - 1500 - 1350, 1350]
        for g, w_ in zip(gcs, new): g.set(q('w'), str(w_))
        for tr_ in tbl.findall(q('tr'))[1:]:   # rows only as tall as their text, so each list fits one page
            for h_ in tr_.iter(q('trHeight')):
                h_.set(q('val'), '560' if 'CONTENTS' in ''.join(tbl.itertext()) else '330'); h_.set(q('hRule'), 'atLeast')
            for rp in tr_.iter(q('rPr')):
                for z in rp.findall(q('sz')): z.set(q('val'), '24' if 'CONTENTS' in ''.join(tbl.itertext()) else '20')
        for cp in tbl.iter(q('p')):
            pf = Paragraph(cp, D).paragraph_format; pf.line_spacing = 1.0; pf.space_before = Pt(1); pf.space_after = Pt(1)
            pf.left_indent = 0; pf.right_indent = 0; pf.first_line_indent = 0
    for tag in ('tblW', 'tblInd', 'jc'):
        for e in pr.findall(q(tag)): pr.remove(e)
    tw = OxmlElement('w:tblW'); tw.set(q('w'), str(sum(new))); tw.set(q('type'), 'dxa'); pr.append(tw)
    jc = OxmlElement('w:jc'); jc.set(q('val'), 'center'); pr.append(jc)
    for tr in tbl.findall(q('tr')):
        for tc, w_ in zip(tr.findall(q('tc')), new):
            tcpr = tc.find(q('tcPr'))
            if tcpr is None: tcpr = OxmlElement('w:tcPr'); tc.insert(0, tcpr)
            for e in tcpr.findall(q('tcW')) + tcpr.findall(q('vAlign')): tcpr.remove(e)
            cw = OxmlElement('w:tcW'); cw.set(q('w'), str(w_)); cw.set(q('type'), 'dxa'); tcpr.insert(0, cw)
            va = OxmlElement('w:vAlign'); va.set(q('val'), 'center'); tcpr.append(va)
def tiny(p):
    for r in p.runs: r.font.size = Pt(1)
    pf = p.paragraph_format; pf.space_before = Pt(0); pf.space_after = Pt(0); pf.line_spacing = Pt(1)
def front_paragraph(p, squeeze):
    t = p.text.strip()
    # cover, certificate, declaration and acknowledgements were spaced with runs of empty 14 pt lines for a
    # taller page; smaller empty lines keep the same layout on A4 without spilling onto an extra page
    if squeeze and not t and 'w:drawing' not in p._p.xml and 'w:sectPr' not in p._p.xml and 'w:br' not in p._p.xml:
        for r in p.runs: r.font.size = Pt(7)
        rpr = p._p.get_or_add_pPr()
        m = rpr.find(q('rPr'))
        if m is None: m = OxmlElement('w:rPr'); rpr.append(m)
        for e in m.findall(q('sz')): m.remove(e)
        sz = OxmlElement('w:sz'); sz.set(q('val'), '14'); m.append(sz)
        sp = rpr.find(q('spacing'))
        if sp is not None and sp.get(q('lineRule')) == 'exact': sp.set(q('line'), '160')
    if t == 'MANGALORE INSTITUTE OF TECHNOLOGY & ENGINEERING':   # institute line: no negative indent, fits inside the border
        pf = p.paragraph_format; pf.left_indent = 0; pf.right_indent = 0; pf.first_line_indent = 0
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for r in p.runs: r.font.size = Pt(13.5)
normalize_geometry()

def tables():
    ts = {}
    for t in D.tables:
        if len(t.rows[0].cells) < 3: continue
        h = t.rows[0].cells[0].text.strip().lower()
        if h.startswith('sr'):
            second = t.rows[0].cells[1].text.strip().upper()
            ts[second.split()[0]] = t
    return ts
TS = tables()      # keys: CONTENTS, TITLE (figures first, tables second)
toc = TS['CONTENTS']
lists = [t for t in D.tables if len(t.rows[0].cells) > 1 and t.rows[0].cells[1].text.strip().upper() == 'TITLE']
lof, lot = lists[0], lists[1]

def small_rows(table):
    for tr_ in table._tbl.findall(W + 'tr')[1:]:
        for tc in tr_.findall(W + 'tc'):
            for p in tc.findall(W + 'p'):
                for r in Paragraph(p, D).runs: r.font.size = Pt(12 if 'CONTENTS' in ''.join(table._tbl.itertext()) else 10)

def fill(table, rows, pages):
    tmpl = copy.deepcopy(table.rows[1]._tr)
    for r in list(table.rows)[1:]: table._tbl.remove(r._tr)
    for (a, b), pg in zip(rows, pages):
        tr = copy.deepcopy(tmpl); table._tbl.append(tr)
        cells = tr.findall(W + 'tc')
        for tc, text in zip(cells, (a, b, pg)):
            ps = tc.findall(W + 'p')
            for extra in ps[1:]: tc.remove(extra)
            p = Paragraph(ps[0], D)
            runs = p.runs
            if runs:
                runs[0].text = text
                for r in runs[1:]: r._r.getparent().remove(r._r)
            else:
                p.add_run(text)
    small_rows(table)

toc_rows = []
for n, t in idx['chapters']:
    toc_rows.append((n + '.' if n else '', t))
fig_rows = [(l, short(c)) for l, c in idx['figs']]
tab_rows = [(l, short(c)) for l, c in idx['tabs']]

def render(path):
    subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', B, path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    pdf = os.path.splitext(path)[0] + '.pdf'
    n = int(re.search(r'Pages:\s+(\d+)', subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout).group(1))
    pages = []
    for i in range(1, n + 1):
        pages.append(subprocess.run(['pdftotext', '-f', str(i), '-l', str(i), '-layout', pdf, '-'], capture_output=True, text=True).stdout)
    return pages

def footer_no(txt, i):
    m = re.findall(r'Page (\d+)', txt)
    return m[-1] if m else str(i + 1)

def locate(pages):
    start = next(i for i, t in enumerate(pages) if re.match(r'\s*CHAPTER 1\s*\n', t))
    res = {'chap': [], 'fig': [], 'tab': []}
    for n, t in idx['chapters']:
        for i in range(start, len(pages)):
            first = [ln.strip() for ln in pages[i].split('\n') if ln.strip()]
            if not first: continue
            key = f'CHAPTER {n}' if n else t.split(':')[0].title() if t.startswith('APPENDIX') else 'References'
            if first[0] == key or (t.startswith('APPENDIX') and first[0].upper().startswith(t.split(':')[0])) :
                res['chap'].append(footer_no(pages[i], i)); break
        else: res['chap'].append('')
    for kind, rows in (('fig', idx['figs']), ('tab', idx['tabs'])):
        pos = start
        for lab, _ in rows:
            for i in range(pos, len(pages)):
                if re.search(r'^\s*' + re.escape(lab) + r':', pages[i], re.M):
                    res[kind].append(footer_no(pages[i], i)); pos = i; break
            else: res[kind].append('')
    return res

fill(toc, toc_rows, [''] * len(toc_rows)); fill(lof, fig_rows, [''] * len(fig_rows)); fill(lot, tab_rows, [''] * len(tab_rows))
D.save(f'{B}/pass1.docx'); pages = render(f'{B}/pass1.docx'); loc = locate(pages)
for _ in range(2):
    fill(toc, toc_rows, loc['chap']); fill(lof, fig_rows, loc['fig']); fill(lot, tab_rows, loc['tab'])
    D.save(f'{B}/pass2.docx'); pages = render(f'{B}/pass2.docx'); new = locate(pages)
    if new == loc: break
    loc = new
out = f'{R}/docx/Project_Report_MITE_format.docx'
D.save(out); print('pages', len(pages), 'saved', out)
print(loc['chap'])
