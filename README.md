# Avatar Maker

A free web tool by [Homegrown IT Consulting](https://homegrown-it.cloud) that creates avatar images from initials
(monogram) or an emoji, for profile pictures. It runs entirely in your browser: no account, no upload, no server.
Export as SVG or PNG.

Status: version 0.1.0 is built and waiting for its first release (see `docs/RELEASING.md` and the changelog).

- Landing page and tool: https://avatar-maker.homegrown-it.cloud/ (not live yet)
- Licence: [EUPL-1.2](LICENSE.txt)

## Build

```bash
python3 build.py                              # writes dist/site and dist/release
python3 scripts/check_site.py dist/site       # guard on the built site
python3 -m unittest discover -s tests -p "test_*.py" -v
node --test tests/engine.test.js tests/i18n.test.js   # engine + UI text tests (Node 20+)
```

Python 3.11+, standard library only. Layout:

```
src/engine.js      the avatar engine (initials, layout, SVG, PNG export); inlined into the tool at build time
src/i18n.js        UI texts NL/EN/DE
src/app.js         the tool's behaviour (controls, presets, download, share link)
src/app.html       the tool's page and styles; build.py inlines engine, texts and behaviour into one file
src/site/          landing page: template.html, strings.py (NL/EN/DE), landing.js (mini generator)
src/icons/         app icon (SVG) and PNG renderings (make_icons.py needs Pillow, run by hand)
scripts/           release.py (version, changelog, stamping), check_site.py
docs/RELEASING.md  how releases and deploys work
```
