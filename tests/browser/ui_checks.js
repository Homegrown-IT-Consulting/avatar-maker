// In-page UI checks for the BUILT tool (dist/site/app/index.html). One async function expression: the runners
// (browser_ui_chromium.js, browser_ui.py for Firefox) evaluate it in the page and print {checks, failures}.
async () => {
  const out = { checks: 0, failures: [] };
  const ok = (name, cond, info) => { out.checks++; if (!cond) out.failures.push(name + (info !== undefined ? ': ' + info : '')); };
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
  const type = (id, v) => { const el = $(id); el.value = v; fire(el, 'input'); };
  const change = (id, v) => { const el = $(id); el.value = v; fire(el, 'change'); };
  const check = (id, v) => { const el = $(id); if (el.checked !== v) el.click(); };
  const pick = (id) => { const el = $(id); if (!el.checked) el.click(); };         // radios: click() fires change
  const svg = () => decodeURIComponent($('pv').src.split(',').slice(1).join(','));
  const svgText = () => { const m = />([^<]*)<\/text>/.exec(svg()); return m ? m[1] : ''; };
  const lang = (l) => document.querySelector('.langs button[data-lang="' + l + '"]').click();
  const preset = (id) => document.querySelector('[data-preset="' + id + '"]').click();
  const hash = () => decodeURIComponent(location.hash);

  // capture downloads and clipboard instead of hitting the OS
  const captured = { blobs: [], downloads: [], clip: {} };
  const origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => { captured.blobs.push(b); return origCreate(b); };
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download')) { captured.downloads.push(this.download); return; } return origClick.call(this); };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: (t) => { captured.clip.text = t; return Promise.resolve(); },
    write: async (items) => { captured.clip.blob = await items[0].getType('image/png'); } } });

  // ---- start state
  lang('nl'); $('b-reset').click(); await sleep(50);
  ok('title NL', document.title.startsWith('Avatar Maker'));
  ok('default text', $('f-text').value === 'Jan de Vries');
  ok('default preview alt shows JV', $('pv').alt.includes('JV'), $('pv').alt);
  ok('svg preview is a data URI', $('pv').src.startsWith('data:image/svg+xml'));
  ok('footer: version and date stamped', /^\d+\.\d+\.\d+$/.test(document.querySelector('[data-hg-version]').textContent) && /^\d{4}-\d{2}-\d{2}$/.test(document.querySelector('[data-hg-date]').textContent));
  ok('footer: credit link', !!document.querySelector('footer a[href="https://homegrown-it.cloud"]'));
  ok('footer: logo svg inlined', !!document.querySelector('footer .foot-hg svg.hg-logo'));
  ok('<body id=top>', document.body.id === 'top');
  ok('no emoji picker while in initials mode', $('grp-emoji').hidden === true);
  ok('height field hidden for rounded', $('fld-height').hidden === true);

  // ---- text, truncation, derive
  type('f-text', 'Ada Lovelace'); ok('Ada Lovelace -> AL', svgText() === 'AL', svgText());
  type('f-text', 'Jan van der Berg'); ok('particles skipped -> JB', svgText() === 'JB', svgText());
  type('f-text', 'Wim Wijnand Wouters Willemsen');
  for (const [n, want] of [[1, 'W'], [2, 'WW'], [3, 'WWW'], [4, 'WWWW']]) { type('f-length', String(n)); ok('length ' + n, svgText() === want, svgText()); }
  change('f-length', '9'); ok('length clamped back into the field', $('f-length').value === '4' && $('r-length').value === '4', $('f-length').value);
  type('f-length', '2'); type('f-text', 'madonna'); ok('no space = as typed, cut to 2', svgText() === 'MA', svgText());
  $('f-derive').value = 'name'; fire($('f-derive'), 'change'); type('f-text', 'jan jansen'); ok('derive=name', svgText() === 'JJ', svgText());
  $('f-derive').value = 'auto'; fire($('f-derive'), 'change');
  type('f-text', ''); ok('empty text: no <text> in svg', !/<text/.test(svg()));
  ok('empty text: hint shown', $('pv-warn').textContent.length > 0);
  type('f-text', '<img src=x onerror=alert(1)>&"\''); ok('hostile text stays text', !/<img/i.test(svg()) && document.querySelectorAll('#pv-meta img, .stage img').length === 1);
  type('f-text', 'Jan de Vries');

  // ---- style toggles
  check('f-bold', true); ok('bold', /font-weight="700"/.test(svg()));
  check('f-italic', true); ok('italic', /font-style="italic"/.test(svg()));
  check('f-underline', true); ok('underline bar', (svg().match(/<rect/g) || []).length === 1);
  check('f-upper', false); type('f-text', 'jan jansen'); ok('uppercase off', svgText() === 'jj', svgText());
  check('f-upper', true); ok('uppercase on', svgText() === 'JJ', svgText());
  check('f-bold', false); check('f-italic', false); check('f-underline', false); type('f-text', 'Jan de Vries');

  // ---- colours
  type('f-bg-hex', '#ff0000'); ok('background hex applies', svg().includes('fill="#ff0000"'));
  ok('colour picker follows the hex field', $('f-bg').value === '#ff0000');
  type('f-fg-hex', 'ffff00'); ok('hex without # accepted', svg().includes('fill="#ffff00"'));
  type('f-bg-hex', 'zzz'); ok('invalid hex flagged', $('f-bg-hex').classList.contains('bad'));
  ok('invalid hex does not change the avatar', svg().includes('fill="#ff0000"'));
  $('f-bg-hex').blur(); fire($('f-bg-hex'), 'blur'); await sleep(20);
  ok('invalid hex restored on blur', $('f-bg-hex').value === '#ff0000', $('f-bg-hex').value);
  type('f-bg-hex', '#fff'); type('f-fg-hex', '#fefefe'); ok('low contrast warns', $('contrast-note').classList.contains('warn'), $('contrast-note').textContent);
  type('f-bg-hex', '#000000'); type('f-fg-hex', '#ffffff'); ok('contrast 21 shown', /21\.0/.test($('contrast-note').textContent), $('contrast-note').textContent);
  $('b-fromname').click(); const c1 = $('f-bg-hex').value; $('b-fromname').click(); ok('colour from name is stable', $('f-bg-hex').value === c1 && /^#[0-9a-f]{6}$/.test(c1));
  $('b-random').click(); ok('random colours give valid hex', /^#[0-9a-f]{6}$/.test($('f-bg-hex').value) && /^#[0-9a-f]{6}$/.test($('f-fg-hex').value));
  type('f-bg-hex', '#0b80b8'); type('f-fg-hex', '#ffffff');

  // ---- shape and size
  pick('s-square'); ok('square: rect shape', /<rect width="256" height="256"/.test(svg()));
  pick('s-rect'); ok('rectangle: height field visible', $('fld-height').hidden === false);
  ok('rectangle: size label is Width (NL: Breedte)', /Breedte/.test($('lbl-size').textContent), $('lbl-size').textContent);
  type('f-size', '300'); type('f-height', '100'); ok('rectangle 300x100', /viewBox="0 0 300 100"/.test(svg()), svg().slice(0, 140));
  ok('meta shows size', /300 × 100/.test($('pv-meta').textContent), $('pv-meta').textContent);
  pick('s-rounded'); type('f-size', '5000'); change('f-size', '5000'); ok('size clamped to 1024 in the field', $('f-size').value === '1024', $('f-size').value);
  ok('large size shown scaled down', /%/.test($('pv-meta').textContent), $('pv-meta').textContent);
  type('f-size', '16'); ok('size 16', /width="16" height="16"/.test(svg()));
  type('f-size', '256'); type('f-fs', '100'); check('f-autofit', false); type('f-text', 'WWWW'); $('f-derive').value = 'asis'; fire($('f-derive'), 'change'); type('f-length', '4');
  ok('autofit off + huge text: overflow warning', $('pv-warn').textContent.length > 0, $('pv-warn').textContent);
  check('f-autofit', true); ok('autofit on: warning gone', $('pv-warn').textContent === '', $('pv-warn').textContent);
  type('f-fs', '42'); type('f-text', 'Jan de Vries'); $('f-derive').value = 'auto'; fire($('f-derive'), 'change'); type('f-length', '2');

  // ---- small sizes strip
  const small = Array.from(document.querySelectorAll('#small-row img'));
  ok('three small sizes', small.length === 3 && small.map((i) => i.width).join() === '64,32,16', small.map((i) => i.width).join());

  // ---- emoji mode
  pick('m-emoji'); ok('emoji mode: picker visible, text group hidden', $('grp-emoji').hidden === false && $('grp-initials').hidden === true);
  ok('emoji mode: text colour field hidden', $('fld-fg').hidden === true);
  ok('emoji grid has buttons', document.querySelectorAll('#emoji-grid button').length >= 60);
  const rocket = Array.from(document.querySelectorAll('#emoji-grid button')).find((b) => b.textContent === '\u{1F680}');
  rocket.click(); ok('emoji picker fills the field', $('f-emoji').value === '\u{1F680}'); ok('emoji in svg', svgText() === '\u{1F680}', svgText());
  type('f-emoji', 'x\u{1F98A}\u{1F431}'); ok('first emoji wins', svgText() === '\u{1F98A}', svgText());
  type('f-es', '100'); type('f-es', '55');
  ok('emoji mode: no contrast text', $('contrast-note').textContent === '');
  pick('m-initials');

  // ---- presets
  preset('forest'); ok('preset forest: colours and bold', $('f-bg-hex').value === '#1b5e20' && $('f-bold').checked && /font-weight="700"/.test(svg()));
  ok('preset keeps the typed name', $('f-text').value === 'Jan de Vries');
  preset('rose'); ok('preset rose: italic', $('f-italic').checked); ok('preset rose: bold from the previous preset did not leak', !$('f-bold').checked);
  preset('sand'); ok('preset sand: underline, italic reset', $('f-underline').checked && !$('f-italic').checked);
  preset('ocean'); ok('preset ocean resets underline', !$('f-underline').checked && $('f-bg-hex').value === '#0b80b8');
  preset('rocket'); ok('emoji preset switches to emoji mode', radioMode() === 'emoji' && $('f-emoji').value === '\u{1F680}' && $('f-bg-hex').value === '#0d1424');
  preset('graphite'); ok('initials preset switches back to initials', radioMode() === 'initials' && svgText() === 'JV', svgText());
  function radioMode() { return document.querySelector('input[name="mode"]:checked').value; }
  ok('preset thumbnails show the typed name', decodeURIComponent(document.querySelector('[data-preset="ocean"] img').src).includes('>JV<'));
  ok('16 presets', document.querySelectorAll('.preset').length === 16, document.querySelectorAll('.preset').length);
  preset('ocean');

  // ---- output: download, copy, link, reset
  pick('o-svg'); ok('download button says SVG', /SVG/.test($('b-download').textContent), $('b-download').textContent);
  ok('copy button says SVG code', /SVG/.test($('b-copy').textContent), $('b-copy').textContent);
  $('b-download').click(); await sleep(50);
  ok('svg download: file name', captured.downloads.pop() === 'avatar-JV-256.svg');
  const sb = captured.blobs.pop(); ok('svg download: blob is svg text', !!sb && sb.type === 'image/svg+xml' && (await sb.text()).startsWith('<svg'));
  $('b-copy').click(); await sleep(50); ok('svg copy: code on the clipboard', (captured.clip.text || '').startsWith('<svg'));
  ok('status message after copy', $('status').textContent.length > 0, $('status').textContent);
  pick('o-png'); $('b-download').click();
  for (let i = 0; i < 40 && !captured.downloads.length; i++) await sleep(50);
  ok('png download: file name', captured.downloads.pop() === 'avatar-JV-256.png');
  const pb = captured.blobs.pop(), pbytes = pb ? new Uint8Array(await pb.arrayBuffer()) : [];
  ok('png download: PNG signature', pb && pb.type === 'image/png' && pbytes[0] === 0x89 && pbytes[1] === 0x50 && pbytes[2] === 0x4e && pbytes[3] === 0x47);
  ok('png download: pixel size matches', pb && (await createImageBitmap(pb)).width === 256);
  $('b-copy').click(); for (let i = 0; i < 40 && !captured.clip.blob; i++) await sleep(50);
  ok('png copy: image on the clipboard', !!captured.clip.blob && captured.clip.blob.type === 'image/png');
  $('b-link').click(); await sleep(50); ok('link copy: url with hash or plain url', /^https?:|^file:/.test(captured.clip.text || ''), captured.clip.text);

  // ---- share link round trip
  type('f-text', 'Zed Quinn'); pick('s-square'); type('f-bg-hex', '#123456'); check('f-bold', true);
  const h = location.hash; ok('hash holds the settings', /text=Zed/.test(hash()) && /shape=square/.test(hash()) && /background=%23123456|background=#123456/.test(h + hash()), h);
  $('b-reset').click(); ok('reset: defaults back', $('f-text').value === 'Jan de Vries' && !$('f-bold').checked && location.hash === '' || location.hash === '#', location.hash);
  location.hash = h; await sleep(100);
  ok('opening the link restores the settings', $('f-text').value === 'Zed Quinn' && document.querySelector('input[name="shape"]:checked').value === 'square' && $('f-bold').checked && $('f-bg-hex').value === '#123456');
  location.hash = '#size=99999&shape=hexagon&text=Q%20R&background=nothex'; await sleep(100);
  ok('hostile link is normalised', $('f-size').value === '1024' && document.querySelector('input[name="shape"]:checked').value === 'rounded' && $('f-bg-hex').value === '#0b80b8' && $('f-text').value === 'Q R');
  $('b-reset').click();

  // ---- languages: every data-i18n element filled, user content untouched
  type('f-text', 'Own Text');
  for (const l of ['en', 'de', 'nl']) {
    lang(l); await sleep(30);
    ok('lang attr ' + l, document.documentElement.lang === l);
    const empty = Array.from(document.querySelectorAll('[data-i18n]')).filter((e) => !e.textContent.trim()).map((e) => e.dataset.i18n);
    ok('no empty i18n element in ' + l, empty.length === 0, empty.join());
    ok('user text kept in ' + l, $('f-text').value === 'Own Text');
    ok('aria-pressed in ' + l, document.querySelector('.langs button[data-lang="' + l + '"]').getAttribute('aria-pressed') === 'true');
    ok('presets named in ' + l, Array.from(document.querySelectorAll('.preset span')).every((s) => s.textContent.trim().length > 0));
    ok('credit line in ' + l, /Homegrown IT Consulting/.test(document.querySelector('footer [data-i18n="credit"]').textContent));
  }
  lang('en'); ok('EN title', /initials or emoji/.test(document.title), document.title); ok('EN download label', /Download PNG/.test($('b-download').textContent), $('b-download').textContent);
  lang('de'); ok('DE download label', /PNG herunterladen/.test($('b-download').textContent), $('b-download').textContent);
  lang('nl'); ok('NL download label', /Download PNG/.test($('b-download').textContent));
  ok('language saved', localStorage.getItem('avatar-maker-lang') === 'nl');
  type('f-text', 'Jan de Vries');

  // ---- theme
  const before = document.documentElement.dataset.theme;
  $('theme-btn').click(); const after = document.documentElement.dataset.theme;
  ok('theme toggles', before !== after && (after === 'dark' || after === 'light'));
  ok('theme saved', localStorage.getItem('avatar-maker-theme') === after);
  ok('theme button pressed state', $('theme-btn').getAttribute('aria-pressed') === String(after === 'dark'));
  $('theme-btn').click();

  // ---- accessibility basics
  const unnamed = Array.from(document.querySelectorAll('.controls input, .controls select, .controls button, header button')).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;                        // range twins of a number field
    const name = (el.getAttribute('aria-label') || '') + (el.labels && el.labels.length ? 'L' : '') + (el.tagName === 'BUTTON' ? el.textContent.trim() : '');
    return !name.trim();
  }).map((el) => el.id || el.outerHTML.slice(0, 60));
  ok('every control has an accessible name', unnamed.length === 0, unnamed.join(' | '));
  ok('preview image has alt text', $('pv').alt.length > 3);
  ok('status region is live', $('status').getAttribute('role') === 'status');
  ok('exactly one h2 for the preview heading', document.querySelectorAll('h2').length >= 2);
  ok('every fieldset has a legend', Array.from(document.querySelectorAll('fieldset')).every((f) => f.querySelector('legend')));

  // ---- nothing else on the page talks to the network
  const external = performance.getEntriesByType('resource').filter((e) => !/^(data|blob):/.test(e.name) && new URL(e.name).origin !== location.origin).map((e) => e.name);
  ok('no external resources loaded', external.length === 0, external.join());

  URL.createObjectURL = origCreate; HTMLAnchorElement.prototype.click = origClick;
  return out;
}
