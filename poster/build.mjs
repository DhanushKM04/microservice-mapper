// node poster/build.mjs  ->  docs/Poster_26AI06.pdf and docs/Poster_26AI06.png (36 x 24 inches, landscape)
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 3456, height: 2304 } });
await p.goto('file://' + path.join(here, 'poster.html')); await p.waitForTimeout(800);
await p.screenshot({ path: path.join(here, '..', 'docs', 'Poster_26AI06.png') });
await p.pdf({ path: path.join(here, '..', 'docs', 'Poster_26AI06.pdf'), width: '36in', height: '24in', printBackground: true, pageRanges: '1' });
await b.close();
