import re, sys
sys.path.insert(0, '/home/user/microservice-mapper/report/docx/merge')
from split3_text import SECTIONS, CAPTIONS
R = '/home/user/microservice-mapper/report/chapters'
KEEP = re.compile(r'\\begin\{(table|figure)\}')
def apply(fname):
    L = open(f'{R}/{fname}.tex').read().split('\n')
    for (f, head), prose in SECTIONS.items():
        if f != fname: continue
        i = L.index(head)
        j = next(k for k in range(i + 1, len(L)) if re.match(r'\\(section|subsection|chapter)\{', L[k]))
        body = L[i + 1:j]
        keep_head = []
        while body and body[0].startswith('\\label'): keep_head.append(body.pop(0))
        floats = []; k = 0
        while k < len(body):
            m = KEEP.match(body[k])
            if m:
                env = m.group(1); start = k
                while not body[k].startswith('\\end{%s}' % env): k += 1
                floats.append('\n'.join(body[start:k + 1]))
            k += 1
        new = keep_head + [prose.rstrip('\n'), ''] + [x + '\n' for x in floats]
        L[i + 1:j] = new
    s = '\n'.join(L)
    for lab, cap in CAPTIONS.items():
        pat = re.compile(r'(\\caption(?:\[[^\]]*\])?\{)((?:[^{}]|\{[^{}]*\})*)(\}\s*\n?\s*\\label\{' + re.escape(lab) + r'\})')
        s, n = pat.subn(lambda m: m.group(1) + cap + m.group(3), s)
        if fname == 'ch6_results': assert n <= 1, lab
    open(f'{R}/{fname}.tex', 'w').write(s)
for f in ('ch5_implementation', 'ch6_results'): apply(f)
print('applied')
