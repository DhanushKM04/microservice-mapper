#!/usr/bin/env bash
# Render the Mermaid sources in this folder to PDF (and copy the ones the paper uses).
#   MMDC=/path/to/mmdc PUPPETEER_CONFIG=/path/to/puppeteer.json report/diagrams/build_diagrams.sh [name ...]
# Needs @mermaid-js/mermaid-cli and a Chromium; PUPPETEER_CONFIG may set executablePath and --no-sandbox.
set -e
cd "$(dirname "$0")"
MMDC="${MMDC:-$(command -v mmdc)}"; PCFG=""; [ -n "$PUPPETEER_CONFIG" ] && PCFG="-p $PUPPETEER_CONFIG"
names=("$@"); [ ${#names[@]} -eq 0 ] && names=($(ls d_*.mmd | sed 's/\.mmd$//'))
for n in "${names[@]}"; do
  "$MMDC" -i "$n.mmd" -o "$n.pdf" -c mermaid.json $PCFG -b white --pdfFit -q
  cp "$n.pdf" ../../paper/figures/ 2>/dev/null || true
  echo "rendered $n"
done
