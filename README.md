# Avatar Maker

A free web tool by [Homegrown IT Consulting](https://homegrown-it.cloud) that creates avatar images from initials
(monogram) or an emoji, for profile pictures. It runs entirely in your browser: no account, no upload, no server.
Export as SVG or PNG.

Status: under construction (version 0.1.0 is being built, see `docs/RELEASING.md` and the changelog).

- Landing page and tool: https://avatar-maker.homegrown-it.cloud/ (not live yet)
- Licence: [EUPL-1.2](LICENSE.txt)

## Build

```bash
python3 build.py                              # writes dist/site and dist/release
python3 scripts/check_site.py dist/site       # guard on the built site
python3 -m unittest discover -s tests -p "test_*.py" -v
node --test tests/engine.test.js             # engine unit tests (Node 20+)
```

Python 3.11+, standard library only. Layout:

```
src/engine.js      the avatar engine (initials, layout, SVG, PNG export); inlined into the tool at build time
src/app.html       the tool (single file)
src/site/          landing page template
src/icons/         app icon (SVG) and PNG renderings (make_icons.py needs Pillow, run by hand)
scripts/           release.py (version, changelog, stamping), check_site.py
docs/RELEASING.md  how releases and deploys work
```
