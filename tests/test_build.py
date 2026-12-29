"""Fast build tests (stdlib only): python3 -m unittest discover -s tests -p "test_build.py" -v"""
import hashlib, json, pathlib, subprocess, sys, tempfile, unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import release  # noqa: E402


def run(*args):
    return subprocess.run([sys.executable, *map(str, args)], cwd=ROOT, capture_output=True, text=True)


class ReleaseTests(unittest.TestCase):
    def test_check_passes(self):
        r = run("scripts/release.py", "check")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_changelog_has_three_languages(self):
        top = release.latest()
        for lang in ("nl", "en", "de"):
            self.assertTrue(top[lang], lang)

    def test_tool_json_free_tool(self):
        cfg = json.loads((ROOT / "tool.json").read_text())
        self.assertIs(cfg["paid"], False)
        self.assertEqual(cfg["license"], "EUPL-1.2")
        self.assertEqual(cfg["slug"], "avatar-maker")


class BuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = pathlib.Path(cls.tmp.name) / "dist"
        cls.build = run("build.py", "--out", cls.out)
        cls.version = (ROOT / "VERSION").read_text().strip()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_build_ok(self):
        self.assertEqual(self.build.returncode, 0, self.build.stdout + self.build.stderr)

    def test_site_check(self):
        r = run("scripts/check_site.py", self.out / "site")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_download_is_the_app_and_equals_the_release_asset(self):
        site, rel = self.out / "site", self.out / "release"
        name = f"avatar-maker-v{self.version}.html"
        dl = (site / "download" / name).read_bytes()
        self.assertEqual(dl, (rel / name).read_bytes())
        # the download is the app page, except that it carries its icon inline and has no manifest link
        app = (site / "app/index.html").read_text(encoding="utf-8")
        text = dl.decode("utf-8")
        self.assertNotIn('href="icons/', text)
        self.assertNotIn("manifest.webmanifest", text)
        self.assertIn('href="data:image/svg+xml;base64,', text)
        import re
        strip = lambda s: re.sub(r'<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*>\n', "", s)
        unpolicied = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>\n', "", text)
        self.assertEqual(strip(app), strip(unpolicied))

    def test_download_carries_a_csp_that_pins_every_inline_script(self):
        import base64, re
        name = f"avatar-maker-v{self.version}.html"
        text = (self.out / "release" / name).read_text(encoding="utf-8")
        metas = re.findall(r'<meta http-equiv="Content-Security-Policy" content="([^"]*)">', text)
        self.assertEqual(len(metas), 1)
        csp = dict(d.split(" ", 1) for d in metas[0].split("; "))
        self.assertEqual(csp["default-src"], "'none'")
        self.assertEqual(csp["connect-src"], "'none'")
        hashes = ["'sha256-" + base64.b64encode(hashlib.sha256(b.encode()).digest()).decode() + "'"
                  for b in re.findall(r"<script>(.*?)</script>", text, re.S)]
        self.assertEqual(csp["script-src"].split(), hashes)
        self.assertLess(text.index("Content-Security-Policy"), text.index("<script"))

    def test_checksums_match(self):
        site = self.out / "site"
        for line in (site / "SHA256SUMS.txt").read_text().splitlines():
            digest, name = line.split("  ")
            f = site / "download" / name if name.endswith(".html") else site / name
            self.assertEqual(hashlib.sha256(f.read_bytes()).hexdigest(), digest, name)

    def test_build_is_reproducible(self):
        other = pathlib.Path(self.tmp.name) / "dist2"
        self.assertEqual(run("build.py", "--out", other).returncode, 0)
        for rel in ("site/index.html", "site/app/index.html", "site/_headers", "release/SHA256SUMS.txt"):
            self.assertEqual((self.out / rel).read_bytes(), (other / rel).read_bytes(), rel)

    def test_landing_shows_version_and_changelog(self):
        page = (self.out / "site/index.html").read_text(encoding="utf-8")
        self.assertIn(f"v{self.version}", page)
        self.assertIn('id="changelog"', page)
        self.assertIn('<body id="top">', page)

    def test_landing_is_dutch_in_markup_and_ships_three_languages(self):
        page = (self.out / "site/index.html").read_text(encoding="utf-8")
        self.assertIn('<html lang="nl">', page)
        self.assertIn("Een avatar met je initialen of een emoji", page)           # rendered, works without JavaScript
        self.assertIn('placeholder="Bijvoorbeeld Jan de Vries"', page)
        self.assertIn('data-ta="placeholder:mini_text_ph"', page)                  # kept so the script can switch language
        import json, re
        data = json.loads(re.search(r'<script type="application/json" id="i18n">(.*?)</script>', page, re.S).group(1))
        self.assertEqual(set(data), {"nl", "en", "de"})
        self.assertEqual(set(data["nl"]), set(data["en"]))
        self.assertEqual(set(data["nl"]), set(data["de"]))
        for lg in data:                                                            # every language has its own changelog block
            self.assertIn("<article", data[lg]["changelog_h"])
        self.assertNotRegex(page, r"\{\{[A-Z_]+\}\}|/\*__")

    def test_landing_csp_pins_every_inline_script(self):
        page = (self.out / "site/index.html").read_text(encoding="utf-8")
        hdr = (self.out / "site/_headers").read_text(encoding="utf-8")
        import re
        csp = re.search(r"^/\n  Content-Security-Policy: (.*)$", hdr, re.M).group(1)
        executed = [b for a, b in re.findall(r"<script(\s[^>]*)?>(.*?)</script>", page, re.S) if "application/json" not in (a or "")]
        self.assertEqual(len(re.findall(r"'sha256-", csp)), len(executed))
        self.assertIn("script-src 'sha256-", csp)
        self.assertNotIn("unsafe-inline'", csp.split("script-src")[1].split(";")[0])

    def test_demo_video_is_published_with_captions_and_a_media_csp(self):
        site = self.out / "site"
        for f in ("demo-v1.mp4", "demo-poster-v1.jpg", "demo-v1.vtt"):
            self.assertTrue((site / f).exists(), f)
        self.assertLess((site / "demo-v1.mp4").stat().st_size, 12 * 1024 * 1024)
        self.assertTrue((site / "demo-v1.vtt").read_text(encoding="utf-8").startswith("WEBVTT"))
        page = (site / "index.html").read_text(encoding="utf-8")
        self.assertRegex(page, r'<video[^>]*preload="none"')
        self.assertRegex(page, r'<track kind="captions" src="demo-v1.vtt"')
        hdr = (site / "_headers").read_text(encoding="utf-8")
        landing_csp = hdr.split("\n/\n")[1].split("\n")[0]
        self.assertIn("media-src 'self'", landing_csp)
        app_csp = hdr.split("\n/app/\n")[1].split("\n")[0]
        self.assertNotIn("media-src", app_csp)             # the tool itself plays no media

    def test_landing_strings_key_mismatch_fails_the_build(self):
        import importlib.util, shutil, sys as _sys
        spec = importlib.util.spec_from_file_location("hgbuild2", ROOT / "build.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        with tempfile.TemporaryDirectory() as d:
            src = pathlib.Path(d)
            shutil.copytree(ROOT / "src", src, dirs_exist_ok=True)
            s = (src / "site/strings.py").read_text(encoding="utf-8")
            (src / "site/strings.py").write_text(s.replace('"faq6_q": "Which browsers are tested?", ', "", 1), encoding="utf-8")
            mod.SRC = src
            _sys.modules.pop("strings", None)
            with self.assertRaises(SystemExit) as cm:
                mod.build_landing("0.1.0", "2026-12-19", "x.html", "0" * 64)
            self.assertIn("key mismatch", str(cm.exception))
            _sys.modules.pop("strings", None)

    def test_engine_is_inlined_at_the_marker(self):
        import importlib.util, shutil
        spec = importlib.util.spec_from_file_location("hgbuild", ROOT / "build.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        with tempfile.TemporaryDirectory() as d:
            src = pathlib.Path(d)
            shutil.copy(ROOT / "src/engine.js", src / "engine.js")
            shutil.copy(ROOT / "src/hg-logo.svg", src / "hg-logo.svg")
            (src / "app.html").write_text("<html><body><!--__HG_LOGO__--><script>/*__ENGINE__*/\nwindow.x=1;</script></body></html>", encoding="utf-8")
            mod.SRC = src
            page = mod.build_app().decode("utf-8")
        self.assertIn("globalThis.AvatarEngine", page.replace("root.AvatarEngine", "globalThis.AvatarEngine"))
        self.assertNotIn("/*__", page)
        self.assertNotIn("__HG_LOGO__", page)

    def test_engine_marker_without_engine_file_fails(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("hgbuild2", ROOT / "build.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        with tempfile.TemporaryDirectory() as d:
            src = pathlib.Path(d)
            (src / "app.html").write_text("<script>/*__ENGINE__*/</script>", encoding="utf-8")
            mod.SRC = src
            with self.assertRaises(SystemExit):
                mod.build_app()

    def test_built_tool_is_one_self_contained_file(self):
        app = (self.out / "site/app/index.html").read_text(encoding="utf-8")
        for marker in ("AvatarEngine", "AvatarI18N", "data-hg-version", 'id="pv"'):
            self.assertIn(marker, app)
        self.assertNotIn("/*__", app)
        self.assertEqual(app.count("<script>"), 2)          # theme init in <head> + the tool
        self.assertNotRegex(app, r"<script[^>]+src=")
        self.assertNotRegex(app, r"<link[^>]+rel=.stylesheet")

    def test_no_dev_files_published(self):
        files = {p.name for p in (self.out / "site").rglob("*") if p.is_file()}
        for bad in ("build.py", "tool.json", "VERSION", "CHANGELOG.md", "release.py"):
            self.assertNotIn(bad, files)


if __name__ == "__main__":
    unittest.main()
