// Engine tests: node --test tests/engine.test.js   (Node 20+, no dependencies)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src', 'engine.js');
const E = require(SRC);
const init = (t, o) => E.initialsFrom(t, o);

test('engine.js can be inlined into a script tag and runs without a DOM', () => {
  const code = fs.readFileSync(SRC, 'utf8');
  assert.ok(!/<\/script/i.test(code) && !code.includes('<!--'), 'would break an inline <script>');
  assert.ok(!code.includes('/*__'), 'would trip the build placeholder check');
  assert.ok(!/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|document\.cookie|EventSource/.test(code), 'network or cookie API');
  assert.ok(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(code), 'external URL');
  const ctx = vm.createContext({ Intl, console });
  vm.runInContext(code, ctx);
  assert.equal(typeof ctx.AvatarEngine.render, 'function');
});

test('initials: names', () => {
  const cases = [
    ['Jan de Vries', 'JV'], ['Jan van der Berg', 'JB'], ['John Doe', 'JD'], ['jan jansen', 'JJ'],
    ['Anne-Marie Smit', 'AS'], ['Jan Willem Jansen', 'JJ'], ['Mary Jane Watson-Parker', 'MW'],
    ['  Ada   Lovelace  ', 'AL'], ['van Gogh', 'GO'], ['Vincent van Gogh', 'VG'], ['(John) Doe', 'JD'],
    ['Élodie Ça', 'ÉÇ'], ['Zoë', 'ZO'], ['O\u2019Neil Sam', 'OS'], ['Jan & Piet', 'JP'],
  ];
  for (const [t, want] of cases) assert.equal(init(t), want, t);
});

test('initials: no space = used as is, truncated', () => {
  assert.equal(init('jd'), 'JD');
  assert.equal(init('Madonna'), 'MA');
  assert.equal(init('ABCDEF', { length: 4 }), 'ABCD');
  assert.equal(init('ab', { length: 1 }), 'A');
  assert.equal(init('123'), '12');
});

test('initials: length 1-4 for names, clamped outside', () => {
  const n = 'Jan Willem Pieter Klaas Jansen';
  assert.equal(init(n, { length: 1 }), 'J');
  assert.equal(init(n, { length: 2 }), 'JJ');
  assert.equal(init(n, { length: 3 }), 'JWJ');
  assert.equal(init(n, { length: 4 }), 'JWPJ');
  assert.equal(init(n, { length: 9 }), 'JWPJ');
  assert.equal(init(n, { length: 0 }), 'J');
  assert.equal(init(n, { length: 'x' }), 'JJ');
  assert.equal(init('Jan Piet', { length: 4 }), 'JP');
});

test('initials: derive modes and uppercase', () => {
  assert.equal(init('ab cd', { derive: 'asis' }), 'AB');
  assert.equal(init('Madonna Louise', { derive: 'asis' }), 'MA');
  assert.equal(init('jan de vries', { derive: 'name' }), 'JV');
  assert.equal(init('jan de vries', { uppercase: false }), 'jv');
  assert.equal(init('stra\u00dfe', { length: 4 }), 'STRA');
  assert.ok(E.graphemes(init('\u00dfa', { length: 1 })).length <= 1);
});

test('initials: graphemes are never cut in half', () => {
  assert.equal(init('\u674e\u5c0f\u9f8d'), '\u674e\u5c0f');
  const fam = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  assert.equal(E.graphemes(fam).length, 1);
  assert.equal(init(fam + 'x', { length: 1 }), fam);
  assert.equal(init('e\u0301a', { length: 1 }), '\u00c9'.normalize('NFD'));   // e + combining acute stays one letter
  assert.equal(E.pickEmoji('hi \u{1F98A}\u{1F680}'), '\u{1F98A}');
  assert.equal(E.pickEmoji('\u{1F1F3}\u{1F1F1}'), '\u{1F1F3}\u{1F1F1}');
  assert.equal(E.pickEmoji('abc'), 'a');
  assert.equal(E.pickEmoji(''), '');
});

test('initials: empty and junk input', () => {
  for (const t of ['', '   ', null, undefined, '\u0000\u0001', '--', '&&']) assert.doesNotThrow(() => init(t));
  assert.equal(init(''), '');
  assert.equal(init(null), '');
  assert.equal(init('\u202eJan\u202c Doe'), 'JD');
});

test('normalize: clamps, coerces, falls back', () => {
  const w = [];
  const o = E.normalize({ size: 5000, height: -3, fontSize: '55', length: 99, background: 'f00', color: 'zzz', bold: '1', italic: 'false', shape: 'hexagon', evil: 1 }, w);
  assert.equal(o.size, 1024); assert.equal(o.height, 16); assert.equal(o.fontSize, 55); assert.equal(o.length, 4);
  assert.equal(o.background, '#ff0000'); assert.equal(o.color, E.DEFAULTS.color);
  assert.equal(o.bold, true); assert.equal(o.italic, false); assert.equal(o.shape, 'rounded');
  assert.ok(!('evil' in o));
  assert.ok(w.length >= 3);
  assert.deepEqual(E.normalize(null), E.DEFAULTS);
  assert.deepEqual(E.normalize('x'), E.DEFAULTS);
  assert.equal(E.normalize({ size: NaN }).size, E.DEFAULTS.size);
  assert.equal(E.normalize({ background: '#ABCDEF' }).background, '#abcdef');
});

test('render: shapes and sizes', () => {
  const r = E.render({ shape: 'rounded', size: 100 });
  assert.equal(r.width, 100); assert.equal(r.height, 100);
  assert.match(r.svg, /<circle cx="50" cy="50" r="50"/);
  const s = E.render({ shape: 'square', size: 64 });
  assert.match(s.svg, /<rect width="64" height="64"/);
  const q = E.render({ shape: 'rectangle', size: 300, height: 100 });
  assert.equal(q.width, 300); assert.equal(q.height, 100);
  assert.match(q.svg, /viewBox="0 0 300 100"/);
  assert.equal(E.render({ shape: 'square', size: 100, height: 20 }).height, 100, 'height only applies to rectangle');
});

test('render: styles', () => {
  const r = E.render({ text: 'Jan Doe', bold: true, italic: true, underline: true, color: '#112233', background: '#445566' }).svg;
  assert.match(r, /font-weight="700"/); assert.match(r, /font-style="italic"/);
  assert.match(r, /<rect x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" fill="#112233"\/>/, 'underline bar');
  assert.doesNotMatch(r, /text-decoration/);
  assert.match(r, /fill="#112233"/); assert.match(r, /fill="#445566"/);
  const p = E.render({ text: 'Jan Doe' }).svg;
  assert.match(p, /font-weight="400"/); assert.doesNotMatch(p, /font-style|text-decoration/);
  assert.equal((p.match(/<rect/g) || []).length, 0, 'no bar without underline');
  assert.equal((E.render({ text: 'Jan Doe', underline: true, mode: 'emoji' }).svg.match(/<rect/g) || []).length, 0, 'no bar for emoji');
  assert.match(p, />JD<\/text>/);
  assert.match(E.render({ text: 'jan doe', uppercase: false }).svg, />jd<\/text>/);
});

test('render: emoji mode ignores text styles and uses the emoji font', () => {
  const r = E.render({ mode: 'emoji', emoji: '\u{1F680}', bold: true, underline: true, italic: true });
  assert.match(r.svg, /Noto Color Emoji/);
  assert.doesNotMatch(r.svg, /font-weight|text-decoration|font-style/);
  assert.equal(r.text, '\u{1F680}');
  const a = E.render({ mode: 'emoji', emoji: '\u{1F680}', size: 200, emojiSize: 50 }).fontSize;
  const b = E.render({ mode: 'emoji', emoji: '\u{1F680}', size: 200, emojiSize: 30 }).fontSize;
  assert.ok(a > b);
  assert.equal(E.render({ mode: 'emoji', emoji: '' }).text, '');
});

test('render: empty text gives the shape only', () => {
  const r = E.render({ text: '' });
  assert.doesNotMatch(r.svg, /<text/);
  assert.match(r.svg, /<circle/);
});

test('render: markup in the text is escaped, SVG stays one element tree', () => {
  const evil = '"><script>alert(1)</script>&\'';
  const r = E.render({ text: evil, derive: 'asis', length: 4, uppercase: false });
  assert.doesNotMatch(r.svg, /<script/i);
  assert.equal((r.svg.match(/<svg/g) || []).length, 1);
  assert.match(r.svg, /&quot;&gt;&lt;/);
  const e = E.render({ mode: 'emoji', emoji: '<b>' });
  assert.doesNotMatch(e.svg, /<b>/);
});

test('render: deterministic', () => {
  const o = { text: 'Ada Lovelace', bold: true, shape: 'square', size: 321 };
  assert.equal(E.render(o).svg, E.render(o).svg);
});

// ---- auto-fit: the text never leaves the shape --------------------------------------------------------------
const WORDS = ['WWWW', 'MMMM', 'ABCD', 'IIII', '\u674e\u5c0f\u9f8d\u8eab', 'Wim Wijnand Wouters Willemsen', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'];
const m = (text, st) => E.estimateWidth(text, st);

test('autoFit keeps every shape/length/size combination inside the safe box', () => {
  let n = 0;
  for (const shape of ['rounded', 'square', 'rectangle'])
    for (const length of [1, 2, 3, 4])
      for (const size of [16, 64, 256, 1024])
        for (const fontSize of [42, 100])
          for (const text of WORDS) {
            const o = { shape, length, size, height: Math.max(16, Math.round(size / 3)), fontSize, text, bold: true, derive: 'asis' };
            const r = E.render(o, m);
            const st = { fontSize: r.fontSize, bold: true, italic: false };
            const width = m(r.text, st);
            assert.ok(width <= r.maxWidth + 0.51, `${shape} L${length} S${size} F${fontSize} ${text}: ${width} > ${r.maxWidth}`);
            assert.ok(r.fontSize <= (fontSize / 100) * Math.min(r.width, r.height) + 0.01);
            assert.equal(r.overflow, false);
            n++;
          }
  assert.equal(n, 3 * 4 * 4 * 2 * WORDS.length);
});

test('autoFit off: text keeps its size and overflow is reported', () => {
  const big = E.render({ text: 'WWWW', derive: 'asis', length: 4, fontSize: 100, size: 100, autoFit: false, bold: true }, m);
  assert.equal(big.fontSize, 100); assert.equal(big.overflow, true); assert.equal(big.fitted, false);
  const fit = E.render({ text: 'WWWW', derive: 'asis', length: 4, fontSize: 100, size: 100, autoFit: true, bold: true }, m);
  assert.ok(fit.fontSize < 100); assert.equal(fit.fitted, true);
  const small = E.render({ text: 'JD', fontSize: 30, size: 200 }, m);
  assert.equal(small.fitted, false); assert.equal(small.overflow, false);
});

test('shorter text is not shrunk', () => {
  const r = E.render({ text: 'JD', size: 256, fontSize: 40 }, m);
  assert.equal(r.fontSize, 102.4);
});

// ---- colour -------------------------------------------------------------------------------------------------
test('contrast and colours', () => {
  assert.equal(E.contrast('#ffffff', '#000000'), 21);
  assert.equal(E.contrast('#fff', '#fff'), 1);
  assert.ok(Math.abs(E.contrast('#777777', '#ffffff') - 4.48) < 0.02);
  assert.equal(E.pickTextColor('#000000'), '#ffffff');
  assert.equal(E.pickTextColor('#ffffff'), '#0d1424');
  const a = E.colorFromText('Jan Jansen'), b = E.colorFromText('  jan jansen ');
  assert.deepEqual(a, b);
  assert.match(a.background, /^#[0-9a-f]{6}$/);
  assert.notDeepEqual(E.colorFromText('Jan'), E.colorFromText('Piet'));
  for (const n of ['a', 'b', 'Jan', 'Piet', '\u674e', 'x'.repeat(50), '']) assert.ok(E.contrast('#ffffff', E.colorFromText(n).background) >= 4.5, n);
  let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 200; i++) { const c = E.randomColors(rng); assert.match(c.background, /^#[0-9a-f]{6}$/); assert.ok(E.contrast(c.color, c.background) >= 3); }
});

// ---- share link ---------------------------------------------------------------------------------------------
test('serialize/parse round trip, defaults omitted', () => {
  assert.equal(E.serialize({}), '');
  assert.equal(E.serialize(E.DEFAULTS), '');
  const o = E.normalize({ text: 'Ada & Bob =x', shape: 'rectangle', size: 400, height: 90, bold: true, underline: true, uppercase: false, background: '#112233', mode: 'emoji', emoji: '\u{1F680}', format: 'svg', autoFit: false });
  const s = E.serialize(o);
  assert.ok(!s.includes(' ') && !s.includes('#'));
  assert.deepEqual(E.parse(s), o);
  assert.deepEqual(E.parse('#' + s), o);
  assert.deepEqual(E.parse('?' + s), o);
});

test('parse: hostile and broken input', () => {
  assert.deepEqual(E.parse(''), E.DEFAULTS);
  assert.deepEqual(E.parse('%E0%A4%A'), E.DEFAULTS);
  assert.equal(E.parse('size=99999&length=-5&__proto__=x&constructor=y').size, 1024);
  assert.equal(E.parse('size=99999&length=-5').length, 1);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(E.parse('background=%3Cscript%3E').background, E.DEFAULTS.background);
  assert.equal(E.parse('text=' + 'a'.repeat(5000)).text.length, 200);
});

// ---- fuzz: render never throws and always yields one svg ---------------------------------------------------------
test('fuzz: random options never throw', () => {
  let seed = 42; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pool = ['a', 'Z', ' ', '-', '\u00df', '\u674e', '\u{1F468}\u200D\u{1F469}', '\u{1F98A}', '<', '&', '"', "'", '\u0301', '\u202e', '\u0000', '\ud800', 'x\ty'];
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  for (let i = 0; i < 600; i++) {
    let t = ''; for (let k = Math.floor(rnd() * 12); k > 0; k--) t += pick(pool);
    const o = { text: t, emoji: t, mode: pick(['initials', 'emoji', 'bogus']), shape: pick(['rounded', 'square', 'rectangle']),
      size: Math.floor(rnd() * 1200) - 50, height: Math.floor(rnd() * 1200) - 50, length: Math.floor(rnd() * 8) - 2,
      fontSize: Math.floor(rnd() * 150), emojiSize: Math.floor(rnd() * 150), derive: pick(['auto', 'name', 'asis']),
      bold: rnd() > 0.5, italic: rnd() > 0.5, underline: rnd() > 0.5, uppercase: rnd() > 0.5, autoFit: rnd() > 0.3 };
    const r = E.render(o, m);
    assert.equal((r.svg.match(/<svg /g) || []).length, 1);
    assert.ok(r.svg.startsWith('<svg ') && r.svg.endsWith('</svg>'));
    assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(r.svg));
    assert.ok(r.width >= 16 && r.width <= 1024 && r.height >= 16 && r.height <= 1024);
    assert.ok(isFinite(r.fontSize) && r.fontSize >= 1);
  }
});

test('file names are safe', () => {
  assert.equal(E.fileName({ text: 'JD', width: 256, height: 256 }, 'png'), 'avatar-JD-256.png');
  assert.equal(E.fileName({ text: '', width: 64, height: 32 }, 'svg'), 'avatar-avatar-64x32.svg');
  assert.equal(E.fileName({ text: '../../etc', width: 8, height: 8 }, 'png'), 'avatar-etc-8.png');
});

// ---- ink-box fitting (used when the browser can report the real glyph bounds)
// A fake measurer: every letter is 0.6 em wide; ink reaches `descent` em below the baseline.
const fake = (descent) => { const m = (t, st) => [...t].length * 0.6 * st.fontSize; m.ink = (t, st) => ({ left: m(t, st) / 2, right: m(t, st) / 2, ascent: 0.72 * st.fontSize, descent: descent * st.fontSize }); return m; };
const fsOf = (o, m) => E.render(Object.assign({ text: 'QQ', derive: 'asis', length: 2, fontSize: 100 }, o), m).fontSize;

test('ink fit: a descender (Q tail) makes the text smaller than one without', () => {
  // the painted box is centred, so in a square that is limited by the width a tail changes nothing; elsewhere the box is taller
  for (const shape of ['rounded', 'square', 'rectangle']) {
    const o = { shape, size: 200, height: 100 };
    const tail = fsOf(o, fake(0.25)), none = fsOf(o, fake(0));
    if (shape === 'square') assert.ok(tail <= none, shape); else assert.ok(tail < none, shape + ': descender should shrink the text');
  }
});

test('ink fit: the painted box stays inside the shape (circle: corners within the radius)', () => {
  const m = fake(0.25);
  for (const size of [64, 256, 1000]) for (const underline of [false, true]) {
    const r = E.render({ text: 'WWWW', derive: 'asis', length: 4, shape: 'rounded', size, fontSize: 100, underline }, m);
    // letters 0.72 em up and 0.25 em down; the bar (0.07 em thick) starts 0.06 em under the lowest ink; the whole box is centred
    const fs = r.fontSize, half = m('WWWW', { fontSize: fs }) / 2, down = underline ? 0.25 + 0.06 + 0.07 : 0.25, hh = (0.72 + down) / 2 * fs;
    assert.ok(Math.hypot(half, hh) <= size / 2 * 0.92 + 0.5, `size ${size} underline ${underline}`);
  }
});

test('ink fit: CJK uses the ink box like any text, emoji keeps the estimate', () => {
  const m = fake(0.25), plain = (t, o) => E.render(Object.assign({ text: t, derive: 'asis', length: 4, size: 100, fontSize: 100 }, o), m).fontSize;
  const noInk = (t, st) => m(t, st);
  assert.equal(plain('李小', {}), plain('QQ', {}));                  // same glyph count and ink: same fit
  assert.notEqual(plain('李小', {}), E.render({ text: '李小', derive: 'asis', length: 4, size: 100, fontSize: 100 }, noInk).fontSize, 'CJK takes the ink fit, not the estimate');
  assert.equal(E.render({ mode: 'emoji', emoji: '🦊', size: 100, emojiSize: 100 }, m).fontSize, E.render({ mode: 'emoji', emoji: '🦊', size: 100, emojiSize: 100 }, noInk).fontSize);
});

test('ink fit: without ink information (Node, old browsers) the estimate is used and nothing throws', () => {
  const r = E.render({ text: 'Jan de Vries', shape: 'rounded', size: 128 });
  assert.ok(r.fontSize > 0 && r.svg.startsWith('<svg'));
});

// ---- placement: numeric x/y in the SVG (no dy in em), centred painted box, underline clear of tails
const svgNum = (svg, re) => { const m = re.exec(svg); assert.ok(m, String(re)); return m.slice(1).map(Number); };

test('svg text has numeric x and y and no dy offset', () => {
  for (const o of [{ text: 'JD' }, { text: 'JD', underline: true }, { mode: 'emoji' }, { text: 'JD', shape: 'rectangle', height: 90 }]) {
    const svg = E.render(o).svg;
    assert.doesNotMatch(svg, / dy="/);
    assert.match(svg, /<text x="[\d.]+" y="[\d.]+" text-anchor="middle"/);
  }
});

test('placement: with an ink box the painted box (letters and bar) is centred in every shape', () => {
  const m = fake(0.25);
  for (const shape of ['rounded', 'square', 'rectangle']) for (const underline of [false, true]) {
    const r = E.render({ text: 'QQ', derive: 'asis', length: 2, shape, size: 200, height: 100, underline, fontSize: 40 }, m);
    const [x, y] = svgNum(r.svg, /<text x="([\d.]+)" y="([\d.]+)"/), fs = r.fontSize;
    const down = underline ? 0.25 + 0.06 + 0.07 : 0.25;
    const top = y - 0.72 * fs, bottom = y + down * fs, mid = (top + bottom) / 2;
    assert.ok(Math.abs(mid - r.height / 2) < 0.02, `${shape} underline ${underline}: vertical centre ${mid} of ${r.height}`);
    assert.ok(Math.abs(x - r.width / 2) < 0.02, `${shape}: symmetric ink stays on the middle line`);
  }
});

test('placement: asymmetric ink (italic overhang, side bearings) moves the anchor, not the ink centre', () => {
  const m = (t, st) => [...t].length * 0.6 * st.fontSize;
  m.ink = (t, st) => ({ left: 0.1 * st.fontSize, right: 0.7 * st.fontSize, ascent: 0.72 * st.fontSize, descent: 0 });   // ink sits right of the anchor
  const r = E.render({ text: 'J', derive: 'asis', size: 200, fontSize: 40 }, m);
  const [x] = svgNum(r.svg, /<text x="([\d.]+)"/);
  assert.ok(Math.abs(x + (0.7 - 0.1) / 2 * r.fontSize - 100) < 0.02, 'ink centre = middle of the avatar');
  assert.ok(x < 100, 'anchor moved to the left');
});

test('underline: the bar starts under the Q tail / J hook instead of through it', () => {
  const bar = (descent, text) => { const m = fake(descent), r = E.render({ text, derive: 'asis', length: 2, size: 256, fontSize: 40, underline: true }, m);
    const [, y] = svgNum(r.svg, /<text x="([\d.]+)" y="([\d.]+)"/), [, by] = svgNum(r.svg, /<rect x="([^"]+)" y="([^"]+)"/); return { gap: by - y, fs: r.fontSize, descent: descent * r.fontSize }; };
  const none = bar(0, 'AB'), tail = bar(0.22, 'QJ');
  assert.ok(Math.abs(none.gap - 0.1 * none.fs) < 0.02, 'flat letters: bar 0.1 em under the baseline as before');
  assert.ok(tail.gap >= tail.descent + 0.05 * tail.fs, `tail ${tail.descent}: bar at ${tail.gap}`);
});

test('underline without ink information: letters with tails push the bar down too', () => {
  const gap = (text) => { const r = E.render({ text, derive: 'asis', length: 2, size: 256, fontSize: 40, underline: true }); const [, y] = svgNum(r.svg, /<text x="([\d.]+)" y="([\d.]+)"/), [, by] = svgNum(r.svg, /<rect x="([^"]+)" y="([^"]+)"/); return (by - y) / r.fontSize; };
  assert.ok(gap('QJ') > gap('AB') + 0.15);
});
