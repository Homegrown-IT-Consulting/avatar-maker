// In-page checks for the BUILT landing page (site/index.html). One async function expression, same contract as ui_checks.js.
async () => {
  const out = { checks: 0, failures: [] };
  const ok = (name, cond, info) => { out.checks++; if (!cond) out.failures.push(name + (info !== undefined ? ': ' + info : '')); };
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lang = (l) => document.querySelector('.langs button[data-lang="' + l + '"]').click();
  const svgOf = () => decodeURIComponent($('m-pv').src.split(',').slice(1).join(','));
  const errors = [], csp = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  document.addEventListener('securitypolicyviolation', (e) => csp.push(e.violatedDirective + ' ' + e.blockedURI));

  lang('nl'); await sleep(40);
  ok('lang nl', document.documentElement.lang === 'nl');
  ok('title nl', document.title.startsWith('Avatar Maker'));
  ok('hero is a real h1', document.querySelectorAll('h1').length === 1 && document.querySelector('h1').textContent.length > 10);
  ok('no empty data-t element in NL', Array.from(document.querySelectorAll('[data-t]')).every((e) => e.textContent.trim().length > 0), Array.from(document.querySelectorAll('[data-t]')).filter((e) => !e.textContent.trim()).map((e) => e.dataset.t).join(','));
  ok('mini generator: preview is the real engine output', $('m-pv').src.startsWith('data:image/svg+xml') && /JV/.test(svgOf()), svgOf().slice(0, 120));
  ok('mini generator: alt text names the initials', /JV/.test($('m-pv').alt), $('m-pv').alt);
  ok('open link points at the tool', /^app\//.test($('m-open').getAttribute('href')));

  // typing
  const txt = $('m-text'); txt.value = 'Ada Lovelace'; txt.dispatchEvent(new Event('input', { bubbles: true })); await sleep(30);
  ok('typing updates the preview', /AL/.test(svgOf()));
  ok('typing updates the open link', decodeURIComponent($('m-open').getAttribute('href')).includes('text=Ada Lovelace'), $('m-open').getAttribute('href'));
  txt.value = '<script>alert(1)</script>'; txt.dispatchEvent(new Event('input', { bubbles: true })); await sleep(30);
  ok('hostile text stays text in the preview', !/<script/i.test(svgOf()));
  txt.value = ''; txt.dispatchEvent(new Event('input', { bubbles: true })); await sleep(30);
  ok('empty text: alt says so', /nog geen tekst/.test($('m-pv').alt), $('m-pv').alt);
  txt.value = 'Ada Lovelace'; txt.dispatchEvent(new Event('input', { bubbles: true }));

  // looks
  const looks = Array.from(document.querySelectorAll('#m-looks .look'));
  ok('six looks for initials', looks.length === 6, looks.length);
  const before = svgOf(); looks[2].click(); await sleep(30);
  ok('a look changes the avatar', svgOf() !== before && /#c2410c/i.test(svgOf()));
  ok('look has aria-pressed and a name', document.querySelector('#m-looks .look[aria-pressed=true]') && looks.every((b) => b.getAttribute('aria-label')));
  const sq = document.querySelector('input[name="m-shape"][value="square"]'); sq.click(); await sleep(30);
  ok('shape square', /<rect[^>]*width="256"/.test(svgOf()) && !/<circle/.test(svgOf()));
  document.querySelector('input[name="m-shape"][value="rounded"]').click();
  document.querySelector('input[name="m-mode"][value="emoji"]').click(); await sleep(40);
  ok('emoji mode: four looks, text disabled', document.querySelectorAll('#m-looks .look').length === 4 && $('m-text').disabled === true);
  ok('emoji mode: svg holds the emoji', /\uD83E\uDD8A/.test(svgOf()));
  ok('emoji mode: open link says mode=emoji', decodeURIComponent($('m-open').getAttribute('href')).includes('mode=emoji'));
  document.querySelector('input[name="m-mode"][value="initials"]').click(); await sleep(30);
  ok('back to initials: text enabled', $('m-text').disabled === false);

  // use-case links carry a size into the tool
  const sizes = Array.from(document.querySelectorAll('#gebruik .card a.btn')).map((a) => a.getAttribute('href'));
  ok('use-case links: 512, 500, 192, 512', JSON.stringify(sizes) === JSON.stringify(['app/#size=512', 'app/#size=500', 'app/#size=192', 'app/#size=512']), sizes.join(' '));
  ok('four use cases named', ['Slack', 'GitHub', 'GitLab', 'Jira'].every((n) => document.getElementById('gebruik').textContent.includes(n)));

  // honesty: claims that must be on the page, and claims that must not
  const body = document.body.textContent;
  ok('page never claims Safari works', !/Safari (werkt|works|funktioniert)/i.test(body));
  ok('no emoji or pictographs in the page text outside the mini generator', !/\p{Extended_Pictographic}/u.test(Array.from(document.querySelectorAll('body *')).filter((e) => !e.closest('#mini') && e.children.length === 0 && e.tagName !== 'SCRIPT').map((e) => e.textContent).join(' ')));
  ok('no address in the HTML', !/@[a-z0-9-]+\.[a-z]{2,}/i.test(document.documentElement.outerHTML.replace(/https?:\/\/[^"' ]+/g, '')));
  ok('changelog section has the version', /0\.\d+\.\d+/.test($('changelog').textContent));
  ok('download link and checksum', /download\/avatar-maker-v[\d.]+\.html$/.test(document.querySelector('#download .btn').getAttribute('href')) && /^[0-9a-f]{64}$/.test(document.querySelector('#download code').textContent.trim()));
  ok('footer: credit, version, date, licence', !!document.querySelector('footer a[href="https://homegrown-it.cloud"]') && /^\d+\.\d+\.\d+$/.test(document.querySelector('footer [data-hg-version]').textContent) && /EUPL-1\.2/.test(document.querySelector('footer').textContent) && !!document.querySelector('footer svg.hg-logo'));

  // languages
  for (const l of ['en', 'de', 'nl']) {
    lang(l); await sleep(40);
    ok('lang attr ' + l, document.documentElement.lang === l);
    ok('no empty data-t in ' + l, Array.from(document.querySelectorAll('[data-t]')).every((e) => e.textContent.trim()), Array.from(document.querySelectorAll('[data-t]')).filter((e) => !e.textContent.trim()).map((e) => e.dataset.t).join(','));
    ok('no raw {placeholder} left in ' + l, !/\{(file|text)\}/.test(Array.from(document.body.querySelectorAll(':not(script)')).filter((e) => e.children.length === 0).map((e) => e.textContent).join(' ')));
    ok('download label ' + l, /avatar-maker-v/.test(document.querySelector('#download .btn').textContent));
    ok('changelog follows ' + l, $('changelog-body').textContent.length > 40);
    ok('aria-pressed ' + l, document.querySelector('.langs button[data-lang="' + l + '"]').getAttribute('aria-pressed') === 'true');
    ok('nav label translated ' + l, !!document.querySelector('nav.top').getAttribute('aria-label'));
    ok('mini alt follows language ' + l, $('m-pv').alt.length > 5);
  }
  lang('en'); await sleep(30);
  ok('typed name survives a language switch', $('m-text').value === 'Ada Lovelace');
  $('m-text').value = ''; $('m-text').dispatchEvent(new Event('input', { bubbles: true }));
  lang('nl'); await sleep(20);
  ok('empty field stays empty (example name only replaces the example)', $('m-text').value === '');
  ok('language saved', localStorage.getItem('avatar-maker-lang') === 'nl');
  $('theme-btn').click(); const th = document.documentElement.getAttribute('data-theme');
  ok('theme toggles and saves', (th === 'dark' || th === 'light') && localStorage.getItem('avatar-maker-theme') === th);
  $('theme-btn').click();

  // accessibility basics
  const noName = Array.from(document.querySelectorAll('a,button,input')).filter((e) => !e.closest('[hidden]') && !(e.getAttribute('aria-label') || (e.labels && e.labels.length) || e.textContent.trim() || e.title)).map((e) => e.outerHTML.slice(0, 60));
  ok('every link, button and input has a name', noName.length === 0, noName.join(' | '));
  const ids = Array.from(document.querySelectorAll('[id]')).map((e) => e.id);
  ok('ids are unique', new Set(ids).size === ids.length);
  ok('exactly one h1; h2s present', document.querySelectorAll('h1').length === 1 && document.querySelectorAll('h2').length >= 6);
  const bad = Array.from(document.querySelectorAll('a[href^="#"]')).filter((a) => a.getAttribute('href').length > 1 && !document.getElementById(a.getAttribute('href').slice(1))).map((a) => a.getAttribute('href'));
  ok('every in-page link has a target', bad.length === 0, bad.join(','));
  ok('no horizontal overflow at this width', document.documentElement.scrollWidth <= document.documentElement.clientWidth, document.documentElement.scrollWidth + ' vs ' + document.documentElement.clientWidth);

  // demo video: present, loads only on play, captions track, caption language is English whatever the page language
  const v = document.querySelector('video.demo-video');
  ok('demo video: controls, playsinline, preload none, poster', !!v && v.controls && v.hasAttribute('playsinline') && v.getAttribute('preload') === 'none' && /demo-poster-v1\.jpg$/.test(v.getAttribute('poster')));
  ok('demo video: captions track (English)', !!v && !!v.querySelector('track[kind="captions"][srclang="en"][src="demo-v1.vtt"]'));
  ok('demo video: the MP4 was not requested before play', !performance.getEntriesByType('resource').some((r) => /demo-v1\.mp4/.test(r.name)), performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /demo/.test(n)).join(' '));
  for (const l of ['nl', 'en', 'de']) { lang(l); await sleep(20); ok('demo video: heading and aria-label in ' + l, document.querySelector('#demo h2').textContent.length > 8 && !!v.getAttribute('aria-label') && /90/.test(document.querySelector('#demo h2').textContent), document.querySelector('#demo h2').textContent); }
  lang('nl'); await sleep(20);

  ok('no uncaught errors', errors.length === 0, errors.join(' | '));
  ok('no CSP violations', csp.length === 0, csp.join(' | '));
  const net = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => !u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== location.origin);
  ok('no requests to other origins', net.length === 0, net.join(' '));
  return out;
}
