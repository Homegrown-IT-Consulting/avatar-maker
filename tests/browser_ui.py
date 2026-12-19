#!/usr/bin/env python3
"""UI tests of the BUILT tool in real browsers (stdlib only). Each engine is reported separately.

    python3 tests/browser_ui.py [--shots DIR] [--chromium /usr/bin/chromium] [--firefox-driver http://127.0.0.1:4444]

Builds the site into a temp dir, serves it on 127.0.0.1 and runs tests/browser/ui_checks.js in the page.
Chromium (Playwright, tests/browser_ui_chromium.js) also tests real downloads, keyboard, CSP, console, requests and layout
at 320-1440 px. Firefox (geckodriver, see the firefox-headless-rootless skill) runs the same in-page checks plus overflow at
the narrowest width headless Firefox allows. Exit code 1 when an engine fails.
"""
import argparse, functools, http.server, json, os, pathlib, subprocess, sys, tempfile, threading, time, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent


def serve(directory):
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=str(directory)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def run_chromium(binary, url, shots):
    env = dict(os.environ, CHROMIUM=binary)
    env.setdefault("PLAYWRIGHT_MODULE", "/opt/data/playwright/node_modules/playwright")
    args = ["node", str(ROOT / "tests/browser_ui_chromium.js"), url] + ([shots] if shots else [])
    p = subprocess.run(args, capture_output=True, text=True, timeout=600, env=env)
    if p.returncode:
        raise RuntimeError(p.stderr[-800:])
    return json.loads(p.stdout.strip().splitlines()[-1])


def wd(base, method, path, body=None):
    req = urllib.request.Request(base + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=300))["value"]


def run_firefox(base, url, shots):
    code = (ROOT / "tests/browser/ui_checks.js").read_text(encoding="utf-8")
    sid = wd(base, "POST", "/session", {"capabilities": {"alwaysMatch": {"moz:firefoxOptions": {"args": ["-headless"]}}}})["sessionId"]
    res = {"engine": "firefox", "checks": 0, "failures": []}
    try:
        wd(base, "POST", f"/session/{sid}/timeouts", {"script": 280000})
        wd(base, "POST", f"/session/{sid}/window/rect", {"width": 1440, "height": 900})
        wd(base, "POST", f"/session/{sid}/url", {"url": url})
        for _ in range(60):
            if wd(base, "POST", f"/session/{sid}/execute/sync", {"script": "return !!document.getElementById('pv') && document.getElementById('pv').src.indexOf('data:')===0", "args": []}):
                break
            time.sleep(0.25)
        r = wd(base, "POST", f"/session/{sid}/execute/async",
               {"script": "var cb=arguments[arguments.length-1];(" + code + ")().then(cb,function(e){cb({checks:0,failures:['fatal '+e]})})", "args": []})
        res["checks"] += r["checks"]; res["failures"] += r["failures"]
        # 320 and 390 px: Firefox windows cannot be that narrow, so the app runs in an iframe of that width
        # (media queries follow the iframe). Same checks as Chromium: overflow, header, preset labels, tap targets, sticky preview.
        wd(base, "POST", f"/session/{sid}/window/rect", {"width": 1100, "height": 900})
        wd(base, "POST", f"/session/{sid}/url", {"url": url.rsplit("/app/", 1)[0] + "/__narrow.html"})
        wd(base, "POST", f"/session/{sid}/timeouts", {"script": 120000})
        for r2 in wd(base, "POST", f"/session/{sid}/execute/async", {"script": NARROW_JS, "args": []}):
            res["checks"] += 1
            problems = [k for k, bad in (("overflow", r2["over"] > 0), ("header", r2["barOver"] > 0), ("preset label", r2["badLabels"]),
                                         ("tap target", r2["small"]), ("preview too tall", r2["prevPct"] > 45), ("iframe width", r2["innerWidth"] != r2["w"])) if bad]
            if problems:
                res["failures"].append(f"narrow {r2['w']}px {r2['l']} {r2['v']}: " + ", ".join(problems))
        wd(base, "POST", f"/session/{sid}/url", {"url": url})
        # overflow at several widths and languages (headless Firefox does not go below ~500 px)
        for w in (1440, 1100, 768, 600):
            wd(base, "POST", f"/session/{sid}/window/rect", {"width": w, "height": 900})
            for lang in ("nl", "en", "de"):
                m = wd(base, "POST", f"/session/{sid}/execute/sync", {"script":
                       "document.querySelector('.langs button[data-lang=\"%s\"]').click();document.getElementById('b-reset').click();"
                       "document.getElementById('s-rect').click();var d=document.documentElement;return [d.scrollWidth-d.clientWidth,innerWidth]" % lang, "args": []})
                res["checks"] += 1
                if m[0] > 0:
                    res["failures"].append(f"overflow at {w}px (innerWidth {m[1]}) {lang}: {m[0]}")
        if shots:
            import base64
            pathlib.Path(shots).mkdir(parents=True, exist_ok=True)
            wd(base, "POST", f"/session/{sid}/window/rect", {"width": 1100, "height": 900})
            wd(base, "POST", f"/session/{sid}/execute/sync", {"script": "document.querySelector('.langs button[data-lang=\"nl\"]').click();document.getElementById('b-reset').click();", "args": []})
            time.sleep(0.3)
            png = wd(base, "GET", f"/session/{sid}/screenshot")
            (pathlib.Path(shots) / "firefox-1100-nl.png").write_bytes(base64.b64decode(png))
    finally:
        try:
            wd(base, "DELETE", f"/session/{sid}")
        except Exception:
            pass
    return res


NARROW_JS = """var cb=arguments[arguments.length-1];
var f=document.getElementById('f'),res=[];
function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}
(async function(){
 for (const w of [320,390]) { f.style.width=w+'px'; await wait(200);
  for (const l of ['nl','en','de']) for (const v of ['initials','rect','emoji']) {
   var d=f.contentDocument, W=f.contentWindow;
   d.querySelector('.langs button[data-lang="'+l+'"]').click(); d.getElementById('b-reset').click();
   if(v==='rect') d.getElementById('s-rect').click(); if(v==='emoji') d.getElementById('m-emoji').click();
   await wait(80);
   var de=d.documentElement, bar=d.querySelector('header.bar'), pv=d.querySelector('.preview').getBoundingClientRect();
   var bad=Array.from(d.querySelectorAll('.preset')).filter(function(p){var s=p.querySelector('span'),r=d.createRange();r.selectNodeContents(s);var pr=p.getBoundingClientRect(),sr=s.getBoundingClientRect();return sr.right>pr.right-2||sr.left<pr.left+2||r.getClientRects().length>s.textContent.trim().split(/\\\\s+/).length}).length;
   var small=Array.from(d.querySelectorAll('.langs button,#theme-btn,.btn,.preset')).filter(function(b){return b.getBoundingClientRect().height<36}).length;
   res.push({w:w,innerWidth:W.innerWidth,l:l,v:v,over:de.scrollWidth-de.clientWidth,barOver:bar.scrollWidth-bar.clientWidth,prevPct:Math.round(pv.height/f.clientHeight*100),badLabels:bad,small:small});
  }}
 cb(res);})();"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--chromium", default="/usr/bin/chromium")
    ap.add_argument("--firefox-driver")
    ap.add_argument("--shots")
    a = ap.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        out = pathlib.Path(tmp) / "dist"
        b = subprocess.run([sys.executable, str(ROOT / "build.py"), "--out", str(out)], capture_output=True, text=True)
        if b.returncode:
            sys.exit("build failed: " + b.stdout + b.stderr)
        (out / "site" / "__narrow.html").write_text('<!doctype html><body style="margin:0"><iframe id="f" src="app/" style="border:0;width:320px;height:800px"></iframe></body>')
        srv = serve(out / "site")
        url = f"http://127.0.0.1:{srv.server_address[1]}/app/"
        runs = [("chromium", lambda: run_chromium(a.chromium, url, a.shots))]
        if a.firefox_driver:
            runs.append(("firefox", lambda: run_firefox(a.firefox_driver.rstrip("/"), url, a.shots)))
        else:
            print("firefox: SKIPPED (no --firefox-driver)")
        failed = False
        for name, fn in runs:
            try:
                r = fn()
            except Exception as e:
                print(f"{name}: ERROR {e}")
                failed = True
                continue
            print(f"{name}: {r['checks']} checks, {len(r['failures'])} failures")
            for f in r["failures"]:
                print("   FAIL", f)
            failed = failed or bool(r["failures"])
        srv.shutdown()
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
