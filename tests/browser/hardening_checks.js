// In-page hardening checks for the BUILT tool (phase 4). One async function expression, same contract as ui_checks.js:
// the runners evaluate it in the page and print {checks, failures}. Runs in Chromium and Firefox.
//   1. PNG pixel checks on what the Download button really produces: size, shape, background, text stays inside
//   2. bad input: hostile share links, hostile text, out-of-range numbers, missing storage and clipboard
//   3. the SVG stays well-formed XML with no script, links or event handlers, whatever the user types
//   4. no uncaught errors, CSP is enforced (positive control), no external requests
async () => {
  const out = { checks: 0, failures: [] };
  const ok = (name, cond, info) => { out.checks++; if (!cond) out.failures.push(name + (info !== undefined ? ': ' + info : '')); };
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const E = window.AvatarEngine;
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

  const errors = [], csp = [];
  window.addEventListener('error', (e) => errors.push('error ' + e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push('rejection ' + e.reason));
  document.addEventListener('securitypolicyviolation', (e) => csp.push(e.violatedDirective + ' ' + e.blockedURI));

  const captured = { blobs: [], downloads: [] };
  const origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => { captured.blobs.push(b); return origCreate(b); };
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download')) { captured.downloads.push(this.download); return; } return origClick.call(this); };

  const setHash = async (h) => { location.hash = h; await sleep(30); };
  const svgText = () => decodeURIComponent($('pv').src.split(',').slice(1).join(','));
  const applyOpts = async (o) => { await setHash('x=1'); await setHash(E.serialize(E.normalize(o))); };

  // ------------------------------------------------------------------ 1. PNG pixels via the Download button
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  async function downloadPng(o) {
    await applyOpts(Object.assign({ format: 'png' }, o));
    const n = captured.blobs.length;
    $('b-download').click();
    for (let i = 0; i < 100 && captured.blobs.length === n; i++) await sleep(20);
    if (captured.blobs.length === n) return null;
    return captured.blobs[captured.blobs.length - 1];
  }
  async function pixels(blob) {
    const bmp = await createImageBitmap(blob), c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    return { w: bmp.width, h: bmp.height, d: g.getImageData(0, 0, bmp.width, bmp.height).data };
  }
  function analyse(px, o) {
    const { w, h, d } = px, bg = hex(o.background), R = w / 2, rounded = o.shape === 'rounded', band = Math.max(1, Math.floor(0.03 * Math.min(w, h)));
    let outside = 0, holes = 0, edgeInk = 0, ink = 0, bgBad = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, a = d[i + 3];
      const dist = Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2);
      if (rounded) { if (dist > R + 1.5 && a > 0) outside++; if (dist < R - 1.5 && a < 255) holes++; } else if (a < 255 && Math.min(x, y, w - 1 - x, h - 1 - y) > 3) holes++;
      if (a === 255) {
        const far = Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 90;
        if (far) { if (rounded ? dist > R * 0.97 : Math.min(x, y, w - 1 - x, h - 1 - y) < band) edgeInk++; else ink++; }
      }
    }
    // background colour at four points near the corners / diagonals; text is never there, so at least 2 of 4 must be the exact colour
    const k = rounded ? R * 0.9 * Math.SQRT1_2 : 1.5;
    const pts = rounded ? [[w / 2 - k, h / 2 - k], [w / 2 + k, h / 2 - k], [w / 2 - k, h / 2 + k], [w / 2 + k, h / 2 + k]] : [[k, k], [w - 1 - k, k], [k, h - 1 - k], [w - 1 - k, h - 1 - k]];
    for (const [px_, py_] of pts) { const i = (Math.floor(py_) * w + Math.floor(px_)) * 4; if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 12 || d[i + 3] !== 255) bgBad++; }
    bgBad = bgBad > 2 ? bgBad : 0;
    return { outside, holes, edgeInk, ink, bgBad };
  }

  // Does this host have a real CJK font? Without one the browser paints hex-code boxes that are wider than an em, which
  // no layout can be fitted to. The edge check is then skipped for CJK text (shape, size and background still run).
  const hasCjk = (() => { const sp = document.createElement('span'); sp.style.cssText = 'position:absolute;visibility:hidden;font:100px sans-serif;white-space:nowrap'; sp.textContent = '李小龍身'; document.body.appendChild(sp); const w = sp.getBoundingClientRect().width; sp.remove(); return w > 360 && w < 440; })();
  out.notes = hasCjk ? [] : ['no CJK font on this host: edge check skipped for CJK text'];
  const TEXTS = ['AB', 'WWWW', 'MWMW', 'ÀÅÇÑ', 'Jj Qg', 'ÍÎÏÔ', '李小龍身', 'Zażółć gęślą', 'x', 'ﷺﷺ'];
  const SHAPES = [{ shape: 'rounded', size: 256 }, { shape: 'square', size: 256 }, { shape: 'rectangle', size: 300, height: 100 }, { shape: 'rectangle', size: 120, height: 300 }];
  const looks = [
    { background: '#0b80b8', color: '#ffffff', bold: true, fontSize: 100 },
    { background: '#fff3cd', color: '#3b2f00', italic: true, underline: true, fontSize: 70 },
    { background: '#111111', color: '#f5f5f5', uppercase: false, fontSize: 42, length: 4 }
  ];
  let combo = 0;
  for (const sh of SHAPES) for (const text of TEXTS) {
    const look = looks[combo++ % looks.length];
    const o = Object.assign({ mode: 'initials', text, derive: 'asis', length: 4 }, look, sh);
    const label = `${sh.shape} ${sh.size}${sh.height ? 'x' + sh.height : ''} "${text}" fs${look.fontSize}`;
    const blob = await downloadPng(o);
    if (!blob) { ok('png ' + label + ': download produced a blob', false); continue; }
    const px = await pixels(blob), a = analyse(px, o);
    const wantH = sh.shape === 'rectangle' ? sh.height : sh.size;
    ok('png ' + label + ': dimensions', px.w === sh.size && px.h === wantH, px.w + 'x' + px.h);
    ok('png ' + label + ': nothing outside the shape', a.outside === 0, a.outside + ' px');
    ok('png ' + label + ': shape filled (no holes)', a.holes === 0, a.holes + ' px');
    ok('png ' + label + ': background colour', a.bgBad === 0, a.bgBad + ' of 4 sample points off');
    if (hasCjk || !/[\u2e80-\ua4cf]/.test(text)) {
      ok('png ' + label + ': text stays off the edge', a.edgeInk === 0, a.edgeInk + ' px');
      ok('png ' + label + ': text is drawn', a.ink > 0 || /ﷺ/.test(text), 'ink ' + a.ink);
    }
  }
  // small and large sizes, circle and square: containment holds when scaled
  for (const size of [16, 24, 32, 64, 512, 1024]) for (const shape of ['rounded', 'square']) {
    const o = { mode: 'initials', text: 'WM', derive: 'asis', length: 2, shape, size, fontSize: 100, bold: true, background: '#0b80b8', color: '#ffffff' };
    const blob = await downloadPng(o);
    const px = blob && await pixels(blob), a = px && analyse(px, o);
    ok(`png ${shape} ${size}px: size, shape and containment`, !!px && px.w === size && px.h === size && a.outside === 0 && a.holes === 0 && a.edgeInk === 0, px ? JSON.stringify(a) : 'no blob');
    if (size >= 32) ok(`png ${shape} ${size}px: text drawn`, a.ink > 0);
  }
  // emoji mode
  for (const sh of SHAPES) for (const emoji of ['\uD83E\uDD8A', '\uD83D\uDC69\u200D\uD83D\uDC69\u200D\uD83D\uDC67\u200D\uD83D\uDC66', '\uD83C\uDDF3\uD83C\uDDF1', '\u2764\uFE0F', '\uD83D\uDC4D\uD83C\uDFFD']) {
    const o = Object.assign({ mode: 'emoji', emoji, emojiSize: 100, background: '#ffe0b2' }, sh);
    const blob = await downloadPng(o);
    const label = `emoji ${sh.shape} ${sh.size}${sh.height ? 'x' + sh.height : ''} ${emoji.length} units`;
    if (!blob) { ok('png ' + label + ': download produced a blob', false); continue; }
    const px = await pixels(blob), a = analyse(px, o);
    ok('png ' + label + ': inside the shape', a.outside === 0 && a.holes === 0 && a.edgeInk === 0, JSON.stringify(a));
    ok('png ' + label + ': emoji drawn', a.ink > 0);
  }

  // ------------------------------------------------------------------ 2 and 3. bad input, SVG stays safe
  const FORBIDDEN_TAGS = ['script', 'foreignobject', 'iframe', 'image', 'a', 'style', 'use', 'object', 'embed', 'link', 'animate', 'set'];
  function svgProblems(s) {
    const doc = new DOMParser().parseFromString(s, 'image/svg+xml');
    if (doc.getElementsByTagName('parsererror').length) return 'not well-formed XML';
    const bad = [];
    doc.querySelectorAll('*').forEach((el) => {
      if (FORBIDDEN_TAGS.includes(el.localName.toLowerCase())) bad.push('<' + el.localName + '>');
      for (const at of el.attributes) if (/^on/i.test(at.name) || /href/i.test(at.name) || /javascript:/i.test(at.value)) bad.push(at.name);
    });
    const r = doc.documentElement;
    if (r.localName !== 'svg') bad.push('root ' + r.localName);
    if (!(parseFloat(r.getAttribute('width')) > 0) || !(parseFloat(r.getAttribute('height')) > 0)) bad.push('bad width/height');
    return bad.join(',');
  }
  const stateOk = (label) => {
    ok(label + ': preview is an SVG data URI', $('pv').src.startsWith('data:image/svg+xml'));
    const p = svgProblems(svgText()); ok(label + ': SVG well-formed and safe', p === '', p);
    const size = +$('f-size').value, fs = +$('f-fs').value, len = +$('f-length').value;
    ok(label + ': fields stay in range', size >= 16 && size <= 1024 && fs >= 10 && fs <= 100 && len >= 1 && len <= 4, `size ${size} fs ${fs} len ${len}`);
  };

  const t0 = performance.now();
  const hostileHashes = [
    '#', '#%', '#%E0%A4%A', '#&&&===', '#=', '#text', '#__proto__=1&constructor=2&prototype=3&text=%00',
    '#size=abc', '#size=-5', '#size=1e9', '#size=99999999999999999999', '#size=NaN', '#size=0x10', '#size=%20%20',
    '#height=-1&shape=rectangle', '#fontSize=NaN', '#fontSize=1000', '#length=0', '#length=999', '#emojiSize=-1',
    '#background=red', '#background=%23zzzzzz', '#background=%23fff', '#background=%2300000', '#color=', '#color=url(javascript:alert(1))',
    '#shape=triangle', '#format=gif', '#mode=video', '#derive=x', '#bold=maybe', '#autoFit=2',
    '#text=' + encodeURIComponent('<script>alert(1)</script>'), '#text=' + encodeURIComponent('"><svg onload=alert(1)>'),
    '#text=' + encodeURIComponent('</text><script>alert(1)</script>'), '#text=' + encodeURIComponent(']]>&amp;&#0;'),
    '#text=' + 'A'.repeat(100000), '#emoji=abc', '#emoji=' + encodeURIComponent('\uD83E\uDD8A'.repeat(1000)),
    '#emoji=%ED%A0%80', '#mode=emoji&emoji=' + encodeURIComponent('<b>'), '#text=%00%01%02%1F%7F',
    '#background=' + encodeURIComponent('#0b80b8" onload="alert(1)')
  ];
  for (const h of hostileHashes) {
    await setHash('x=1'); await setHash(h);
    stateOk('hash ' + h.slice(0, 40) + (h.length > 40 ? '… (' + h.length + ' chars)' : ''));
  }
  ok('hostile hashes: all handled quickly', performance.now() - t0 < 20000, Math.round(performance.now() - t0) + ' ms');

  await setHash('x=1'); await setHash('');
  const nasty = [
    '\uD800', '\uDC00x', 'a\uD800b', '\u202Eevil', '\u202E\u202D\u202C', 'a' + '\u0301'.repeat(500), '\u200D'.repeat(50), '\uD83D\uDC69\u200D'.repeat(60),
    '&<>"\'', ']]>', '</text><script>alert(1)</script>', '<tspan onload=alert(1)>', '\0', '\n\t\r', '\uFEFF\uFFFE\uFFFF', '𝔘𝔫𝔦𝔠𝔬𝔡𝔢', '\uD83E\uDD8A'.repeat(300),
    'ä'.repeat(100000), ' '.repeat(5000), '   ', 'ǅ', 'ß', 'İstanbul', '\u0000\u0008\u000B\u000C', '𠮷野家', 'ﷻ', '१२३'
  ];
  for (const s of nasty) {
    const el = $('f-text'); el.value = s; fire(el, 'input'); await sleep(15);
    stateOk('text ' + JSON.stringify(s.slice(0, 20)) + (s.length > 20 ? '… (' + s.length + ')' : ''));
  }
  // typing 100k characters in one go must not freeze the page
  const tt = performance.now(); { const el = $('f-text'); el.value = 'W'.repeat(100000); fire(el, 'input'); }
  ok('100k characters typed: page answers in under 1.5 s', performance.now() - tt < 1500, Math.round(performance.now() - tt) + ' ms');
  { const el = $('f-text'); el.value = 'Jan de Vries'; fire(el, 'input'); }

  for (const id of ['f-size', 'f-fs', 'f-length', 'f-height', 'f-es']) for (const v of ['', '-1', '0', '1e3', '99999', '12.7', '5', '1025']) {   // what a number field can hold; the browser itself rejects letters
    const el = $(id); el.value = v; fire(el, 'input'); fire(el, 'change'); await sleep(8);
    const p = svgProblems(svgText()); ok(`field ${id}=${JSON.stringify(v)}: avatar still valid`, p === '', p);
    ok(`field ${id}=${JSON.stringify(v)}: field shows a usable value`, /^\d+$/.test($(id).value), $(id).value);
  }
  $('b-reset').click(); await sleep(40);

  // missing storage and missing clipboard do not break the tool
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function () { throw new DOMException('denied', 'QuotaExceededError'); };
  const nErr = errors.length;
  document.querySelector('.langs button[data-lang="en"]').click(); $('theme-btn').click(); await sleep(40);
  document.querySelector('.langs button[data-lang="nl"]').click(); $('theme-btn').click(); await sleep(40);
  Storage.prototype.setItem = origSet;
  ok('storage refusing writes: language and theme still switch without errors', errors.length === nErr, errors.slice(nErr).join(' | '));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  $('status').textContent = ''; $('b-copy').click(); await sleep(250);
  ok('no clipboard API: copy image gives a message instead of an error', $('status').textContent.length > 0 && errors.length === nErr, $('status').textContent);
  $('status').textContent = ''; $('b-link').click(); await sleep(250);
  ok('no clipboard API: copy link gives a message instead of an error', $('status').textContent.length > 0 && errors.length === nErr, $('status').textContent);

  // ------------------------------------------------------------------ 4. errors, CSP control, requests
  ok('no uncaught errors or rejections', errors.length === 0, errors.slice(0, 3).join(' | '));
  const control = await fetch('/__csp_control').then(() => 'allowed', () => 'blocked');
  await sleep(100);
  ok('CSP is enforced (control request to the own origin is blocked)', control === 'blocked', control);
  ok('CSP control produced a violation event', csp.some((c) => /__csp_control/.test(c)), csp.join(' | '));
  const real = csp.filter((c) => !/__csp_control/.test(c));
  ok('no CSP violations besides the control', real.length === 0, real.join(' | '));
  const net = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => !u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== location.origin);
  ok('no requests to other origins', net.length === 0, net.join(' '));

  URL.createObjectURL = origCreate; HTMLAnchorElement.prototype.click = origClick;
  return out;
}
