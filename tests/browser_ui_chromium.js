// Chromium run of the UI checks: node tests/browser_ui_chromium.js URL [SHOT_DIR]
// PLAYWRIGHT_MODULE=/opt/data/playwright/node_modules/playwright CHROMIUM=/usr/bin/chromium
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const url = process.argv[2], shots = process.argv[3];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const code = fs.readFileSync(path.join(__dirname, 'browser', 'ui_checks.js'), 'utf8');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox'] });
  const res = { engine: 'chromium', failures: [], checks: 0 };
  const fail = (m) => res.failures.push(m);
  const ok = (name, c, info) => { res.checks++; if (!c) fail(name + (info !== undefined ? ': ' + info : '')); };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, locale: 'nl-NL' });
    const page = await ctx.newPage();
    const errors = [], requests = [];
    page.on('pageerror', (e) => errors.push('pageerror ' + e));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/__csp_control/.test(m.text())) errors.push(m.type() + ' ' + m.text()); });   // the CSP control request is meant to be blocked
    page.on('request', (r) => requests.push(r.url()));
    await page.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); });
    await page.goto(url);
    await page.waitForSelector('#pv[src^="data:"]');

    // real download of the PNG and the SVG through the browser's download machinery
    const png = page.waitForEvent('download');
    await page.click('#b-download');
    const d = await png, f = path.join(shots || '/tmp', 'dl-' + d.suggestedFilename());
    await d.saveAs(f);
    const b = fs.readFileSync(f);
    ok('real PNG download: signature', b.slice(0, 4).toString('hex') === '89504e47', b.slice(0, 4).toString('hex'));
    ok('real PNG download: 256x256', b.readUInt32BE(16) === 256 && b.readUInt32BE(20) === 256, b.readUInt32BE(16) + 'x' + b.readUInt32BE(20));
    ok('real PNG download: name', d.suggestedFilename() === 'avatar-JV-256.png', d.suggestedFilename());
    await page.check('#o-svg');
    const svgd = page.waitForEvent('download');
    await page.click('#b-download');
    const sd = await svgd; await sd.saveAs(path.join(shots || '/tmp', 'dl-' + sd.suggestedFilename()));
    ok('real SVG download: name', sd.suggestedFilename() === 'avatar-JV-256.svg', sd.suggestedFilename());
    ok('real SVG download: content', fs.readFileSync(path.join(shots || '/tmp', 'dl-' + sd.suggestedFilename()), 'utf8').startsWith('<svg'));
    await page.check('#o-png');

    // keyboard: tab through the first controls and activate a preset with Enter
    await page.focus('#m-initials');
    await page.keyboard.press('Tab');                                   // leaves the radio group, lands on the first preset
    const focused = await page.evaluate(() => document.activeElement.className + '|' + (document.activeElement.dataset.preset || document.activeElement.id));
    ok('keyboard: Tab reaches the first preset', /preset/.test(focused) && /ocean/.test(focused), focused);
    await page.keyboard.press('Enter');
    ok('keyboard: Enter applies the preset', await page.inputValue('#f-bg-hex') === '#0b80b8');

    // the big in-page scenario
    const r = await page.evaluate('(' + code + ')()');
    res.checks += r.checks; r.failures.forEach(fail);

    // phase 4: hardening checks (PNG pixels, bad input, CSP control) in the same page, then the keyboard walk with real keys
    const hcode = fs.readFileSync(path.join(__dirname, 'browser', 'hardening_checks.js'), 'utf8');
    const hr = await page.evaluate('(' + hcode + ')()');
    res.checks += hr.checks; hr.failures.forEach((m) => fail('hardening: ' + m));
    await page.evaluate(() => document.getElementById('b-reset').click());
    const fw = eval(fs.readFileSync(path.join(__dirname, 'browser', 'focus_walk.js'), 'utf8'));
    await page.evaluate(fw.install);
    for (let i = 0; i < 110; i++) await page.keyboard.press('Tab');
    const walk = await page.evaluate(fw.analyse);
    ok('keyboard walk: ' + walk.stops + ' stops, names, focus indicators, footer reached', walk.problems.length === 0, walk.problems.join('; '));
    await page.evaluate(() => { document.getElementById('b-link').focus(); window.__fw = []; });
    for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+Tab');
    ok('keyboard: Shift+Tab walks back (no trap)', (await page.evaluate(() => window.__fw.length)) === 8);
    await page.evaluate(() => { document.getElementById('b-reset').click(); });
    await page.evaluate(() => { window.__csp = []; });

    ok('no console errors or warnings', errors.length === 0, errors.join(' | '));
    const csp = await page.evaluate(() => window.__csp);
    ok('no CSP violations', csp.length === 0, csp.join(' | '));
    const ext = requests.filter((u) => !/^(data|blob):/.test(u) && new URL(u).origin !== new URL(url).origin);
    ok('no requests to other origins', ext.length === 0, ext.join(' '));

    // layout: no horizontal overflow, in all languages, shapes and modes, at phone to desktop widths
    for (const [w, h] of [[320, 640], [390, 800], [768, 900], [1100, 800], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const lang of ['nl', 'en', 'de']) for (const variant of ['initials', 'rect', 'emoji']) {
        await page.evaluate(([l, v]) => {
          document.querySelector('.langs button[data-lang="' + l + '"]').click(); document.getElementById('b-reset').click();
          if (v === 'rect') document.getElementById('s-rect').click();
          if (v === 'emoji') document.getElementById('m-emoji').click();
        }, [lang, variant]);
        await page.waitForTimeout(40);
        const m = await page.evaluate(() => {
          const de = document.documentElement, bar = document.querySelector('header.bar'), pv = document.querySelector('.preview').getBoundingClientRect();
          const wide = Array.from(document.querySelectorAll('body *')).filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > de.clientWidth + 1 && !e.closest('.emojis'); }).map((e) => (e.id || e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().right));
          const labels = Array.from(document.querySelectorAll('.preset')).filter((p) => {      // label wider than its tile, or a word broken in two
            const s = p.querySelector('span'), range = document.createRange(); range.selectNodeContents(s);
            const pr = p.getBoundingClientRect(), sr = s.getBoundingClientRect();
            return sr.right > pr.right - 2 || sr.left < pr.left + 2 || Array.from(range.getClientRects()).length > s.textContent.trim().split(/\s+/).length;
          }).map((p) => p.textContent.trim());
          return { over: de.scrollWidth - de.clientWidth, wide: wide.slice(0, 5), previewH: pv.height, vh: innerHeight, barOver: bar.scrollWidth - bar.clientWidth, labels };
        });
        ok(`preset labels fit ${w}px ${lang} ${variant}`, m.labels.length === 0, m.labels.join(','));
        ok(`no overflow ${w}px ${lang} ${variant}`, m.over <= 0 && m.barOver <= 0, `over=${m.over} bar=${m.barOver} wide=${m.wide.join(',')}`);
        if (w <= 860) ok(`sticky preview leaves room ${w}px ${lang} ${variant}`, m.previewH <= m.vh * 0.45, `${Math.round(m.previewH)} of ${m.vh}`);
      }
    }
    // language buttons identical size
    await page.setViewportSize({ width: 390, height: 800 });
    const sizes = await page.evaluate(() => Array.from(document.querySelectorAll('.langs button')).map((b) => { const r = b.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }));
    ok('language buttons are the same size', new Set(sizes).size === 1, sizes.join(','));
    ok('tap targets >= 36px high', await page.evaluate(() => Array.from(document.querySelectorAll('.langs button,#theme-btn,.btn,.preset')).every((b) => b.getBoundingClientRect().height >= 36)));

    if (shots) {
      const snap = async (name, w, h, fn) => { await page.setViewportSize({ width: w, height: h }); if (fn) await page.evaluate(fn); await page.waitForTimeout(150); await page.screenshot({ path: path.join(shots, 'chromium-' + name + '.png'), fullPage: true }); };
      await snap('1440-nl-light', 1440, 900, () => { document.querySelector('[data-lang="nl"]').click(); document.getElementById('b-reset').click(); if (document.documentElement.dataset.theme === 'dark') document.getElementById('theme-btn').click(); });
      await snap('390-nl', 390, 800);
      await snap('1440-en-dark-emoji', 1440, 900, () => { document.querySelector('[data-lang="en"]').click(); document.getElementById('m-emoji').click(); if (document.documentElement.dataset.theme !== 'dark') document.getElementById('theme-btn').click(); document.querySelector('[data-preset="fox"]').click(); });
      await snap('1100-de-rect', 1100, 900, () => { document.querySelector('[data-lang="de"]').click(); document.getElementById('m-initials').click(); document.getElementById('s-rect').click(); document.getElementById('theme-btn').click(); });
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(res));
})().catch((e) => { console.error(e); process.exit(2); });
