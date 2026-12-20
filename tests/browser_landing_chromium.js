// Chromium run for the landing page: node tests/browser_landing_chromium.js URL [SHOT_DIR]
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const url = process.argv[2], shots = process.argv[3];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const checks = fs.readFileSync(path.join(__dirname, 'browser', 'landing_checks.js'), 'utf8');
  const layout = fs.readFileSync(path.join(__dirname, 'browser', 'landing_layout.js'), 'utf8');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox'] });
  const res = { engine: 'chromium', checks: 0, failures: [] };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'nl-NL' });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror ' + e));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.push(m.type() + ' ' + m.text()); });
    await page.goto(url); await page.waitForSelector('#m-pv[src^="data:image"]');
    const r = await page.evaluate('(' + checks + ')()');
    res.checks += r.checks; r.failures.forEach((f) => res.failures.push(f));
    res.checks++; if (errs.length) res.failures.push('console: ' + errs.join(' | '));
    // playback (H.264 in this Chromium): muted play, time advances, no error, captions track loaded
    const pb = await page.evaluate(async () => {
      const v = document.querySelector('video.demo-video'); v.muted = true;
      try { await v.play(); } catch (e) { return { err: String(e) }; }
      await new Promise((r) => setTimeout(r, 2500));
      return { t: v.currentTime, dur: v.duration, error: v.error && v.error.code, tracks: v.textTracks.length, cues: v.textTracks[0] && v.textTracks[0].cues ? v.textTracks[0].cues.length : -1 };
    });
    res.checks++; if (pb.err || pb.error || !(pb.t > 1) || !(pb.dur > 80 && pb.dur < 90)) res.failures.push('video playback: ' + JSON.stringify(pb));
    await page.evaluate(() => document.querySelector('video.demo-video').pause());
    for (const [w, h] of [[320, 640], [360, 740], [390, 800], [600, 900], [768, 900], [899, 900], [900, 900], [1100, 900], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const lang of ['nl', 'en', 'de']) for (const theme of ['light', 'dark']) for (const mode of ['initials', 'emoji']) {
        await page.evaluate(([l, t, m]) => {
          document.querySelector('.langs button[data-lang="' + l + '"]').click();
          document.documentElement.setAttribute('data-theme', t);
          document.querySelector('input[name="m-mode"][value="' + m + '"]').click();
          document.querySelectorAll('details').forEach((d) => { d.open = true; });
        }, [lang, theme, mode]);
        await page.waitForTimeout(30);
        const bad = await page.evaluate('(' + layout + ')(document, window)');
        res.checks++; if (bad.length) res.failures.push(`layout ${w}px ${lang} ${theme} ${mode}: ` + bad.join('; '));
      }
    }
    if (shots) {
      const snap = async (name, w, h, fn) => { await page.setViewportSize({ width: w, height: h }); await page.evaluate(fn); await page.waitForTimeout(200); await page.screenshot({ path: path.join(shots, 'landing-chromium-' + name + '.png'), fullPage: true }); };
      await snap('1440-nl-light', 1440, 900, () => { document.querySelector('[data-lang="nl"]').click(); document.documentElement.setAttribute('data-theme', 'light'); document.querySelector('input[name="m-mode"][value="initials"]').click(); document.querySelectorAll('details').forEach((d) => { d.open = false; }); });
      await snap('390-nl-light', 390, 800, () => {});
      await snap('1440-en-dark-emoji', 1440, 900, () => { document.querySelector('[data-lang="en"]').click(); document.documentElement.setAttribute('data-theme', 'dark'); document.querySelector('input[name="m-mode"][value="emoji"]').click(); });
      await snap('320-de-dark', 320, 640, () => { document.querySelector('[data-lang="de"]').click(); document.querySelector('input[name="m-mode"][value="initials"]').click(); });
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify(res));
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
