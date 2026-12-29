#!/usr/bin/env python3
"""Guard for the deploy: python3 scripts/check_site.py dist/site

Fails when the built site
  - contains files outside the allow-list (so nothing internal is ever published),
  - lacks the version, the changelog section, the licence line or the Homegrown IT Consulting credit,
  - has a CSP in _headers whose script hashes do not match the inline scripts of index.html / app/index.html,
  - lets the tool (app/index.html) make or reference network requests or set cookies,
  - leaves {{PLACEHOLDER}} or __PLACEHOLDER__ markers in a page,
  - has a file over the Cloudflare Pages limit (25 MiB) or a landing page over 2 MB.
"""
import base64, hashlib, json, pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent
cfg = json.loads((root / "tool.json").read_text(encoding="utf-8"))
site = pathlib.Path(sys.argv[1])
version = (root / "VERSION").read_text().strip()
errs = []

allowed_exact = {"share-v1.jpg", "index.html", "app/index.html", "app/manifest.webmanifest", "SHA256SUMS.txt", "LICENSE.txt",
                 "_headers", f"download/{cfg['slug']}-v{version}.html",
                 "demo-v1.mp4", "demo-poster-v1.jpg", "demo-v1.vtt"}
allowed_prefix = ("app/icons/",)
files = {str(p.relative_to(site)) for p in site.rglob("*") if p.is_file()}
for f in sorted(files):
    if f not in allowed_exact and not f.startswith(allowed_prefix):
        errs.append(f"unexpected file in site: {f}")
for f in sorted(allowed_exact - files):
    errs.append(f"missing file in site: {f}")
for p in site.rglob("*"):
    if p.is_file() and p.stat().st_size > 25 * 1024 * 1024:
        errs.append(f"{p.name} is over the 25 MiB Cloudflare Pages file limit")


def read(rel):
    p = site / rel
    return p.read_text(encoding="utf-8") if p.exists() else ""


idx, app, headers = read("index.html"), read("app/index.html"), read("_headers")
dl = read(f"download/{cfg['slug']}-v{version}.html")
if re.search(r'(?:href|src)="(?:icons/|manifest)', dl):
    errs.append("download copy points at files that are not in the download")
if "AvatarEngine" not in dl:
    errs.append("download copy is missing or has no engine")
if len(idx.encode("utf-8")) > 2 * 1024 * 1024:
    errs.append("index.html is over 2 MB")
for label, pat in (("version", re.escape(version)), ("changelog section", r'id="changelog"'),
                   ("Homegrown IT Consulting credit", "Homegrown IT Consulting"),
                   ("licence line", r"(?i)licen[sc]|licentie|lizenz")):
    if not re.search(pat, idx):
        errs.append(f"index.html: {label} not found")
    if label != "changelog section" and not re.search(pat, app):
        errs.append(f"app/index.html: {label} not found")
for name, page in (("index.html", idx), ("app/index.html", app)):
    if re.search(r"\{\{[A-Z_]+\}\}|__[A-Z_]+__|/\*__", page):
        errs.append(f"{name}: unfilled placeholder")


def hashes(page):
    out = set()
    for attrs, body in re.findall(r"<script(\s[^>]*)?>(.*?)</script>", page, re.S):
        t = re.search(r'type="([^"]+)"', attrs or "")
        if t and t.group(1) not in ("text/javascript", "module"):
            continue
        out.add("sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode())
    return out


def csp_for(path):
    m = re.search(rf"^{re.escape(path)}\n((?:  .*\n)+)", headers, re.M)
    if not m:
        return None
    c = re.search(r"Content-Security-Policy: (.*)", m.group(1))
    return c.group(1) if c else None


for path, page in (("/", idx), ("/app/", app)):
    pol = csp_for(path)
    if not pol:
        errs.append(f"_headers: no Content-Security-Policy for {path}")
        continue
    declared = set(re.findall(r"'(sha256-[^']+)'", pol))
    if declared != hashes(page):
        errs.append(f"_headers: CSP script hashes for {path} do not match the inline scripts")
    if "'unsafe-inline'" in pol.split("script-src")[1].split(";")[0]:
        errs.append(f"_headers: script-src for {path} allows unsafe-inline")
    if "connect-src" in pol and "connect-src 'none'" not in pol and path == "/app/":
        errs.append("_headers: the tool must have connect-src 'none'")

# the tool: no network, no cookies, no external URLs
for bad in (r"\bfetch\(", r"XMLHttpRequest", r"WebSocket", r"sendBeacon", r"document\.cookie", r"EventSource"):
    if re.search(bad, app):
        errs.append(f"app/index.html contains {bad}")
for url in sorted(set(re.findall(r"https?://[^\s\"'<>)]+", app))):
    host = re.sub(r"^https?://", "", url).split("/")[0]
    if host not in ("www.w3.org", "homegrown-it.cloud", "avatar-maker.homegrown-it.cloud"):
        errs.append(f"app/index.html references external URL {url}")

# the landing page: no network or cookie APIs, no pictographs or addresses in its text, no reference project,
# and the checksum it prints is the one in SHA256SUMS.txt
body_only = re.sub(r"<script\b.*?</script>|<style\b.*?</style>", "", idx, flags=re.S)
for bad in (r"\bfetch\(", r"XMLHttpRequest", r"WebSocket", r"sendBeacon", r"document\.cookie", r"EventSource"):
    if re.search(bad, idx):
        errs.append(f"index.html contains {bad}")
if re.search(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B50\uFE0F]", body_only):
    errs.append("index.html: emoji or pictograph in the page text (standard: no emoji icons)")
if re.search(r"[\w.+-]+@[\w-]+\.[a-z]{2,}", re.sub(r"https?://\S+", "", body_only)):
    errs.append("index.html: an email address in the HTML (Cloudflare rewrites it; assemble it in script)")
if re.search(r"(?i)ui-?avatars", idx + app):
    errs.append("a page mentions the reference project")
m = re.search(rf"<code>([0-9a-f]{{64}})</code>", idx)
sums = read("SHA256SUMS.txt")
if not m or f"{m.group(1)}  {cfg['slug']}-v{version}.html" not in sums:
    errs.append("index.html: the printed SHA-256 does not match SHA256SUMS.txt")
for url in sorted(set(re.findall(r"https?://[^\s\"'<>)]+", body_only))):
    host = re.sub(r"^https?://", "", url).split("/")[0]
    if host not in ("www.w3.org", "homegrown-it.cloud", "avatar-maker.homegrown-it.cloud", "shop.homegrown-it.cloud"):
        errs.append(f"index.html links to an unexpected host {url}")

# the demo video: loads only on play, has captions, stays far below the 25 MiB Pages limit, CSP allows same-origin media only
vid = re.search(r"<video\b[^>]*>", idx)
if not vid:
    errs.append("index.html: no <video> element")
else:
    for need in ('preload="none"', "controls", "playsinline", 'poster="demo-poster-v1.jpg"'):
        if need not in vid.group(0):
            errs.append(f"index.html: <video> lacks {need}")
if not re.search(r'<track\b[^>]*kind="captions"[^>]*src="demo-v1.vtt"|<track\b[^>]*src="demo-v1.vtt"[^>]*kind="captions"', idx):
    errs.append("index.html: the video has no captions track")
if (site / "demo-v1.mp4").exists() and (site / "demo-v1.mp4").stat().st_size > 12 * 1024 * 1024:
    errs.append("demo-v1.mp4 is over 12 MB (keep a wide margin under the 25 MiB limit)")
if "media-src 'self'" not in (csp_for("/") or ""):
    errs.append("_headers: the landing CSP lacks media-src 'self'")
if (site / "demo-v1.vtt").exists() and not (site / "demo-v1.vtt").read_text(encoding="utf-8").startswith("WEBVTT"):
    errs.append("demo-v1.vtt is not WebVTT")

if errs:
    sys.exit("site check FAILED:\n  - " + "\n  - ".join(errs))
print(f"site check ok ({len(files)} files, v{version})")
