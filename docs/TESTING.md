# Testing

| What | How | Where it runs |
|---|---|---|
| Release/changelog/build | `python3 -m unittest discover -s tests -p "test_*.py" -v` | CI and locally |
| Engine logic (initials, truncation, fit, SVG, colours, share link, fuzz) | `node --test tests/engine.test.js` | CI and locally |
| UI texts: same keys and placeholders in NL/EN/DE, every used key exists, no dead keys | `node --test tests/i18n.test.js` | CI and locally |
| SVG is well-formed XML | `tests/test_engine_svg.py` (renders a matrix with Node, parses with ElementTree) | CI and locally |
| Real browsers: measureText, PNG export, pixels, text stays inside every shape | `python3 tests/browser_engine.py` | CI (`browser-tests.yml`) and locally |
| Real browsers: the built tool (all controls, presets, downloads, clipboard, share link, languages, theme, a11y basics, layout 320-1440 px) and hardening (PNG pixels, bad input, CSP, keyboard) | `python3 tests/browser_ui.py` | CI (`browser-tests.yml`) and locally |
| Real browsers: the landing page (content, mini generator, languages, layout 320-1440 px, nav, anchors) | `python3 tests/browser_landing.py` | CI (`browser-tests.yml`) and locally |

## Browser tests (Chromium and Firefox, reported separately)

`tests/browser/engine.html` renders and rasterises avatars in the page and checks the pixels (PNG signature and size,
transparent corners of the circle, background and text colour, underline continuity, emoji in colour and centred,
every shape x length x size x text stays inside its shape, size 16 and 1024).

```bash
# Chromium (Playwright): PLAYWRIGHT_MODULE and CHROMIUM default to /opt/data/playwright/... and /usr/bin/chromium
python3 tests/browser_engine.py
# Firefox: start geckodriver first (see the firefox-headless-rootless skill), then
python3 tests/browser_engine.py --firefox-driver http://127.0.0.1:4444
```

`tests/browser_ui.py` builds the site, serves it and runs `tests/browser/ui_checks.js` in the page (both engines), plus in
Chromium: real downloads (PNG signature and size, SVG), keyboard path, console errors, CSP violations, requests to other
origins and horizontal overflow at 320/390/768/1100/1440 px in NL/EN/DE for initials, rectangle and emoji mode;
`--shots DIR` saves screenshots for a visual check. Firefox runs the same in-page checks plus overflow at 1440-600 px
plus 320 and 390 px in NL/EN/DE: a Firefox window cannot be narrower than about 500 px, so there the app runs in an iframe of that width (its media queries follow the iframe).

`tests/browser/engine.html` also guards the export quality, in both engines: the painted box of initials and emoji is centred in
the SVG (as any viewer shows it, within 1.5 px), the PNG equals the area-averaged 8x rendering of the same SVG (so emoji and text are
as sharp as 256 px allows; mean squared error < 4), the alpha of a circle edge follows the true pixel coverage, and the underline
bar stays clear of the Q tail and J hook. Run it against an older `src/engine.js` to see these fail.

Needs a colour emoji font for the emoji checks (on the agent host: Noto Color Emoji in `/opt/data/.fonts`).
`tests/browser/sheet.html` is a contact sheet for a visual check (open it through a local web server at the repo root).

Not covered: Safari (optional manual check on macOS), CJK glyph shapes beyond fit and edge checks (which need a CJK font on
the host), real touch devices, screen readers.

## Browser tests in CI

`.github/workflows/browser-tests.yml` ("Browser tests") runs `tests/browser_engine.py`, `tests/browser_ui.py` and `tests/browser_landing.py` on every pull
request, on every push to `main` and on manual dispatch (Actions > Browser tests > Run workflow). It uses the runner's
`ubuntu-24.04` image:

- Chromium: the preinstalled Google Chrome (`/usr/bin/google-chrome`), driven by the `playwright` npm module (installed
  without browser download; `PLAYWRIGHT_MODULE` points at it, `--chromium` at Chrome).
- Firefox: the preinstalled Firefox with the preinstalled geckodriver (`$GECKOWEBDRIVER`), started on port 4444 and passed as
  `--firefox-driver`.
- Fonts: `fonts-noto-color-emoji` (the emoji checks need a colour emoji font) and `fonts-noto-core`; the job fails when the
  emoji font is missing. The CJK checks run only when the host has a CJK font (the runner image has one).
- Each suite is its own step and prints one result line per engine, so Chromium and Firefox are reported separately in the log.
  The step fails when either engine reports a failure.

To reproduce a CI failure locally, run the same two commands as the workflow (see "Browser tests" above); on the agent host run
them with `env -u XDG_CONFIG_HOME` so the emoji font config is found.

## Hardening checks (phase 4), both engines

`tests/browser_ui.py` also runs `tests/browser/hardening_checks.js` in the page, in Chromium **and** Firefox:

- **PNG pixels of what the Download button really produces:** size, nothing painted outside the circle, no holes in the
  shape, exact background colour, text stays off the edge and is drawn. Matrix: 4 shapes (circle, square, wide and tall
  rectangle) x 10 texts (wide letters, accents, descenders such as Q and J, CJK, Arabic) x 3 looks (bold/italic/underline,
  font size 42-100 %), sizes 16 to 1024 px, and emoji (single, family, flag, skin tone, heart) in every shape.
- **Bad input:** about 45 hostile share links (broken percent codes, `__proto__`, huge numbers, bad colours, script and
  `onload` payloads, 100 000 characters), about 25 hostile texts (lone surrogates, RTL override, 500 combining marks,
  `]]>`, NUL, 100 000 characters) and out-of-range values in every number field. After each one the SVG must be
  well-formed XML without script, link or event-handler content, and the fields must stay in range. Typing 100 000
  characters must answer within 1.5 s. Storage that refuses writes and a missing clipboard API must not raise errors.
- **CSP is real:** the test server sends the headers of the built `_headers` file (the production Content-Security-Policy,
  nosniff, referrer policy ...), plus `report-uri` to itself. A control request to the own origin must be blocked
  (proves the policy is enforced, so "no violations" is not vacuous); any other violation, error response (404) or request
  to another origin fails the run. The response headers are asserted on the real response.
- **Keyboard with real key events** (Playwright keyboard in Chromium, WebDriver actions in Firefox): 110 Tab presses reach
  at least 25 distinct controls, each with an accessible name and a visible focus indicator, and reach the footer;
  Shift+Tab walks back.

Known limits: on a host without a CJK font the browser paints hex-code boxes, so the CJK edge checks (here and in `engine.html`)
are skipped there; CI and the agent host (Noto Sans CJK in `/opt/data/.fonts`) run them. CJK text is fitted by its ink box like
any other text (emoji keeps the estimate). Safari is not covered. The browser runs also run in CI (see "Browser tests in CI").

## Landing page tests (phase 5), both engines

`python3 tests/browser_landing.py [--shots DIR] [--firefox-driver http://127.0.0.1:4444]` builds the site, serves it with the
production headers (the built `_headers`, so the real CSP applies) and runs, in Chromium and Firefox:

- `tests/browser/landing_checks.js`: content in NL/EN/DE (no empty text, no raw `{placeholder}`), the mini generator uses the
  real engine (typing, hostile text, empty text, six initials looks, four emoji looks, shape, mode), the settings link into the
  tool, use-case links with 512/500/192/512 px, language and theme saved, no emoji or email address in the page text, footer per
  standard, download link and printed checksum, accessible names, unique ids, working in-page anchors, no console errors, no CSP
  violations, no other-origin requests.
- `tests/browser/landing_layout.js` at 320, 360, 390, 600, 768, 899, 900, 1100 and 1440 px x NL/EN/DE x light/dark x initials/emoji:
  no horizontal overflow, nav bar not clipped, all four nav links fully visible (no hidden or half-cut link), language switch and
  theme button not shrunk, brand name not truncated from 400 px, nav on one row from 900 px, CTA visible from 1120 px, no clipped
  button text, tap targets, and every nav anchor lands below the sticky bar.
- Firefox cannot open a window narrower than about 500 px: 320, 360 and 390 px run in an iframe of that width.
- `scripts/check_site.py` (also in CI and the deploy job) additionally fails on emoji or an address in the landing text, any
  mention of the reference project, an unexpected link host, network or cookie APIs, and a printed SHA-256 that differs from
  `SHA256SUMS.txt`.
