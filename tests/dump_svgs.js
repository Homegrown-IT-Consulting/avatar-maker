// Writes a matrix of rendered SVGs for tests/test_engine_svg.py: node tests/dump_svgs.js OUT_DIR
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const E = require('../src/engine.js');

const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const texts = ['Jan de Vries', 'JD', '"><script>alert(1)</script>&\'', '\u674e\u5c0f\u9f8d', 'Zo\u00eb', '', 'a b'];
const manifest = [];
let i = 0;
for (const mode of ['initials', 'emoji'])
  for (const shape of ['rounded', 'square', 'rectangle'])
    for (const text of texts)
      for (const style of [{}, { bold: true, italic: true, underline: true, uppercase: false }]) {
        const opts = Object.assign({ mode, shape, text, emoji: text || '\u{1F98A}', size: 200, height: 80 }, style);
        const r = E.render(opts, E.estimateWidth);
        const name = `case${String(i++).padStart(3, '0')}.svg`;
        fs.writeFileSync(path.join(out, name), r.svg, 'utf8');
        manifest.push({ file: name, text: r.text, width: r.width, height: r.height, shape, mode });
      }
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest), 'utf8');
