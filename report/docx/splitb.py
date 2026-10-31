"""Split Part B into four documents of similar size, cutting only at section or subsection headings."""
import re, json, subprocess, os
B = '/home/user/microservice-mapper/report/docx/build'
OUT = '/home/user/microservice-mapper/docs'
t = open(f'{B}/partb.tex').read()
body = t.split('\\begin{document}\n', 1)[1].rsplit('\\end{document}', 1)[0]
units = []; cur = {'title': '(front)', 'lines': [], 'level': 0}
for ln in body.split('\n'):
    m = re.match(r'\\(chapter|section|subsection)\*\{(.*)\}$', ln)
    if m:
        units.append(cur); cur = {'title': m.group(2), 'lines': [ln], 'level': {'chapter': 1, 'section': 2, 'subsection': 3}[m.group(1)]}
    else: cur['lines'].append(ln)
units.append(cur)
def words(lines):
    s = '\n'.join(lines)
    s = re.sub(r'\\begin\{verbatim\}.*?\\end\{verbatim\}', '', s, flags=re.S)
    s = re.sub(r'\\begin\{tabular\}.*?\\end\{tabular\}', '', s, flags=re.S)
    s = re.sub(r'\\[a-zA-Z]+\*?(\[[^\]]*\])?', '', s); s = re.sub(r'\$[^$]*\$|\\\[.*?\\\]', '', s, flags=re.S)
    return len(re.findall(r"[A-Za-z]{2,}", s))
for u in units: u['w'] = words(u['lines'])
units = [u for u in units if u['lines'] and any(l.strip() for l in u['lines'])]
total = sum(u['w'] for u in units)
cuts = []; acc = 0; target = total / 4
for i, u in enumerate(units):
    if len(cuts) < 3 and acc + u['w'] / 2 >= target * (len(cuts) + 1) and u['level'] >= 1 and i > 0:
        cuts.append(i)
    acc += u['w']
# keep the split boundaries the team already received
PINNED = ['4.6.3 A load-aware model of normal', '5.8 Security Considerations', '6.1.12 Cost']
cuts = [next(i for i, u in enumerate(units) if u['title'] == t) for t in PINNED]
parts = []; prev = 0
for c in cuts + [len(units)]:
    parts.append(units[prev:c]); prev = c
# context line: which heading a part continues from
def ctx(i0):
    head = []
    for lvl in (1, 2):
        for u in reversed(units[:i0]):
            if u['level'] == lvl: head.append(u['title']); break
    return head
sheet = ['# Part B split sheet (4 parts)\n', f'About {total} words of prose in total; each part holds roughly {total//4}. Tables, figures, equations and code listings come with the section they belong to.\n']
start = 0
for n, p in enumerate(parts, 1):
    i0 = units.index(p[0]); w = sum(u['w'] for u in p)
    first = p[0]['title']; last = [u['title'] for u in p if u['level'] >= 1][-1]
    note = ''
    if p[0]['level'] == 3:
        c = ctx(i0); note = 'This part continues ' + (c[0] if c else '') + ' (' + (c[1] if len(c) > 1 else '') + '). '
    head = f'\\textbf{{Part B, split {n} of 4}}: from {first} to {last}. {note}Write it in your own words; keep every number, figure and table reference as it is.\n\n'
    tex = '\\documentclass{report}\\begin{document}\n' + head + '\n'.join('\n'.join(u['lines']) for u in p) + '\n\\end{document}'
    f = f'{B}/split{n}.tex'; open(f, 'w').write(tex)
    subprocess.run(['pandoc', f, '-f', 'latex+raw_tex', '-t', 'docx', '-o', f'{OUT}/PartB_Split{n}_of_4.docx'], check=True)
    import postb; postb.fix(f'{OUT}/PartB_Split{n}_of_4.docx')
    heads = [u for u in p if u['level'] in (1, 2)]
    sheet.append(f'## Split {n}: about {w} words\n')
    sheet.append(f'From **{first}** to **{last}**.' + (' ' + note if note else '') + '\n')
    sheet.append('Contains: ' + '; '.join(u['title'] for u in p if u['level'] in (1, 2))[:900] + '\n')
open(f'{OUT}/PartB_split_sheet.md', 'w').write('\n'.join(sheet))
print([sum(u['w'] for u in p) for p in parts], total)
for n, p in enumerate(parts, 1): print(n, p[0]['title'][:50], '->', [u['title'] for u in p if u['level']>=1][-1][:50])
