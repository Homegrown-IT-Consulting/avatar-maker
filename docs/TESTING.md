# Testing

| What | How | Where it runs |
|---|---|---|
| Release/changelog/build | `python3 -m unittest discover -s tests -p "test_*.py" -v` | CI and locally |
| Engine logic (initials, truncation, fit, SVG, colours, share link, fuzz) | `node --test tests/engine.test.js` | CI and locally |
| UI texts: same keys and placeholders in NL/EN/DE, every used key exists, no dead keys | `node --test tests/i18n.test.js` | CI and locally |
| SVG is well-formed XML | `tests/test_engine_svg.py` (renders a matrix with Node, parses with ElementTree) | CI and locally |
| Real browsers: measureText, PNG export, pixels, text stays inside every shape | `python3 tests/browser_engine.py` | locally |
| Real browsers: the built tool (all controls, presets, downloads, clipboard, share link, languages, theme, a11y basics, layout 320-1440 px) | `python3 tests/browser_ui.py` | locally |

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

Needs a colour emoji font for the emoji checks (on the agent host: Noto Color Emoji in `/opt/data/.fonts`).
`tests/browser/sheet.html` is a contact sheet for a visual check (open it through a local web server at the repo root).

Not covered: Safari (optional manual check on macOS), CJK glyph shapes on hosts without a CJK font (the fit test only
needs a fallback font), real touch devices, screen readers.
