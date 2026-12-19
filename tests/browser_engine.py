#!/usr/bin/env python3
"""Run tests/browser/engine.html in real browsers (stdlib only). Each engine is reported separately.

    python3 tests/browser_engine.py [--chromium /usr/bin/chromium] [--firefox-driver http://127.0.0.1:4444]

Chromium: headless through Playwright (tests/browser_engine_chromium.js; PLAYWRIGHT_MODULE, CHROMIUM). Firefox: needs a running geckodriver (see the firefox-headless-rootless skill);
skipped with a notice when --firefox-driver is not given. Exit code 1 when any engine fails.
Serves the repo root over http://127.0.0.1:<port> because the page loads /src/engine.js.
"""
import argparse, functools, http.server, json, os, pathlib, subprocess, sys, threading, time, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent


def serve():
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def run_chromium(binary, url):
    env = dict(os.environ, CHROMIUM=binary)
    env.setdefault("PLAYWRIGHT_MODULE", "/opt/data/playwright/node_modules/playwright")
    p = subprocess.run(["node", str(ROOT / "tests/browser_engine_chromium.js"), url], capture_output=True, text=True,
                       timeout=240, env=env)
    if p.returncode:
        raise RuntimeError(p.stderr[-500:])
    return json.loads(p.stdout.strip().splitlines()[-1])


def wd(base, method, path, body=None):
    req = urllib.request.Request(base + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=120))["value"]


def run_firefox(base, url):
    sess = wd(base, "POST", "/session", {"capabilities": {"alwaysMatch": {"moz:firefoxOptions": {"args": ["-headless"]}}}})
    sid = sess["sessionId"]
    try:
        wd(base, "POST", f"/session/{sid}/url", {"url": url})
        for _ in range(240):
            v = wd(base, "POST", f"/session/{sid}/execute/sync",
                   {"script": "var e=document.getElementById('result');return e&&e.dataset.done?e.textContent:null", "args": []})
            if v:
                return json.loads(v)
            time.sleep(0.5)
        raise RuntimeError("timeout waiting for the page")
    finally:
        try:
            wd(base, "DELETE", f"/session/{sid}")
        except Exception:
            pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--chromium", default="/usr/bin/chromium")
    ap.add_argument("--firefox-driver")
    a = ap.parse_args()
    srv = serve()
    url = f"http://127.0.0.1:{srv.server_address[1]}/tests/browser/engine.html"
    failed = False
    runs = [("chromium", lambda: run_chromium(a.chromium, url))]
    if a.firefox_driver:
        runs.append(("firefox", lambda: run_firefox(a.firefox_driver.rstrip("/"), url)))
    else:
        print("firefox: SKIPPED (no --firefox-driver)")
    for name, fn in runs:
        try:
            r = fn()
        except Exception as e:
            print(f"{name}: ERROR {e}")
            failed = True
            continue
        if "fatal" in r:
            print(f"{name}: FATAL {r['fatal']}")
            failed = True
            continue
        print(f"{name}: {r['checks']} checks, {len(r['failures'])} failures, {r['cases']} fit cases | emoji box {r.get('emojiBox')} | {r['ua'][-60:]}")
        for f in r["failures"]:
            print("   FAIL", f)
        failed = failed or bool(r["failures"])
    srv.shutdown()
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
