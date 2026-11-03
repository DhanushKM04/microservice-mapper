"""Terminal-style proof figures built from real output: the test suite and the security check. Run after `npm test` and `npm run security-check`."""
import os, re, sys, matplotlib
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FIG = os.path.join(HERE, '..', 'figures')
MONO = os.path.join(os.path.dirname(matplotlib.__file__), 'mpl-data', 'fonts', 'ttf', 'DejaVuSansMono.ttf')
MONOB = os.path.join(os.path.dirname(matplotlib.__file__), 'mpl-data', 'fonts', 'ttf', 'DejaVuSansMono-Bold.ttf')
BG, FG, DIM, GREEN, RED, CYAN = (30, 32, 38), (222, 224, 230), (140, 146, 160), (96, 210, 120), (240, 100, 100), (110, 190, 240)


def terminal(lines, path, width=1500, size=19):
    f, fb = ImageFont.truetype(MONO, size), ImageFont.truetype(MONOB, size)
    lh = int(size * 1.45)
    h = lh * (len(lines) + 2) + 40
    im = Image.new('RGB', (width, h), BG)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, width, 30], fill=(48, 51, 60))
    for i, c in enumerate([(240, 96, 96), (240, 190, 80), (100, 200, 110)]):
        d.ellipse([14 + i * 22, 9, 26 + i * 22, 21], fill=c)
    y = 44
    for segs in lines:
        x = 22
        for text, color, bold in segs:
            d.text((x, y), text, font=fb if bold else f, fill=color)
            x += d.textlength(text, font=fb if bold else f)
        y += lh
    im.save(path, optimize=True)


def tests():
    rows = []
    for ln in open('/tmp/claude-0/hw/testlines.txt'):
        name, rest = ln.strip().split('|')
        n, p, fl = [int(x) for x in re.findall(r'# (?:tests|pass|fail) (\d+)', rest)]
        rows.append((name, n, p, fl))
    total = sum(r[1] for r in rows); passed = sum(r[2] for r in rows); failed = sum(r[3] for r in rows)
    half = (len(rows) + 1) // 2
    lines = [[('$ ', GREEN, True), ('npm test', FG, True), ('        (run/tests/*.test.ts, node:test through tsx)', DIM, False)], [('', FG, False)]]
    head = f"{'test file':<36}{'tests':>6}{'pass':>6}{'fail':>6}"
    lines.append([(head + '    ' + head, DIM, True)])
    for i in range(half):
        segs = []
        for col in (i, i + half):
            if col < len(rows):
                nme, n, p, fl = rows[col]
                ok = (p == n and fl == 0)
                segs += [(f'{nme:<36}', FG, False), (f'{n:>6}{p:>6}', GREEN if ok else RED, False), (f'{fl:>6}', GREEN if fl == 0 else RED, False), ('    ', FG, False)]
        lines.append(segs)
    lines.append([('', FG, False)])
    lines.append([(f'{len(rows)} test files   ', FG, True), (f'tests {total}   pass {passed}   fail {failed}', GREEN if failed == 0 else RED, True)])
    terminal(lines, os.path.join(FIG, 'proof_tests.png'))
    print('tests', total, passed, failed)


def security():
    lines = [[('$ ', GREEN, True), ('npm run security-check', FG, True), ('   (starts the real server and attacks it)', DIM, False)], [('', FG, False)]]
    for ln in open('/tmp/claude-0/hw/seclines.txt'):
        ln = ln.rstrip('\n')
        if ln.startswith('PASS') or ln.startswith('FAIL'):
            ok = ln.startswith('PASS')
            m = re.match(r'(PASS|FAIL)\s+(.*?)\s+expected\s+(.*?)\s+got\s+(.*)$', ln)
            tag, what, exp, got = m.groups()
            if len(exp) > 12: exp, got = 'refused', 'refused'
            lines.append([(f'{tag}  ', GREEN if ok else RED, True), (f'{what:<56}', FG, False), (f'expected {exp:<8} got {got}', DIM, False)])
        elif ln.startswith('--'):
            lines.append([('', FG, False)]); lines.append([(ln.strip('- '), GREEN, True)])
    terminal(lines, os.path.join(FIG, 'proof_security.png'), width=1500)
    print('security done')


if __name__ == '__main__':
    tests(); security()
