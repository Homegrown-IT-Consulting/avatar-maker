"""SVG output of the engine must be well-formed XML with the expected structure.

Renders a matrix with Node (tests/dump_svgs.js) and parses every file with ElementTree.
Skipped when Node is not installed. Run: python3 -m unittest discover -s tests -p "test_engine_svg.py" -v
"""
import json, pathlib, shutil, subprocess, tempfile, unittest
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
NS = "{http://www.w3.org/2000/svg}"


@unittest.skipUnless(shutil.which("node"), "node not installed")
class EngineSvgTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = pathlib.Path(cls.tmp.name)
        subprocess.run(["node", str(ROOT / "tests/dump_svgs.js"), str(cls.out)], check=True)
        cls.manifest = json.loads((cls.out / "manifest.json").read_text(encoding="utf-8"))

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_matrix_is_big_enough(self):
        self.assertGreaterEqual(len(self.manifest), 80)

    def test_every_svg_is_well_formed_and_structured(self):
        for m in self.manifest:
            root = ET.fromstring((self.out / m["file"]).read_bytes())
            self.assertEqual(root.tag, NS + "svg", m)
            self.assertEqual(root.get("width"), str(m["width"]), m)
            self.assertEqual(root.get("height"), str(m["height"]), m)
            self.assertEqual(root.get("viewBox"), f"0 0 {m['width']} {m['height']}", m)
            kids = [k.tag for k in root]
            shape = NS + ("circle" if m["shape"] == "rounded" else "rect")
            self.assertIn(shape, kids, m)
            self.assertEqual(kids.count(NS + "title"), 1, m)
            texts = root.findall(NS + "text")
            self.assertEqual(len(texts), 1 if m["text"] else 0, m)
            if texts:
                self.assertEqual(texts[0].text, m["text"], m)
            # nothing but the known elements: user text can never add one
            self.assertTrue(set(kids) <= {NS + "title", NS + "circle", NS + "rect", NS + "text"}, m)

    def test_no_script_or_event_handler_survives(self):
        for m in self.manifest:
            raw = (self.out / m["file"]).read_text(encoding="utf-8").lower()
            self.assertNotIn("<script", raw)
            self.assertNotIn(" onload", raw)
            self.assertNotIn("javascript:", raw)


if __name__ == "__main__":
    unittest.main()
