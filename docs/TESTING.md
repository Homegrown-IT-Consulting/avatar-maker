# Testing

| What | How | Where it runs |
|---|---|---|
| Release/changelog/build | `python3 -m unittest discover -s tests -p "test_*.py" -v` | CI and locally |
| Engine logic (initials, truncation, fit, SVG, colours, share link, fuzz) | `node --test tests/engine.test.js` | CI and locally |
| SVG is well-formed XML | `tests/test_engine_svg.py` (renders a matrix with Node, parses with ElementTree) | CI and locally |
| Real browsers: measureText, PNG export, pixels, text stays inside every shape | `python3 tests/browser_engine.py` (Chromium) | locally |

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

Needs a colour emoji font for the emoji checks (on the agent host: Noto Color Emoji in `/opt/data/.fonts`).
`tests/browser/sheet.html` is a contact sheet for a visual check (open it through a local web server at the repo root).

Not covered: Safari (optional manual check on macOS), CJK glyph shapes on hosts without a CJK font (the fit test only
needs a fallback font), the full UI (phase 3 and 4).
