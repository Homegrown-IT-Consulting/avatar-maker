/* Avatar Maker: the tool's behaviour. Needs AvatarEngine (src/engine.js) and AvatarI18N (src/i18n.js);
 * build.py inlines all three into src/app.html. Rules: no network, no cookies; localStorage only for language and theme;
 * settings live in the URL hash (share link). collect() and populate() are strict inverses: add a control to both. */
(function () {
  'use strict';
  var E = AvatarEngine, I18N = AvatarI18N;

  var LANGS = ['nl', 'en', 'de'], DEFAULT_LANG = 'nl', LANG_KEY = 'avatar-maker-lang', THEME_KEY = 'avatar-maker-theme';
  var lang = DEFAULT_LANG;
  function t(key, vars) {
    var s = (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }

  /* ---------------------------------------------------------------- presets (invented, generic looks; no brand names) */
  var STYLE_KEYS = ['background', 'color', 'bold', 'italic', 'underline', 'uppercase', 'fontSize', 'autoFit', 'emojiSize'];
  var PRESETS_INITIALS = [
    { id: 'ocean', background: '#0b80b8', color: '#ffffff' },
    { id: 'forest', background: '#1b5e20', color: '#ffffff', bold: true },
    { id: 'sunset', background: '#c2410c', color: '#ffffff', bold: true },
    { id: 'graphite', background: '#263238', color: '#eceff1' },
    { id: 'lavender', background: '#ede7f6', color: '#4527a0', bold: true },
    { id: 'contrast', background: '#000000', color: '#ffffff', bold: true, fontSize: 48 },
    { id: 'rose', background: '#ad1457', color: '#ffffff', italic: true },
    { id: 'sand', background: '#f5e9d8', color: '#6d4c41', underline: true }
  ];
  var PRESETS_EMOJI = [
    { id: 'fox', emoji: '\u{1F98A}', background: '#ffe0b2' },
    { id: 'panda', emoji: '\u{1F43C}', background: '#e0e0e0' },
    { id: 'rocket', emoji: '\u{1F680}', background: '#0d1424', emojiSize: 60 },
    { id: 'sprout', emoji: '\u{1F331}', background: '#c8e6c9' },
    { id: 'headphones', emoji: '\u{1F3A7}', background: '#d1c4e9' },
    { id: 'flame', emoji: '\u{1F525}', background: '#ffccbc', emojiSize: 60 },
    { id: 'star', emoji: '\u2B50', background: '#fff9c4' },
    { id: 'octopus', emoji: '\u{1F419}', background: '#b3e5fc' }
  ];
  var EMOJI_PICKER = ('😀 😁 😂 🙂 😊 😎 🤓 🥳 🤩 😴 🤖 👻 👽 💀 🦊 🐼 🐱 🐶 🦁 🐯 🐸 🐵 🦄 🐙 🦉 🐝 🦋 🐢 🐬 🦖 ' +
    '🌱 🌵 🌸 🌻 🍀 🌈 ⭐ 🔥 ⚡ ❄️ 🌙 ☀️ 🍎 🍕 🍩 ☕ 🎧 🎮 🎸 🎨 📚 💡 🚀 ✈️ ⚽ 🏆 💎 🎯 ❤️ 🧡 💚 💙 💜 🖤').split(' ');

  /* ---------------------------------------------------------------- helpers */
  function $(id) { return document.getElementById(id); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function radio(name) { var r = document.querySelector('input[name="' + name + '"]:checked'); return r ? r.value : null; }
  function setRadio(name, v) { var r = document.querySelector('input[name="' + name + '"][value="' + v + '"]'); if (r) r.checked = true; }
  function uri(svg) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }
  function hexOk(v) { return /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v).trim()); }
  function hexOf(v) { v = String(v).trim(); return E.normalize({ background: v[0] === '#' ? v : '#' + v }).background; }

  var state = E.normalize({});
  var statusTimer = 0;
  var NUM_KEY = { 'f-length': 'length', 'f-fs': 'fontSize', 'f-es': 'emojiSize', 'f-size': 'size', 'f-height': 'height' };

  /* ---------------------------------------------------------------- state <-> controls */
  function collect() {
    var bg = $('f-bg-hex').value, fg = $('f-fg-hex').value;
    return E.normalize({
      mode: radio('mode'), text: $('f-text').value, derive: $('f-derive').value, length: $('f-length').value,
      uppercase: $('f-upper').checked, bold: $('f-bold').checked, italic: $('f-italic').checked, underline: $('f-underline').checked,
      fontSize: $('f-fs').value, autoFit: $('f-autofit').checked,
      emoji: $('f-emoji').value, emojiSize: $('f-es').value,
      background: hexOk(bg) ? hexOf(bg) : state.background, color: hexOk(fg) ? hexOf(fg) : state.color,
      shape: radio('shape'), size: $('f-size').value, height: $('f-height').value, format: radio('format')
    });
  }
  function populate(o) {
    setRadio('mode', o.mode); $('f-text').value = o.text; $('f-derive').value = o.derive;
    $('f-length').value = $('r-length').value = o.length;
    $('f-upper').checked = o.uppercase; $('f-bold').checked = o.bold; $('f-italic').checked = o.italic; $('f-underline').checked = o.underline;
    $('f-fs').value = $('r-fs').value = o.fontSize; $('f-autofit').checked = o.autoFit;
    $('f-emoji').value = o.emoji; $('f-es').value = $('r-es').value = o.emojiSize;
    $('f-bg').value = $('f-bg-hex').value = o.background; $('f-fg').value = $('f-fg-hex').value = o.color;
    setRadio('shape', o.shape); $('f-size').value = $('r-size').value = o.size; $('f-height').value = $('r-height').value = o.height;
    setRadio('format', o.format);
    $('f-bg-hex').classList.remove('bad'); $('f-fg-hex').classList.remove('bad');
  }

  /* ---------------------------------------------------------------- rendering */
  function say(msg) {
    var el = $('status');
    el.textContent = msg;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () { el.textContent = ''; }, 4000);
  }
  function smallOpts(o, n) {
    var s = Object.assign({}, o, { size: n });
    if (o.shape === 'rectangle') s.height = Math.max(16, Math.round(n * o.height / o.size));
    return s;
  }
  function presetOpts(p, thumb) {
    var o = Object.assign({}, state);
    STYLE_KEYS.forEach(function (k) { o[k] = E.DEFAULTS[k]; });                 // reset every style field first: nothing leaks between presets
    Object.keys(p).forEach(function (k) { if (k !== 'id') o[k] = p[k]; });
    o.mode = p.emoji ? 'emoji' : 'initials';
    if (thumb) { o.shape = 'rounded'; o.size = 48; }
    return o;
  }

  function recalc() {
    var o = state, emoji = o.mode === 'emoji';
    var r = E.render(o);
    $('grp-initials').hidden = emoji; $('grp-emoji').hidden = !emoji; $('fld-fg').hidden = emoji;
    $('fld-height').hidden = o.shape !== 'rectangle';
    $('lbl-size').textContent = t(o.shape === 'rectangle' ? 'lbl_width' : 'lbl_size');

    var img = $('pv'), maxSide = Math.max(r.width, r.height), box = window.innerWidth <= 420 ? 120 : (window.innerWidth <= 860 ? 150 : 300);
    var scale = maxSide > box ? box / maxSide : (maxSide < 96 ? 96 / maxSide : 1);
    img.src = uri(r.svg);
    img.width = Math.round(r.width * scale); img.height = Math.round(r.height * scale);
    img.alt = r.text ? t('pv_alt', { text: r.text }) : t('pv_alt_empty');
    $('pv-meta').textContent = t('pv_size', { w: r.width, h: r.height }) + (scale !== 1 ? ' · ' + t('pv_zoom', { p: Math.round(scale * 100) }) : '');
    $('pv-warn').textContent = !r.text ? t('warn_empty') : (r.overflow ? t('warn_overflow') : '');

    var row = $('small-row');
    if (!row.children.length) [64, 32, 16].forEach(function (n) {
      var f = document.createElement('figure'), i = document.createElement('img'), c = document.createElement('figcaption');
      i.alt = ''; c.textContent = n + ' px'; f.appendChild(i); f.appendChild(c); row.appendChild(f);
    });
    [64, 32, 16].forEach(function (n, k) {
      var s = E.render(smallOpts(o, n)), i = row.children[k].firstChild;
      i.src = uri(s.svg); i.width = s.width; i.height = s.height;
    });

    var cn = $('contrast-note');
    if (emoji) { cn.textContent = ''; cn.className = 'note'; }
    else {
      var c = E.contrast(o.color, o.background);
      cn.textContent = t(c < 3 ? 'contrast_low' : 'contrast_ok', { n: c.toFixed(1) });
      cn.className = 'note' + (c < 3 ? ' warn' : (c >= 4.5 ? ' good' : ''));    // 3 to 4.5: fine for large letters, neither alarm nor praise
    }
    $('b-download').textContent = t('btn_download', { fmt: o.format.toUpperCase() });
    $('b-copy').textContent = t(o.format === 'svg' ? 'btn_copy_svg' : 'btn_copy_png');

    PRESETS_INITIALS.forEach(function (p) {                                      // thumbnails show the current text
      var i = document.querySelector('[data-preset="' + p.id + '"] img');
      if (i) i.src = uri(E.render(presetOpts(p, true)).svg);
    });
    try {
      var h = E.serialize(o);
      history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
    } catch (e) { /* sandboxed frame */ }
  }
  function onChange() { state = collect(); recalc(); }

  /* ---------------------------------------------------------------- actions */
  function applyPreset(p) { state = E.normalize(presetOpts(p, false)); populate(state); recalc(); }
  function saveBlob(blob, name) {
    var a = document.createElement('a'), u = URL.createObjectURL(blob);
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
  }
  function download() {
    var r = E.render(state), name = E.fileName(r, state.format);
    if (state.format === 'svg') { saveBlob(new Blob([r.svg], { type: 'image/svg+xml' }), name); say(t('st_downloaded', { name: name })); return; }
    E.toPngBlob(r, 1).then(function (b) { saveBlob(b, name); say(t('st_downloaded', { name: name })); }, function () { say(t('st_png_failed')); });
  }
  function copyText(text, okKey) {
    function done() { say(t(okKey)); }
    function fail() { say(t('st_copy_failed')); }
    function fallback() {
      var ta = document.createElement('textarea'), ok = false;
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e) {}
      ta.remove();
      if (ok) done(); else fail();
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }
  function copy() {
    var r = E.render(state);
    if (state.format === 'svg') { copyText(r.svg, 'st_copied_svg'); return; }
    if (!(navigator.clipboard && window.ClipboardItem && window.isSecureContext)) { say(t('st_copy_failed')); return; }
    navigator.clipboard.write([new ClipboardItem({ 'image/png': E.toPngBlob(r, 1) })]).then(function () { say(t('st_copied_img')); }, function () { say(t('st_copy_failed')); });
  }
  function copyLink() {
    var h = E.serialize(state);
    copyText(location.href.split('#')[0] + (h ? '#' + h : ''), 'st_copied_link');
  }
  function reset() { state = E.normalize({}); populate(state); recalc(); say(t('st_reset')); }

  /* ---------------------------------------------------------------- language and theme */
  function applyTheme(th) {
    document.documentElement.setAttribute('data-theme', th);
    var b = $('theme-btn'), dark = th === 'dark', label = t(dark ? 'theme_light' : 'theme_dark');
    b.setAttribute('aria-pressed', String(dark)); b.setAttribute('aria-label', label); b.title = label;
    $('theme-icon').setAttribute('d', dark
      ? 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z'
      : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z');
  }
  function applyLang() {
    document.documentElement.lang = lang;
    document.title = t('page_title');
    var md = document.querySelector('meta[name="description"]'); if (md) md.setAttribute('content', t('page_desc'));
    all('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    all('[data-i18n-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'))); });
    all('.langs button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === lang)); });
    PRESETS_INITIALS.concat(PRESETS_EMOJI).forEach(function (p) {
      var s = document.querySelector('[data-preset="' + p.id + '"] span');
      if (s) s.textContent = t((p.emoji ? 'e_' : 'p_') + p.id);
    });
    applyTheme(document.documentElement.getAttribute('data-theme'));
  }
  function setLang(l) {
    lang = LANGS.indexOf(l) === -1 ? DEFAULT_LANG : l;
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
    $('status').textContent = '';                                   // a message in the old language must not linger
    applyLang(); recalc();
  }

  /* ---------------------------------------------------------------- build and wire */
  function buildPresets() {
    function make(host, list) {
      list.forEach(function (p) {
        var b = document.createElement('button'), i = document.createElement('img'), s = document.createElement('span');
        b.type = 'button'; b.className = 'preset'; b.setAttribute('data-preset', p.id);
        i.alt = ''; i.width = 48; i.height = 48; b.appendChild(i); b.appendChild(s);
        b.addEventListener('click', function () { applyPreset(p); });
        $(host).appendChild(b);
        if (p.emoji) i.src = uri(E.render(presetOpts(p, true)).svg);
      });
    }
    make('presets-initials', PRESETS_INITIALS); make('presets-emoji', PRESETS_EMOJI);
  }
  function buildEmojiGrid() {
    EMOJI_PICKER.forEach(function (e) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = e; b.setAttribute('aria-label', e);
      b.addEventListener('click', function () { $('f-emoji').value = e; onChange(); });
      $('emoji-grid').appendChild(b);
    });
  }
  function pair(rangeId, numId) {
    var r = $(rangeId), n = $(numId);
    r.addEventListener('input', function () { n.value = r.value; onChange(); });
    n.addEventListener('input', function () { if (n.value !== '' && isFinite(+n.value)) r.value = n.value; onChange(); });
    n.addEventListener('change', function () { state = collect(); n.value = r.value = state[NUM_KEY[numId]]; recalc(); });   // write the clamped value back
  }
  function colorPair(pickerId, hexId, key) {
    var p = $(pickerId), h = $(hexId);
    p.addEventListener('input', function () { h.value = p.value; h.classList.remove('bad'); onChange(); });
    h.addEventListener('input', function () {
      var ok = hexOk(h.value); h.classList.toggle('bad', !ok);
      if (ok) { p.value = hexOf(h.value); onChange(); }
    });
    h.addEventListener('blur', function () { h.value = hexOk(h.value) ? hexOf(h.value) : state[key]; h.classList.remove('bad'); });
  }
  function setColors(c) {
    $('f-bg').value = $('f-bg-hex').value = c.background;
    $('f-fg').value = $('f-fg-hex').value = c.color;
    onChange();
  }

  function init() {
    buildPresets(); buildEmojiGrid();
    pair('r-length', 'f-length'); pair('r-fs', 'f-fs'); pair('r-es', 'f-es'); pair('r-size', 'f-size'); pair('r-height', 'f-height');
    colorPair('f-bg', 'f-bg-hex', 'background'); colorPair('f-fg', 'f-fg-hex', 'color');
    ['f-text', 'f-emoji'].forEach(function (id) { $(id).addEventListener('input', onChange); });
    $('f-derive').addEventListener('change', onChange);
    ['f-upper', 'f-bold', 'f-italic', 'f-underline', 'f-autofit'].forEach(function (id) { $(id).addEventListener('change', onChange); });
    all('input[name="mode"],input[name="shape"],input[name="format"]').forEach(function (r) { r.addEventListener('change', onChange); });
    $('b-fromname').addEventListener('click', function () { setColors(E.colorFromText(state.mode === 'emoji' ? state.emoji : state.text)); });
    $('b-random').addEventListener('click', function () { setColors(E.randomColors()); });
    $('b-download').addEventListener('click', download);
    $('b-copy').addEventListener('click', copy);
    $('b-link').addEventListener('click', copyLink);
    $('b-reset').addEventListener('click', reset);
    all('.langs button').forEach(function (b) { b.addEventListener('click', function () { setLang(b.getAttribute('data-lang')); }); });
    $('theme-btn').addEventListener('click', function () {
      var th = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(THEME_KEY, th); } catch (e) {}
      applyTheme(th);
    });
    window.addEventListener('hashchange', function () { state = E.parse(location.hash); populate(state); recalc(); });
    window.addEventListener('resize', recalc);

    var saved = null;
    try { saved = localStorage.getItem(LANG_KEY); } catch (e) {}
    lang = LANGS.indexOf(saved) !== -1 ? saved : DEFAULT_LANG;
    state = location.hash.length > 1 ? E.parse(location.hash) : E.normalize({});
    populate(state);
    applyLang();
    recalc();
  }
  init();
})();
