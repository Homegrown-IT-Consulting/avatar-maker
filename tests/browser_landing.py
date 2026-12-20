#!/usr/bin/env python3
"""Landing page tests of the BUILT site in real browsers (stdlib only), Chromium and Firefox reported separately.

    python3 tests/browser_landing.py [--shots DIR] [--chromium /usr/bin/chromium] [--firefox-driver http://127.0.0.1:4444]

Serves dist/site with the production headers (the built `_headers`, so the real CSP applies), runs
tests/browser/landing_checks.js (content, mini generator, languages, theme, a11y) and tests/browser/landing_layout.js
(overflow, nav, anchors, tap targets) at 320-1440 px in NL/EN/DE, light and dark.
Firefox cannot open a window narrower than about 500 px, so there 320/360/390 px run in an iframe of that width.
Exit code 1 when an engine fails.
"""
import argparse, json, pathlib, subprocess, sys, tempfile, time, os

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from browser_ui import ROOT, serve, wd, run_chromium  # noqa: E402


def run_chromium_landing(binary, url, shots):
    env = dict(os.environ, CHROMIUM=binary)
    env.setdefault("PLAYWRIGHT_MODULE", "/opt/data/playwright/node_modules/playwright")
    args = ["node", str(ROOT / "tests/browser_landing_chromium.js"), url] + ([shots] if shots else [])
    p = subprocess.run(args, capture_output=True, text=True, timeout=600, env=env)
    if p.returncode:
        raise RuntimeError(p.stderr[-800:])
    return json.loads(p.stdout.strip().splitlines()[-1])


def js(base, sid, script, args=None):
    return wd(base, "POST", f"/session/{sid}/execute/sync", {"script": script, "args": args or []})


def run_firefox_landing(base, url, shots):
    checks = (ROOT / "tests/browser/landing_checks.js").read_text(encoding="utf-8")
    layout = (ROOT / "tests/browser/landing_layout.js").read_text(encoding="utf-8")
    sid = wd(base, "POST", "/session", {"capabilities": {"alwaysMatch": {"moz:firefoxOptions": {"args": ["-headless"]}}}})["sessionId"]
    res = {"engine": "firefox", "checks": 0, "failures": []}
    try:
        wd(base, "POST", f"/session/{sid}/timeouts", {"script": 120000})
        wd(base, "POST", f"/session/{sid}/window/rect", {"width": 1440, "height": 900})
        wd(base, "POST", f"/session/{sid}/url", {"url": url})
        for _ in range(60):
            if js(base, sid, "return !!document.getElementById('m-pv') && document.getElementById('m-pv').src.indexOf('data:image')===0"):
                break
            time.sleep(0.25)
        r = wd(base, "POST", f"/session/{sid}/execute/async",
               {"script": "var cb=arguments[arguments.length-1];(" + checks + ")().then(cb,function(e){cb({checks:0,failures:['fatal '+e]})})", "args": []})
        res["checks"] += r["checks"]; res["failures"] += r["failures"]
        setup = ("var l=arguments[0],t=arguments[1],m=arguments[2];document.querySelector('.langs button[data-lang=\"'+l+'\"]').click();"
                 "document.documentElement.setAttribute('data-theme',t);document.querySelector('input[name=\"m-mode\"][value=\"'+m+'\"]').click();"
                 "document.querySelectorAll('details').forEach(function(d){d.open=true});")
        # windows >= 600 px
        for w in (1440, 1100, 900, 899, 768, 600):
            wd(base, "POST", f"/session/{sid}/window/rect", {"width": w, "height": 900})
            for lang in ("nl", "en", "de"):
                for theme in ("light", "dark"):
                    for mode in ("initials", "emoji"):
                        js(base, sid, setup, [lang, theme, mode])
                        bad = js(base, sid, "return (" + layout + ")(document, window)")
                        res["checks"] += 1
                        if bad:
                            res["failures"].append(f"layout {w}px {lang} {theme} {mode}: " + "; ".join(bad))
        # 320/360/390 px: iframe of that width (media queries follow the iframe)
        wd(base, "POST", f"/session/{sid}/window/rect", {"width": 1100, "height": 900})
        wd(base, "POST", f"/session/{sid}/url", {"url": url.rsplit("/", 1)[0] + "/__frame.html"})
        script = ("var cb=arguments[arguments.length-1];var f=document.getElementById('f'),res=[];var layout=" + layout +
                  ";function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}"
                  "(async function(){for(const w of [320,360,390]){f.style.width=w+'px';await wait(200);"
                  "for(const l of ['nl','en','de'])for(const t of ['light','dark'])for(const m of ['initials','emoji']){"
                  "var d=f.contentDocument,W=f.contentWindow;d.querySelector('.langs button[data-lang=\"'+l+'\"]').click();d.documentElement.setAttribute('data-theme',t);"
                  "d.querySelector('input[name=\"m-mode\"][value=\"'+m+'\"]').click();d.querySelectorAll('details').forEach(function(x){x.open=true});await wait(40);"
                  "var bad=layout(d,W);if(W.innerWidth!==w)bad.push('iframe width '+W.innerWidth);res.push({w:w,l:l,t:t,m:m,bad:bad});}}cb(res);})();")
        for r2 in wd(base, "POST", f"/session/{sid}/execute/async", {"script": script, "args": []}):
            res["checks"] += 1
            if r2["bad"]:
                res["failures"].append(f"layout(iframe) {r2['w']}px {r2['l']} {r2['t']} {r2['m']}: " + "; ".join(r2["bad"]))
        if shots:
            import base64
            pathlib.Path(shots).mkdir(parents=True, exist_ok=True)
            wd(base, "POST", f"/session/{sid}/url", {"url": url})
            wd(base, "POST", f"/session/{sid}/window/rect", {"width": 1300, "height": 900})
            js(base, sid, setup, ["nl", "light", "initials"])
            time.sleep(0.4)
            (pathlib.Path(shots) / "landing-firefox-1300-nl.png").write_bytes(base64.b64decode(wd(base, "GET", f"/session/{sid}/screenshot")))
    finally:
        try:
            wd(base, "DELETE", f"/session/{sid}")
        except Exception:
            pass
    return res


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
        (out / "site" / "__frame.html").write_text('<!doctype html><link rel="icon" href="data:,"><body style="margin:0"><iframe id="f" src="index.html" style="border:0;width:320px;height:900px"></iframe></body>')
        srv = serve(out / "site")
        url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
        runs = [("chromium", lambda: run_chromium_landing(a.chromium, url, a.shots))]
        if a.firefox_driver:
            runs.append(("firefox", lambda: run_firefox_landing(a.firefox_driver.rstrip("/"), url, a.shots)))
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
            r["checks"] += 1
            errs = [x for x in srv.requests]
            r["failures"] += ["request answered with an error: " + x for x in errs]
            srv.requests.clear()
            print(f"{name}: {r['checks']} checks, {len(r['failures'])} failures")
            for f in r["failures"]:
                print("   FAIL", f[:400])
            failed = failed or bool(r["failures"])
        srv.shutdown()
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
