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
        self.assertEqual(strip(app), strip(text))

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
