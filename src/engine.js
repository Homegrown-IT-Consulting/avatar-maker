/* Avatar Maker engine: initials / emoji avatar -> SVG string (+ PNG in the browser).
 *
 * One classic script, no dependencies. build.py inlines it into the tool (at the ENGINE marker in
 * src/app.html); Node loads it with require() for the tests. Everything except toPngBlob() and the
 * canvas text measurer is pure: same options in, same SVG out.
 *
 * API (global AvatarEngine, or module.exports):
 *   DEFAULTS, normalize(opts, warnings?)         clamp and validate user options
 *   graphemes(str), initialsFrom(text, opts)     text -> the letters that go on the avatar
 *   render(opts, measure?)                       -> { svg, width, height, text, fontSize, fitted, overflow, maxWidth }
 *   toPngBlob(result, scale?)                    -> Promise<Blob> (browser only; rasterises the same SVG)
 *   contrast(fg, bg), pickTextColor(bg), colorFromText(text), randomColors(rng?)
 *   serialize(opts), parse(string)               settings <-> URL hash string (only non-default values)
 *   fileName(result, ext)
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AvatarEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TEXT_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
  var EMOJI_FONT = "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', 'Twemoji Mozilla', sans-serif";
  var LIMITS = { size: [16, 1024], height: [16, 1024], fontSize: [10, 100], emojiSize: [20, 100], length: [1, 4] };
  var MAX_TEXT = 200;
  var MAX_PNG_SIDE = 4096;
  var MAX_SUPERSAMPLED_SIDE = 4096;    // longest side of the temporary big canvas used to anti-alias the PNG

  var DEFAULTS = {
    mode: 'initials', text: 'Jan de Vries', derive: 'auto', length: 2,
    background: '#0b80b8', color: '#ffffff',
    size: 256, height: 128, shape: 'rounded',
    fontSize: 42, autoFit: true,
    bold: false, italic: false, underline: false, uppercase: true,
    emoji: '\uD83E\uDD8A', emojiSize: 55, format: 'png'
  };
  var KEYS = Object.keys(DEFAULTS);
  var ENUMS = { mode: ['initials', 'emoji'], derive: ['auto', 'name', 'asis'], shape: ['rounded', 'square', 'rectangle'], format: ['png', 'svg'] };
  var BOOLS = ['autoFit', 'bold', 'italic', 'underline', 'uppercase'];

  // Lower-case name particles that are skipped when initials are derived from a name (Jan van der Berg -> JB).
  var PARTICLES = ['van', 'de', 'der', 'den', 'ter', 'ten', 'te', 'het', 't', "'t", 'von', 'vom', 'zu', 'zur', 'zum',
    'di', 'da', 'del', 'della', 'dos', 'du', 'la', 'le', 'les', 'el', 'al', 'bin', 'ibn', 'af', 'av', 'op'];

  /* ------------------------------------------------------------ text helpers */
  var seg = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

  function graphemes(s) {
    s = String(s == null ? '' : s);
    if (!s) return [];
    if (seg) {
      var out = [];
      var it = seg.segment(s)[Symbol.iterator]();
      for (var n = it.next(); !n.done; n = it.next()) out.push(n.value.segment);
      return out;
    }
    return Array.from(s);
  }

  function cleanText(s, max) {
    s = String(s == null ? '' : s);
    if (s.toWellFormed) s = s.toWellFormed();
    s = s.replace(/[\t\n\r\u2028\u2029]+/g, ' ')
         .replace(/[\u0000-\u001f\u007f\ufffe\uffff]/g, '')       // not allowed in XML 1.0 / control characters
         .replace(/[\u202a-\u202e\u2066-\u2069]/g, '');            // bidi overrides could reorder the label
    var g = graphemes(s);
    return g.length > max ? g.slice(0, max).join('') : s;
  }

  function leadStrip(w) { return w.replace(/^[\p{P}\p{Z}]+/u, ''); }
  function firstGrapheme(w) { var g = graphemes(leadStrip(w)); return g.length ? g[0] : ''; }
  function upper(s, locale) { try { return s.toLocaleUpperCase(locale); } catch (e) { return s.toUpperCase(); } }

  /* Initials from a name or from text the user typed as initials.
     opts: length 1-4 (default 2), derive 'auto'|'name'|'asis', uppercase (default true), locale.
     auto: text with a space is a name, text without a space is used as is. */
  function initialsFrom(text, opts) {
    opts = opts || {};
    var L = clampInt(opts.length, LIMITS.length[0], LIMITS.length[1], DEFAULTS.length);
    var t = cleanText(text, MAX_TEXT).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    var derive = opts.derive || 'auto';
    var mode = derive === 'auto' ? (/\s/.test(t) ? 'name' : 'asis') : derive;
    var out = '';
    var words = t.split(' ').filter(function (w) { return /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(w); });
    if (mode === 'name' && words.length) {
      var kept = words.filter(function (w) { return PARTICLES.indexOf(w) === -1; });
      if (!kept.length) kept = words;
      if (kept.length === 1) {
        out = graphemes(leadStrip(kept[0])).slice(0, L).join('');
      } else {
        var picks;
        if (kept.length <= L) picks = kept;
        else if (L === 1) picks = [kept[0]];
        else picks = kept.slice(0, L - 1).concat(kept[kept.length - 1]);   // first names, then the last word
        out = picks.map(firstGrapheme).join('');
      }
    } else {
      out = graphemes(t.replace(/\s+/g, '')).slice(0, L).join('');
    }
    if (opts.uppercase !== false) out = upper(out, opts.locale);
    return graphemes(out).slice(0, L).join('');                            // uppercase can lengthen (ss): cut again
  }

  function pickEmoji(s) {
    var g = graphemes(cleanText(s, 32));
    for (var i = 0; i < g.length; i++) if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(g[i])) return g[i];
    return g.length ? g[0] : '';
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------ options */
  function clampInt(v, lo, hi, dflt) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n)) return dflt;
    return Math.min(hi, Math.max(lo, Math.round(n)));
  }

  function normHex(v) {
    var s = String(v == null ? '' : v).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(s)) s = s.replace(/(.)/g, '$1$1');
    return /^[0-9a-f]{6}$/i.test(s) ? '#' + s.toLowerCase() : null;
  }

  function toBool(v, dflt) {
    if (typeof v === 'boolean') return v;
    if (v === 1 || v === '1' || v === 'true') return true;
    if (v === 0 || v === '0' || v === 'false') return false;
    return dflt;
  }

  /* Returns a complete, valid options object. Unknown keys are dropped; bad values fall back to the default
     (a message is pushed to `warnings` when one is given). */
  function normalize(input, warnings) {
    input = input && typeof input === 'object' ? input : {};
    var o = {};
    var warn = function (m) { if (warnings) warnings.push(m); };
    KEYS.forEach(function (k) {
      var d = DEFAULTS[k], v = input[k];
      if (v === undefined || v === null) { o[k] = d; return; }
      if (ENUMS[k]) {
        if (ENUMS[k].indexOf(v) === -1) { warn(k + ': invalid value, using ' + d); o[k] = d; } else o[k] = v;
      } else if (BOOLS.indexOf(k) !== -1) {
        o[k] = toBool(v, d);
      } else if (k === 'background' || k === 'color') {
        var h = normHex(v);
        if (!h) warn(k + ': not a hex colour, using ' + d);
        o[k] = h || d;
      } else if (LIMITS[k]) {
        var n = clampInt(v, LIMITS[k][0], LIMITS[k][1], d);
        if (String(n) !== String(Math.round(parseFloat(v)))) warn(k + ': adjusted to ' + n);
        o[k] = n;
      } else if (k === 'text') {
        o[k] = cleanText(v, MAX_TEXT);
      } else if (k === 'emoji') {
        o[k] = cleanText(v, 32);
      } else {
        o[k] = v;
      }
    });
    return o;
  }

  /* ------------------------------------------------------------ colour */
  function rgb(hex) { var h = normHex(hex) || '#000000'; return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function lum(hex) {
    var c = rgb(hex).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var x = lum(a), y = lum(b);
    return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100;
  }
  function pickTextColor(bg) { return contrast('#ffffff', bg) >= contrast('#0d1424', bg) ? '#ffffff' : '#0d1424'; }
  function hsl(h, s, l) {
    var a = s * Math.min(l, 1 - l);
    var f = function (n) { var k = (n + h / 30) % 12; var c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return ('0' + Math.round(c * 255).toString(16)).slice(-2); };
    return '#' + f(0) + f(8) + f(4);
  }
  function hash32(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
  /* Stable colour from text: the same name always gets the same background; white text keeps >= 4.5:1. */
  function colorFromText(text) {
    var h = hash32(String(text || '').trim().toLowerCase()) % 360, l = 0.42, bg = hsl(h, 0.55, l);
    while (contrast('#ffffff', bg) < 4.5 && l > 0.12) { l -= 0.02; bg = hsl(h, 0.55, l); }
    return { background: bg, color: '#ffffff' };
  }
  function randomColors(rng) {
    rng = rng || Math.random;
    var bg = hsl(Math.floor(rng() * 360), 0.45 + rng() * 0.25, 0.3 + rng() * 0.3);
    return { background: bg, color: pickTextColor(bg) };
  }

  /* ------------------------------------------------------------ measuring */
  function isWide(cp) { return (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0x20000 && cp <= 0x3fffd); }
  /* Fallback width estimate (Node tests, or a page without canvas): em fractions of a typical sans-serif. */
  function estimateWidth(text, st) {
    var w = 0;
    graphemes(text).forEach(function (g) {
      var cp = g.codePointAt(0), f;
      if (isWide(cp) || /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g)) f = 1.0;
      else if (/[ijlI1.,:;'|!]/.test(g)) f = 0.32;
      else if (/[mwMW]/.test(g)) f = 0.9;
      else if (/\p{Lu}/u.test(g)) f = 0.7;
      else f = 0.58;
      w += f;
    });
    return w * st.fontSize * (st.bold ? 1.06 : 1);
  }
  function canvasMeasurer() {
    if (typeof document === 'undefined') return null;
    var ctx;
    try { ctx = document.createElement('canvas').getContext('2d'); } catch (e) { return null; }
    if (!ctx) return null;
    var font = function (st) { ctx.font = (st.italic ? 'italic ' : '') + (st.bold ? '700 ' : '400 ') + st.fontSize + 'px ' + st.family; };
    var m = function (text, st) { font(st); return ctx.measureText(text).width; };
    // the real ink box of the glyphs (what is actually painted, descenders and italic overhang included), relative to the
    // centre of the text and to its baseline. Older browsers without actualBoundingBox keep the estimate in layout().
    m.ink = function (text, st) {
      font(st); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      var t = ctx.measureText(text);
      if (typeof t.actualBoundingBoxAscent !== 'number') return null;
      return { left: t.actualBoundingBoxLeft, right: t.actualBoundingBoxRight, ascent: t.actualBoundingBoxAscent, descent: t.actualBoundingBoxDescent };
    };
    // the painted box of a (colour) glyph string, found by drawing it and scanning the pixels: measureText has no usable ink box for
    // emoji, and the glyph box differs per engine and per emoji. In em, relative to the centre of the text and its baseline.
    var paintCache = {}, paintCount = 0;
    m.paint = function (text, family) {
      var key = family + '|' + text;
      if (Object.prototype.hasOwnProperty.call(paintCache, key)) return paintCache[key];
      var res = null;
      try {
        var S = 100, W = 420, H = 320, bx = 210, by = 200;
        var c = document.createElement('canvas'); c.width = W; c.height = H;
        var x = c.getContext('2d', { willReadFrequently: true });
        x.font = S + 'px ' + family; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = '#000';
        x.fillText(text, bx, by);
        var d = x.getImageData(0, 0, W, H).data, x0 = W, x1 = -1, y0 = H, y1 = -1;
        for (var yy = 0; yy < H; yy++) for (var xx = 0; xx < W; xx++) {
          if (d[(yy * W + xx) * 4 + 3] > 24) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
        }
        // empty (no glyph, or canvas reads blocked by privacy settings) or touching the border (not measured completely): no answer
        if (x1 >= 0 && x0 > 0 && y0 > 0 && x1 < W - 1 && y1 < H - 1) {
          res = { left: (bx - x0) / S, right: (x1 + 1 - bx) / S, ascent: (by - y0) / S, descent: (y1 + 1 - by) / S };
        }
      } catch (e) { res = null; }
      if (paintCount++ > 300) { paintCache = {}; paintCount = 0; }
      paintCache[key] = res;
      return res;
    };
    return m;
  }

  /* ------------------------------------------------------------ render */
  function layout(o, measure) {
    var w = o.size;
    var h = o.shape === 'rectangle' ? o.height : o.size;
    var shorter = Math.min(w, h);
    var emoji = o.mode === 'emoji';
    var text = emoji ? pickEmoji(o.emoji) : initialsFrom(o.text, o);
    var family = emoji ? EMOJI_FONT : TEXT_FONT;
    var fs = (emoji ? o.emojiSize : o.fontSize) / 100 * shorter;
    // visible glyph height as a fraction of the font size (measured in Chromium): capitals and digits are about
    // 0.72 em tall, lower case with descenders about 1 em, CJK and emoji ink reaches past the em box
    var lineFactor = emoji ? 1.15
      : /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]|[\ud840-\ud87f]/.test(text) ? 1.3   // fallback CJK fonts differ per browser
      : (/^[\p{Lu}\p{N}]+$/u.test(text) ? 0.75 : 1.0);
    // the bar hangs 0.52 em below the middle line (the text is centred on cap height), so the symmetric box is 1.04 em
    if (o.underline && !emoji) lineFactor = Math.max(lineFactor + 0.2, 1.1);
    // letters that hang below the baseline (Q tail, J hook, g, y ...): the estimate used when the browser gives no ink box
    var hangs = /[QJgjpqy,;]/.test(text);
    if (o.underline && !emoji && hangs) lineFactor += 0.2;
    var res = { width: w, height: h, text: text, family: family, fontSize: fs, fitted: false, overflow: false, maxWidth: 0, x: w / 2, y: h / 2, barTop: 0 };
    if (!text) return res;
    var st = function (size) { return { fontSize: size, bold: !emoji && o.bold, italic: !emoji && o.italic, family: family }; };
    var maxW = function (size) {
      if (o.shape === 'rounded') {                            // chord of the circle at the text's half height
        var r = shorter / 2, hh = size * lineFactor / 2;
        return 2 * Math.sqrt(Math.max(0, r * r - hh * hh)) * 0.94;
      }
      return w * 0.9;
    };
    var maxH = (o.shape === 'rounded' ? shorter * 0.9 : h * 0.86);
    var fits = function (size) { return measure(text, st(size)) <= maxW(size) + 0.01 && size * lineFactor <= maxH + 0.01; };
    // With a measurer that reports the ink box, fit the glyphs that are really painted (a Q tail, a J hook, an italic
    // overhang and the underline bar included) instead of estimating from the kind of letters. Ink scales linearly.
    // CJK uses it too: fallback CJK fonts differ per system (Noto, WenQuanYi, Droid ...) and their ink reaches past the 1.3 em
    // estimate in some of them, so only the painted box is reliable. Emoji keeps the estimate (colour glyph boxes differ).
    var unit = !emoji && measure.ink ? measure.ink(text, st(100)) : null;
    // where the text goes (anchor x and baseline y, in px, for a font size) and where the underline bar starts (em under the baseline)
    var place = function (size) {
      return { x: w / 2, y: h / 2 + (emoji ? 0.36 : 0.35) * size, barTop: o.underline && !emoji ? (hangs ? 0.3 : 0.1) : 0 };
    };
    if (unit) {
      var tw = measure(text, st(100)) / 100, k = { l: unit.left / 100, r: unit.right / 100, a: unit.ascent / 100, d: unit.descent / 100 };
      var half = o.underline ? tw / 2 : 0;
      // the bar is 0.07 em thick and starts 0.1 em under the baseline, or 0.06 em under the lowest ink (tail of a Q, hook of a J)
      var barTop = o.underline ? Math.max(0.1, k.d + 0.06) : 0, barBottom = o.underline ? barTop + 0.07 : 0;
      var R = shorter / 2;
      // everything that is painted (letters and bar) is one box around the anchor; that box is what gets centred and fitted
      var xl = Math.max(k.l, half), xr = Math.max(k.r, half), up = k.a, down = Math.max(k.d, barBottom);
      fits = function (size) {
        var hw = (xl + xr) / 2 * size, hh = (up + down) / 2 * size;
        if (o.shape === 'rounded') return Math.hypot(hw, hh) <= R * 0.92 + 0.01;
        return hw <= w * 0.45 + 0.01 && hh <= h * 0.43 + 0.01;
      };
      place = function (size) { return { x: w / 2 - (xr - xl) / 2 * size, y: h / 2 + (up - down) / 2 * size, barTop: barTop }; };
    } else if (emoji && measure.paint) {
      var pe = measure.paint(text, family);               // the real painted box of this emoji in this browser
      if (pe) place = function (size) { return { x: w / 2 - (pe.right - pe.left) / 2 * size, y: h / 2 + (pe.ascent - pe.descent) / 2 * size, barTop: 0 }; };
    }
    var size = fs;
    if (!fits(fs)) {                                           // largest size that fits (maxW shrinks as the size grows: bisect)
      var lo = 1, hi = fs;
      for (var i = 0; i < 24; i++) { var mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      size = lo;
    }
    if (o.autoFit) {
      res.fitted = size < fs;
      res.fontSize = size;
      res.maxWidth = maxW(size);
      res.overflow = !fits(size) && size > 1;
    } else {
      res.maxWidth = maxW(fs);
      res.overflow = size < fs;                                // it would have been shrunk: it breaks out as it stands
    }
    res.fontSize = Math.max(1, Math.round(res.fontSize * 100) / 100);
    var at = place(res.fontSize);
    res.x = at.x; res.y = at.y; res.barTop = at.barTop;
    return res;
  }

  function num(n) { return String(Math.round(n * 100) / 100); }

  function render(opts, measure) {
    var o = normalize(opts);
    measure = measure || canvasMeasurer() || estimateWidth;
    var L = layout(o, measure);
    var w = L.width, h = L.height, emoji = o.mode === 'emoji';
    var shape = o.shape === 'rounded'
      ? '<circle cx="' + num(w / 2) + '" cy="' + num(h / 2) + '" r="' + num(w / 2) + '" fill="' + o.background + '"/>'
      : '<rect width="' + num(w) + '" height="' + num(h) + '" fill="' + o.background + '"/>';
    var label = L.text ? esc(L.text) : '';
    var body = '';
    if (L.text) {
      // numeric x and y only (no dy in em): every SVG viewer and editor then puts the text at the same place
      var attrs = ' x="' + num(L.x) + '" y="' + num(L.y) + '" text-anchor="middle"' +
        ' font-family="' + esc(L.family) + '" font-size="' + num(L.fontSize) + '"';
      if (!emoji) {
        attrs += ' font-weight="' + (o.bold ? '700' : '400') + '"' + (o.italic ? ' font-style="italic"' : '') + ' fill="' + o.color + '"';
      }
      body = '<text' + attrs + '>' + esc(L.text) + '</text>';
      if (!emoji && o.underline) {
        // drawn as a bar, not text-decoration: browsers break that line around descenders (the hook of a J)
        var tw = measure(L.text, { fontSize: L.fontSize, bold: o.bold, italic: o.italic, family: L.family });
        var thick = Math.max(1, L.fontSize * 0.07);
        body += '<rect x="' + num(L.x - tw / 2) + '" y="' + num(L.y + L.fontSize * L.barTop) + '" width="' + num(tw) +
          '" height="' + num(thick) + '" fill="' + o.color + '"/>';
      }
    }
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h +
      '" role="img" aria-label="' + (label || 'avatar') + '"><title>' + (label || 'avatar') + '</title>' + shape + body + '</svg>';
    return { svg: svg, width: w, height: h, text: L.text, fontSize: L.fontSize, fitted: L.fitted, overflow: L.overflow, maxWidth: L.maxWidth, options: o };
  }

  /* Browser only: rasterise the SVG of a render() result to a PNG Blob. scale 1 = CSS pixels = file pixels.
     The SVG is drawn 2 or 4 times larger and shrunk back in halving steps (area averaging): that gives true anti-aliased
     edges and sharp emoji; drawing the SVG straight at the final size left the circle edge and the emoji soft. */
  function toPngBlob(result, scale) {
    return new Promise(function (resolve, reject) {
      if (typeof document === 'undefined') { reject(new Error('toPngBlob needs a browser')); return; }
      var s = Math.max(0.1, Math.min(scale || 1, MAX_PNG_SIDE / Math.max(result.width, result.height)));
      var W = Math.max(1, Math.round(result.width * s)), H = Math.max(1, Math.round(result.height * s));
      var img = new Image();
      var raster = function (k) {
        var big = document.createElement('canvas');
        big.width = W * k; big.height = H * k;
        var bx = big.getContext('2d');
        bx.drawImage(img, 0, 0, big.width, big.height);
        var cur = big;
        while (cur.width > W) {                               // halve until the final size (k is 1, 2 or 4)
          var n = document.createElement('canvas');
          n.width = cur.width / 2; n.height = cur.height / 2;
          var nx = n.getContext('2d');
          nx.imageSmoothingEnabled = true; nx.imageSmoothingQuality = 'high';
          nx.drawImage(cur, 0, 0, n.width, n.height);
          if (cur !== big) { cur.width = 0; cur.height = 0; }
          cur = n;
        }
        if (cur !== big) { big.width = 0; big.height = 0; }
        return cur;
      };
      img.onload = function () {
        try {
          var k = 1;
          while (k < 4 && Math.max(W, H) * k * 2 <= MAX_SUPERSAMPLED_SIDE) k *= 2;
          var out;
          try { out = raster(k); } catch (e) { if (k === 1) throw e; out = raster(1); }   // no memory for the big canvas: plain size
          out.toBlob(function (b) { b ? resolve(b) : reject(new Error('PNG encoding failed')); }, 'image/png');
        } catch (e) { reject(e); }
      };
      img.onerror = function () { reject(new Error('SVG could not be rendered')); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(result.svg);
    });
  }

  function fileName(result, ext) {
    var base = String(result.text || '').replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 12) || 'avatar';
    var size = result.width === result.height ? String(result.width) : result.width + 'x' + result.height;
    return 'avatar-' + base + '-' + size + '.' + (ext || 'png');
  }

  /* ------------------------------------------------------------ share link state */
  function serialize(opts) {
    var o = normalize(opts), parts = [];
    KEYS.forEach(function (k) {
      if (o[k] === DEFAULTS[k]) return;
      var v = typeof o[k] === 'boolean' ? (o[k] ? '1' : '0') : o[k];
      parts.push(k + '=' + encodeURIComponent(v));
    });
    return parts.join('&');
  }
  function parse(str) {
    var raw = {};
    String(str == null ? '' : str).replace(/^[#?]/, '').split('&').forEach(function (p) {
      if (!p) return;
      var i = p.indexOf('=');
      var k = i < 0 ? p : p.slice(0, i), v = i < 0 ? '' : p.slice(i + 1);
      if (KEYS.indexOf(k) === -1) return;
      try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { return; }
      raw[k] = v;
    });
    return normalize(raw);
  }

  return {
    DEFAULTS: DEFAULTS, LIMITS: LIMITS, TEXT_FONT: TEXT_FONT, EMOJI_FONT: EMOJI_FONT,
    normalize: normalize, graphemes: graphemes, initialsFrom: initialsFrom, pickEmoji: pickEmoji,
    render: render, toPngBlob: toPngBlob, fileName: fileName,
    contrast: contrast, pickTextColor: pickTextColor, colorFromText: colorFromText, randomColors: randomColors,
    serialize: serialize, parse: parse, estimateWidth: estimateWidth, canvasMeasurer: canvasMeasurer
  };
});
