/* Avatar Maker landing page: language, theme and the live mini generator (the real engine).
 * Texts come from the JSON block #i18n (NL is also rendered into the markup). Language and theme use the same
 * localStorage keys as the tool, so a choice made here carries over. Nothing is sent anywhere. */
(function () {
  'use strict';
  var LANG_KEY = 'avatar-maker-lang', THEME_KEY = 'avatar-maker-theme';
  var D = JSON.parse(document.getElementById('i18n').textContent);
  var E = window.AvatarEngine;
  var $ = function (id) { return document.getElementById(id); };
  var lang = 'nl';

  function t(key, vars) {
    var s = (D[lang] && D[lang][key]) || D.nl[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(vars[k]); });
    return s;
  }

  var LOOKS_I = [
    { id: 'ocean', background: '#0b80b8', color: '#ffffff' },
    { id: 'forest', background: '#1b5e20', color: '#ffffff', bold: true },
    { id: 'sunset', background: '#c2410c', color: '#ffffff', bold: true },
    { id: 'graphite', background: '#263238', color: '#eceff1' },
    { id: 'rose', background: '#ad1457', color: '#ffffff', italic: true },
    { id: 'lavender', background: '#ede7f6', color: '#4527a0', bold: true }
  ];
  var LOOKS_E = [
    { id: 'fox', emoji: '\uD83E\uDD8A', background: '#ffe0b2' },
    { id: 'panda', emoji: '\uD83D\uDC3C', background: '#e0e0e0' },
    { id: 'rocket', emoji: '\uD83D\uDE80', background: '#0d1424', emojiSize: 60 },
    { id: 'sprout', emoji: '\uD83C\uDF31', background: '#c8e6c9' }
  ];
  var look = { initials: LOOKS_I[0], emoji: LOOKS_E[0] };

  function uri(svg) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }

  function optsFor(base, over) {
    var mode = document.querySelector('input[name="m-mode"]:checked').value;
    var o = { mode: mode, text: $('m-text').value, derive: 'auto', length: 2, size: 256, shape: document.querySelector('input[name="m-shape"]:checked').value };
    var l = base || look[mode];
    Object.keys(l).forEach(function (k) { if (k !== 'id') o[k] = l[k]; });
    if (over) Object.keys(over).forEach(function (k) { o[k] = over[k]; });
    return o;
  }

  function drawLooks() {
    var mode = document.querySelector('input[name="m-mode"]:checked').value;
    var list = mode === 'emoji' ? LOOKS_E : LOOKS_I, box = $('m-looks');
    box.textContent = '';
    list.forEach(function (l) {
      var b = document.createElement('button'), i = document.createElement('img');
      b.type = 'button'; b.className = 'look';
      b.setAttribute('aria-label', t((mode === 'emoji' ? 'e_' : 'p_') + l.id));
      b.setAttribute('aria-pressed', look[mode] === l ? 'true' : 'false');
      i.alt = ''; i.width = 44; i.height = 44;
      i.src = uri(E.render(optsFor(l, { size: 88 })).svg);
      b.appendChild(i);
      b.addEventListener('click', function () { look[mode] = l; draw(); drawLooks(); });
      box.appendChild(b);
    });
  }

  function draw() {
    var o = optsFor();
    var r = E.render(o);
    var img = $('m-pv');
    img.src = uri(r.svg);
    img.alt = r.text ? t('mini_alt', { text: r.text }) : t('mini_alt_empty');
    var hash = E.serialize(o);
    $('m-open').setAttribute('href', 'app/' + (hash ? '#' + hash : ''));
    var emoji = o.mode === 'emoji';
    $('m-text').disabled = emoji;
  }

  function applyLang() {
    document.documentElement.lang = lang;
    document.title = t('title');
    var md = document.querySelector('meta[name=description]'); if (md) md.setAttribute('content', t('description'));
    Array.prototype.forEach.call(document.querySelectorAll('[data-t]'), function (el) {
      var k = el.getAttribute('data-t'), s = t(k);
      if (k === 'dl_btn') s = t(k, { file: el.getAttribute('data-file') || '' });
      el.textContent = s;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-th]'), function (el) { el.innerHTML = t(el.getAttribute('data-th')); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-ta]'), function (el) {
      el.getAttribute('data-ta').split(';').forEach(function (pair) {
        var p = pair.split(':'); el.setAttribute(p[0], t(p[1]));
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.langs button'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-lang') === lang ? 'true' : 'false');
    });
    drawLooks(); draw();
  }

  function setLang(l) {
    if (!D[l]) l = 'nl';
    var wasDefault = $('m-text').value === t('mini_default');
    lang = l;
    try { localStorage.setItem(LANG_KEY, l); } catch (e) { /* storage blocked */ }
    if (wasDefault) $('m-text').value = t('mini_default');    // only replace the example name, never what the visitor typed
    applyLang();
  }

  function setTheme(next) {
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* storage blocked */ }
  }

  Array.prototype.forEach.call(document.querySelectorAll('.langs button'), function (b) {
    b.addEventListener('click', function () { setLang(b.getAttribute('data-lang')); });
  });
  $('theme-btn').addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme');
    if (!cur) cur = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    setTheme(cur === 'dark' ? 'light' : 'dark');
  });
  $('m-text').addEventListener('input', draw);
  Array.prototype.forEach.call(document.querySelectorAll('input[name="m-mode"],input[name="m-shape"]'), function (r) {
    r.addEventListener('change', function () { drawLooks(); draw(); });
  });

  var saved = null;
  try { saved = localStorage.getItem(LANG_KEY); } catch (e) { /* storage blocked */ }
  setLang(saved && D[saved] ? saved : 'nl');       // Dutch is the default language
})();
