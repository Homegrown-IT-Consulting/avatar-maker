#!/usr/bin/env python3
"""Build Avatar Maker: the tool, the landing page and the release assets (stdlib only).

    python3 build.py [--out dist]

Output (git-ignored dist/):
  site/                          web root, deployed as-is to Cloudflare Pages
    index.html                   landing page
    app/index.html               the tool (one self-contained file)
    app/manifest.webmanifest, app/icons/*
    download/avatar-maker-vX.Y.Z.html   the same page for offline use (icon inlined, no manifest link)
    SHA256SUMS.txt, LICENSE.txt
    _headers                     Cloudflare Pages header rules (CSP hashes match THIS build)
  release/                       GitHub Release assets: the tool file, LICENSE.txt, SHA256SUMS.txt
  RELEASE_NOTES.md               release text from CHANGELOG.md

The build is reproducible: same inputs -> byte-identical files (so checksums are stable).
Placeholders in src/app.html: <!--__HG_LOGO__--> (Homegrown mark) and /*__ENGINE__*/ (src/engine.js, once it exists).
"""
import argparse, base64, hashlib, html, json, pathlib, re, shutil, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / "src"
sys.path.insert(0, str(ROOT / "scripts"))
import release  # noqa: E402  shared helper: changelog_html(lang), parse_changelog()

CFG = release.project()
SLUG = CFG["slug"]
LANDING_URL = CFG["landing_url"]


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def hg_logo(cls="hg-logo", size=20):
    """The Homegrown IT Consulting mark, inlined (decorative: the text next to it carries the name)."""
    raw = (SRC / "hg-logo.svg").read_text(encoding="utf-8").strip()
    head = (f'<svg class="{cls}" viewBox="0 0 100 100" width="{size}" height="{size}" '
            f'aria-hidden="true" focusable="false">')
    return re.sub(r"^<svg[^>]*>", head, raw, count=1)


def inline_script_hashes(page: str):
    """sha256 of every inline script the browser will EXECUTE (data blocks are skipped)."""
    out = []
    for attrs, body in re.findall(r"<script(\s[^>]*)?>(.*?)</script>", page, re.S):
        t = re.search(r'type="([^"]+)"', attrs or "")
        if t and t.group(1) not in ("text/javascript", "module"):
            continue
        out.append("'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'")
    return out


def csp(hashes, app, meta=False):
    """The policy of the tool (app=True) or the landing page. meta=True is the variant inside the downloadable
    file, which is opened from disk: no 'self' sources, and without frame-ancestors (ignored in a meta tag)."""
    parts = ["default-src 'none'",
             "script-src " + (" ".join(hashes) if hashes else "'none'"),
             "style-src 'unsafe-inline'",
             "img-src 'self' blob: data:" if app else "img-src 'self' data:",
             "base-uri 'none'", "form-action 'none'", "object-src 'none'", "frame-ancestors 'none'"]
    if meta:
        parts = [p.replace("img-src 'self' ", "img-src ") for p in parts if not p.startswith("frame-ancestors")]
        parts.append("connect-src 'none'")
    elif app:
        parts += ["manifest-src 'self'", "connect-src 'none'"]
    else:
        parts.append("media-src 'self'")                       # the demo video and its captions, same origin only
    return "; ".join(parts)

MEDIA = ("demo-v1.mp4", "demo-poster-v1.jpg", "demo-v1.vtt")    # src/site/media/, copied to the site root


COMMON = [
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "no-referrer"),
    ("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()"),
    ("Cross-Origin-Opener-Policy", "same-origin"),
    ("X-Frame-Options", "DENY"),
    ("Strict-Transport-Security", "max-age=31536000"),
]
TEXT = [("Content-Type", "text/plain; charset=utf-8"), ("Cache-Control", "no-cache")]


def render_headers(version, csp_app, csp_index):
    # exact paths only for CSP: Cloudflare Pages joins same-named headers of overlapping rules with a comma.
    rules = [
        ("/*", COMMON),
        ("/", [("Content-Security-Policy", csp_index), ("Cache-Control", "no-cache")]),
        ("/index.html", [("Content-Security-Policy", csp_index), ("Cache-Control", "no-cache")]),
        ("/app/", [("Content-Security-Policy", csp_app), ("Cache-Control", "no-cache")]),
        ("/app/index.html", [("Content-Security-Policy", csp_app), ("Cache-Control", "no-cache")]),
        ("/app/manifest.webmanifest", [("Content-Type", "application/manifest+json"), ("Cache-Control", "no-cache")]),
        ("/app/icons/*", [("Cache-Control", "public, max-age=86400")]),
        ("/download/*", [("Content-Disposition", "attachment"), ("Cache-Control", "public, max-age=31536000, immutable")]),
        ("/demo-v1.mp4", [("Cache-Control", "public, max-age=31536000, immutable")]),
        ("/demo-v1.vtt", [("Content-Type", "text/vtt; charset=utf-8"), ("Cache-Control", "public, max-age=31536000, immutable")]),
        ("/demo-poster-v1.jpg", [("Cache-Control", "public, max-age=31536000, immutable")]),
        ("/SHA256SUMS.txt", TEXT), ("/LICENSE.txt", TEXT),
    ]
    out = [f"# Cloudflare Pages header rules: {CFG['name']} v{version} (generated by build.py; do not edit)",
           "# The CSP script hashes match THIS build.", ""]
    for path, hdrs in rules:
        out.append(path)
        out += [f"  {k}: {v}" for k, v in hdrs]
        out.append("")
    return "\n".join(out)


def standalone(app: bytes) -> bytes:
    """The downloadable copy: the same page, but it must not point at files that only exist on the site
    (icons, manifest). The icon is inlined as a data URI, the other two links are dropped. The site sends
    the policy as a header; a file on disk has no headers, so the copy carries it in a meta tag."""
    text = app.decode("utf-8")
    svg = (SRC / "icons" / "icon.svg").read_bytes()
    icon = '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,' + base64.b64encode(svg).decode() + '">'
    links = re.compile(r'<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*>\n')
    if len(links.findall(text)) != 3:
        sys.exit("src/app.html: expected exactly three icon/manifest <link> lines")
    text = links.sub("", text)
    text = text.replace("</head>", icon + "\n</head>", 1)
    policy = csp(inline_script_hashes(text), app=True, meta=True)
    charset = '<meta charset="utf-8">\n'          # the policy must come before anything it governs
    if text.count(charset) != 1:
        sys.exit("src/app.html: expected exactly one <meta charset> line")
    text = text.replace(charset, f'{charset}<meta http-equiv="Content-Security-Policy" content="{policy}">\n', 1)
    return text.encode("utf-8")


def build_app() -> bytes:
    page = (SRC / "app.html").read_text(encoding="utf-8")
    for marker, fname in (("ENGINE", "engine.js"), ("I18N", "i18n.js"), ("APP", "app.js")):
        tag = f"/*__{marker}__*/"
        if tag not in page:
            continue
        f = SRC / fname
        if not f.exists():
            sys.exit(f"src/app.html wants {tag} but src/{fname} is missing")
        code = f.read_text(encoding="utf-8")
        for bad in ("</script", "<!--"):
            if bad in code.lower():
                sys.exit(f"{fname} contains {bad!r}; cannot inline safely")
        page = page.replace(tag, code, 1)
    page = page.replace("<!--__HG_LOGO__-->", hg_logo("hg-logo", 18))
    for ph in ("__HG_LOGO__", "/*__"):
        if ph in page:
            sys.exit(f"placeholder {ph} left in app")
    return page.encode("utf-8")


def render_nl(t, S):
    """Dutch is rendered into the markup (works without JavaScript, good for search); NL/EN/DE also ship as JSON."""
    def need(key):
        if key not in S:
            sys.exit(f"landing template uses unknown string key {key!r}")
        return S[key]

    def fill_text(m):
        txt = need(m.group(3))
        if m.group(3) == "dl_btn":
            txt = txt.replace("{file}", re.search(r'data-file="([^"]*)"', m.group(1)).group(1))
        return m.group(1) + html.escape(txt, quote=False) + m.group(4)
    t = re.sub(r'(<(\w+)\b[^>]*\sdata-t="([^"]+)"[^>]*>)(</\2>)', fill_text, t)

    def fill_html(m):                                   # keys ending in _h hold HTML; the changelog is filled via {{CHANGELOG}}
        if m.group(3) == "changelog_h":
            return m.group(0)
        return m.group(1) + need(m.group(3)) + m.group(5)
    t = re.sub(r'(<(\w+)\b[^>]*\sdata-th="([^"]+)"[^>]*>)(.*?)(</\2>)', lambda m: fill_html(m) if False else
               (m.group(0) if m.group(3) == "changelog_h" else m.group(1) + need(m.group(3)) + m.group(5)), t, flags=re.S)

    def fill_attr(m):
        add = ""
        for pair in m.group(3).split(";"):
            name, key = pair.split(":")
            add += f' {name}="{html.escape(need(key), quote=True)}"'
        return f'<{m.group(1)}{m.group(2)} data-ta="{m.group(3)}"{add}{m.group(4)}>'      # keep data-ta: the script re-applies it per language
    return re.sub(r'<(\w+)([^>]*?)\sdata-ta="([^"]+)"([^>]*)>', fill_attr, t)


def build_landing(version, date, dl_file, dl_sha):
    sys.path.insert(0, str(SRC / "site"))
    from strings import STRINGS
    keys = set(STRINGS["nl"])
    for lg in ("en", "de"):
        if set(STRINGS[lg]) != keys:
            sys.exit(f"landing strings {lg}: key mismatch vs nl: {sorted(keys ^ set(STRINGS[lg]))}")
    data = {lg: dict(STRINGS[lg], changelog_h=release.changelog_html(lg)) for lg in ("nl", "en", "de")}
    t = (SRC / "site" / "template.html").read_text(encoding="utf-8")
    S = data["nl"]
    t = render_nl(t, S)
    vals = {"VERSION": version, "DATE": date, "CHANGELOG": S["changelog_h"], "HG_LOGO": hg_logo("hg-logo", 20),
            "TITLE": html.escape(S["title"], quote=True), "DESCRIPTION": html.escape(S["description"], quote=True),
            "DL_FILE": dl_file, "DL_SHA": dl_sha, "MINI_DEFAULT": html.escape(S["mini_default"], quote=True)}
    for k, v in vals.items():
        t = t.replace("{{" + k + "}}", v)
    js_json = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/").replace("<!--", "<\\!--")
    t = t.replace("{{I18N_JSON}}", js_json)
    for marker, fname in (("ENGINE", SRC / "engine.js"), ("LANDING", SRC / "site" / "landing.js")):
        code = fname.read_text(encoding="utf-8")
        for bad in ("</script", "<!--"):
            if bad in code.lower():
                sys.exit(f"{fname.name} contains {bad!r}; cannot inline safely")
        t = t.replace(f"/*__{marker}__*/", code, 1)
    left = re.findall(r"\{\{[A-Z_]+\}\}|/\*__[A-Z]+__\*/", t)
    if left:
        sys.exit(f"unfilled placeholders in the landing page: {sorted(set(left))}")
    return t.encode("utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(ROOT / "dist"))
    a = ap.parse_args()

    version = CFG["version"]
    rel = release.latest()
    if rel["version"] != version:
        sys.exit(f"CHANGELOG top version {rel['version']} != VERSION {version}")
    date = rel["date"]

    out = pathlib.Path(a.out)
    if out.exists():
        shutil.rmtree(out)
    site, rdir = out / "site", out / "release"
    (site / "app/icons").mkdir(parents=True)
    (site / "download").mkdir()
    rdir.mkdir(parents=True)

    app = build_app()
    dl = standalone(app)
    lic = (ROOT / "LICENSE.txt").read_bytes()
    asset = f"{SLUG}-v{version}.html"
    app_sha = sha256(app)
    dl_sha = sha256(dl)
    landing = build_landing(version, date, asset, dl_sha)
    sums = f"{dl_sha}  {asset}\n{sha256(lic)}  LICENSE.txt\n"

    (site / "index.html").write_bytes(landing)
    (site / "app/index.html").write_bytes(app)
    (site / "download" / asset).write_bytes(dl)
    (site / "SHA256SUMS.txt").write_text(sums, encoding="utf-8")
    (site / "LICENSE.txt").write_bytes(lic)
    shutil.copy(SRC / "site" / "share-v1.jpg", site / "share-v1.jpg")
    for m in MEDIA:
        src = SRC / "site" / "media" / m
        if not src.exists():
            sys.exit(f"missing media file src/site/media/{m}")
        shutil.copy(src, site / m)
    for f in sorted((SRC / "icons").glob("*")):
        if f.suffix in (".png", ".svg"):
            shutil.copy(f, site / "app/icons" / f.name)
    manifest = {
        "id": "./", "name": CFG["name"], "short_name": CFG["name"], "lang": "nl",
        "description": "Maak een avatar met initialen of een emoji, volledig in je eigen browser.",
        "start_url": "./", "scope": "./", "display": "standalone",
        "background_color": "#f4f7fb", "theme_color": "#0b80b8",
        "icons": [
            {"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            {"src": "icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
            {"src": "icons/icon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any"},
        ],
    }
    (site / "app/manifest.webmanifest").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (site / "_headers").write_text(render_headers(
        version,
        csp(inline_script_hashes(app.decode("utf-8")), app=True),
        csp(inline_script_hashes(landing.decode("utf-8")), app=False)), encoding="utf-8")

    # release assets: the SAME bytes that are deployed
    (rdir / asset).write_bytes(dl)
    (rdir / "LICENSE.txt").write_bytes(lic)
    (rdir / "SHA256SUMS.txt").write_text(sums, encoding="utf-8")
    notes = subprocess.run([sys.executable, str(ROOT / "scripts/release.py"), "notes", "--version", version],
                           check=True, capture_output=True, text=True).stdout
    (out / "RELEASE_NOTES.md").write_text(notes, encoding="utf-8")

    print(f"{CFG['name']} v{version} ({date})")
    print(f"  app      {len(app) / 1024:.1f} KB  sha256 {app_sha}")
    print(f"  download {len(dl) / 1024:.1f} KB  sha256 {dl_sha}")
    print(f"  output   {out}")


if __name__ == "__main__":
    main()
