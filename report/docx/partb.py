"""Part B: the report's content only (chapters, tables, figures, equations, references, appendices), no template, header, footer or contents page."""
import re, json, subprocess, os
R = '/home/user/microservice-mapper/report'
B = f'{R}/docx/build'
t = open(f'{B}/body.tex').read()
labels = json.load(open(f'{B}/labels.json'))
t = re.sub(r'@@(?:ALG|LST):([^@]+)@@', lambda m: labels.get(m.group(1), '?'), t)
t = re.sub(r'\\qquad \\text\{@@EQ([A-Z0-9.]+)@@\}', r'\\qquad (\1)', t)
t = t.replace('\\section*{@@APPENDICES@@}', '')
t = re.sub(r'@@FIGCAP:([^@]*)@@\s*', lambda m: '\\textbf{Figure ' + m.group(1) + ':} ', t)
t = re.sub(r'\\chapter\{@@REFS@@\}', r'\\chapter*{References}', t)
# number chapters, sections, subsections and captions by hand so the numbers match the report
out = []; chap = 0; sec = sub = 0; app = 0; fig = {}; tab = {}
cur = ''
env = []
for ln in t.split('\n'):
    m = re.match(r'\\chapter(?:\[[^\]]*\])?\{@@APP@@(.*)\}', ln)
    if m:
        L = 'ABC'[app]; app += 1; cur = L; sec = sub = 0
        out.append(f'\\chapter*{{Appendix {L}: {m.group(1)}}}'); continue
    m = re.match(r'\\chapter(?:\[[^\]]*\])?\{(.*)\}$', ln)
    if m and '@@' not in ln and not ln.startswith('\\chapter*'):
        chap += 1; cur = str(chap); sec = sub = 0
        out.append(f'\\chapter*{{{chap}. {m.group(1)}}}'); continue
    m = re.match(r'\\section\{(.*)\}$', ln)
    if m: sec += 1; sub = 0; out.append(f'\\section*{{{cur}.{sec} {m.group(1)}}}'); continue
    m = re.match(r'\\subsection\{(.*)\}$', ln)
    if m: sub += 1; out.append(f'\\subsection*{{{cur}.{sec}.{sub} {m.group(1)}}}'); continue
    if ln.startswith('\\begin{figure}'): fig[cur] = fig.get(cur, 0) + 1; env.append(('Figure', f'{cur}.{fig[cur]}'))
    if ln.startswith('\\begin{table}'): tab[cur] = tab.get(cur, 0) + 1; env.append(('Table', f'{cur}.{tab[cur]}'))
    if '\\caption' in ln and env:
        kind, num = env[-1]
        ln = re.sub(r'\\caption(?:\[[^\]]*\])?\{', lambda mm: f'\\caption{{{kind} {num}: ', ln, count=1)
    if ln.startswith('\\end{figure}') or ln.startswith('\\end{table}'):
        if env: env.pop()
    out.append(ln)
t = '\n'.join(out)
open(f'{B}/partb.tex', 'w').write('\\documentclass{report}\\begin{document}\n' + t + '\n\\end{document}')
subprocess.run(['pandoc', f'{B}/partb.tex', '-f', 'latex+raw_tex', '-t', 'docx', '-o', f'{B}/partb_raw.docx'], check=True)
import postb; print('format', postb.fix(f'{B}/partb_raw.docx'))
print('chapters', chap, 'figures', sum(fig.values()), 'tables', sum(tab.values()))
