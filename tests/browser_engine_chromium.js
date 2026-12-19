// Opens a test page in headless Chromium and prints the text of #result once it is marked done.
// Usage: PLAYWRIGHT_MODULE=/opt/data/playwright/node_modules/playwright CHROMIUM=/usr/bin/chromium node tests/browser_engine_chromium.js URL
'use strict';
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(process.argv[2]);
    await page.waitForSelector('#result[data-done]', { timeout: 120000 });
    const text = await page.textContent('#result');
    const r = JSON.parse(text);
    if (errors.length) r.pageErrors = errors;
    console.log(JSON.stringify(r));
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(2); });
