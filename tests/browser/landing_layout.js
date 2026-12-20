// Layout measurements of the landing page in the CURRENT window/frame. Returns a list of problems (empty = fine).
// Evaluate as: (<this file>)(document, window)
(d, w) => {
  const bad = [], de = d.documentElement, vw = de.clientWidth;
  if (de.scrollWidth > vw) {
    const wide = Array.from(d.querySelectorAll('body *')).filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > vw + 1 && !e.closest('.nav-links'); }).map((e) => (e.id || e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().right));
    bad.push('page overflows ' + de.scrollWidth + ' > ' + vw + ' ' + wide.slice(0, 4).join(','));
  }
  const bar = d.querySelector('nav.top .bar'), br = bar.getBoundingClientRect();
  if (bar.scrollWidth > bar.clientWidth + 1) bad.push('nav bar overflows');
  const langs = d.querySelector('.langs'), lr = langs.getBoundingClientRect();
  if (lr.right > vw + 0.5 || lr.left < -0.5) bad.push('language switch outside the viewport');
  const btns = Array.from(langs.querySelectorAll('button')).map((b) => Math.round(b.getBoundingClientRect().width));
  if (new Set(btns).size > 1) bad.push('language buttons differ in width ' + btns.join(','));
  if (btns.some((x) => x < 32)) bad.push('language buttons narrower than 32 px');
  const th = d.getElementById('theme-btn').getBoundingClientRect();
  if (th.right > vw + 0.5 || th.width < 32) bad.push('theme button clipped or shrunk');
  const links = Array.from(d.querySelectorAll('.nav-links a'));
  if (links.length !== 4 || links.some((a) => a.getBoundingClientRect().width < 20 || getComputedStyle(a).display === 'none')) bad.push('nav links missing');
  const strip = d.querySelector('.nav-links');
  if (vw >= 900) {
    if (strip.scrollWidth > strip.clientWidth + 1) bad.push('nav links do not fit at desktop width');
    const cta = d.querySelector('.nav-cta'), cr = cta.getBoundingClientRect();     // hidden before the links when space runs out (the hero has the same CTA)
    if (vw >= 1120 && (getComputedStyle(cta).display === 'none' || cr.right > vw + 0.5 || cta.scrollWidth > cta.clientWidth + 1)) bad.push('nav CTA hidden or clipped');
    if (br.height > 80) bad.push('nav wrapped to two rows at desktop width: ' + Math.round(br.height));
  }
  if (strip.scrollWidth > strip.clientWidth + 1) bad.push('nav links cut off (' + strip.scrollWidth + ' > ' + strip.clientWidth + ')');
  const brand = d.querySelector('.brand span'); if (vw >= 400 && brand.scrollWidth > brand.clientWidth + 1) bad.push('brand name truncated');
  const clipped = Array.from(d.querySelectorAll('.btn,.chip span,.card h3,summary')).filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map((e) => e.textContent.trim().slice(0, 24));
  if (clipped.length) bad.push('clipped text: ' + clipped.join(' | '));
  const tap = Array.from(d.querySelectorAll('.btn,.look,.chip span,.langs button,.icon-btn,summary')).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 34; }).map((e) => e.textContent.trim().slice(0, 16) || e.className);
  if (tap.length) bad.push('tap target under 34 px: ' + tap.slice(0, 3).join(','));
  const h1 = d.querySelector('h1').getBoundingClientRect(); if (h1.right > vw + 1) bad.push('h1 outside viewport');
  d.documentElement.style.scrollBehavior = 'auto';
  for (const a of d.querySelectorAll('.nav-links a')) {
    const el = d.getElementById(a.getAttribute('href').slice(1)); w.scrollTo(0, 0);
    el.scrollIntoView(); const top = el.querySelector('h2').getBoundingClientRect().top, barB = d.querySelector('nav.top').getBoundingClientRect().bottom;
    if (top < barB - 1) bad.push('anchor ' + a.getAttribute('href') + ' hidden under the bar (' + Math.round(top) + ' < ' + Math.round(barB) + ')');
  }
  w.scrollTo(0, 0); d.documentElement.style.scrollBehavior = '';
  return bad;
}
